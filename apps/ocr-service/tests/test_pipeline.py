import base64
import json

import cv2
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.engines.base import OcrLine
from app.pipeline import process_document

from .conftest import FakeEngine, draw_sheet


def _png(img) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def _cells(result):
    return {(c["row"], c["col"]): c for c in result["pages"][0]["cells"]}


def test_end_to_end_with_fake_engine(layout):
    values = {
        (0, 0): "E001",
        (0, 1): "Alaoui Karim",
        (0, 2): "8h30",
        (0, 3): "17:O0",
        (2, 0): "E002",
        (2, 2): "7h",
    }
    img, lines = draw_sheet(layout, values)
    result = process_document(_png(img), "fiche.png", layout, FakeEngine(lines), settings)

    page = result["pages"][0]
    assert page["grid_detected"] is True
    cells = _cells(result)
    assert cells[(0, "matricule")]["text"] == "E001"
    assert cells[(0, "full_name")]["text"] == "ALAOUI KARIM"
    assert cells[(0, "time_in_mon")]["text"] == "08:30"
    assert cells[(0, "time_in_mon")]["confidence"] == pytest.approx(0.95)
    # confusion O/0 corrigée mais pénalisée
    assert cells[(0, "time_out_mon")]["text"] == "17:00"
    assert cells[(0, "time_out_mon")]["confidence"] < 0.9
    # lignes 1 et 3 vides : non renvoyées
    assert {r for r, _ in cells} == {0, 2}


def test_unreadable_value_goes_to_review(layout):
    img, lines = draw_sheet(layout, {(0, 0): "E001", (0, 2): "??"})
    cells = _cells(process_document(_png(img), "f.png", layout, FakeEngine(lines), settings))
    c = cells[(0, "time_in_mon")]
    assert c["valid"] is False and c["text"] == "" and c["raw_text"] == "??"
    assert c["confidence"] < 0.85


def test_cell_is_reread_when_page_ocr_missed_it(layout):
    img, lines = draw_sheet(layout, {(0, 0): "E001", (0, 2): "08:30"})
    only_matricule = [ln for ln in lines if ln.text == "E001"]
    engine = FakeEngine(only_matricule, crop_text="0830")
    cells = _cells(process_document(_png(img), "f.png", layout, engine, settings))
    assert engine.crop_calls == 1
    assert cells[(0, "time_in_mon")]["text"] == "08:30"
    assert cells[(0, "time_in_mon")]["confidence"] == pytest.approx(0.7)


@pytest.fixture
def client(layout):
    from app import main

    img, lines = draw_sheet(layout, {(0, 0): "E001", (0, 2): "08:30"})
    main.state.engine = FakeEngine(lines)
    with TestClient(main.app) as c:
        c.sample = _png(img)  # type: ignore[attr-defined]
        yield c
    main.state.engine = None


def test_api_health(client):
    assert client.get("/health").json()["engine"] == "fake"


def test_api_ocr(client, layout):
    r = client.post(
        "/ocr",
        files={"file": ("fiche.png", client.sample, "image/png")},
        data={"layout": layout.model_dump_json(by_alias=True), "template_id": "tpl1"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["engine"] == "fake"
    assert body["pages"][0]["cells"][0]["row"] == 0
    assert "image_jpeg_b64" not in body["pages"][0]


def test_api_returns_preview_image(client, layout):
    r = client.post(
        "/ocr",
        files={"file": ("fiche.png", client.sample, "image/png")},
        data={"layout": layout.model_dump_json(by_alias=True), "return_images": "true"},
    )
    img = r.json()["pages"][0]["image_jpeg_b64"]
    assert base64.b64decode(img)[:3] == bytes([0xFF, 0xD8, 0xFF])  # signature JPEG


def test_api_rejects_bad_input(client):
    files = {"file": ("x.png", client.sample, "image/png")}
    assert client.post("/ocr", files=files, data={"layout": "{}"}).status_code == 422
    assert client.post("/ocr", files=files, data={"layout": "pas du json"}).status_code == 422
    bad = {"file": ("x.exe", b"MZ", "application/x-msdownload")}
    assert client.post("/ocr", files=bad, data={"layout": json.dumps({})}).status_code == 415


def test_ocr_line_center():
    assert OcrLine((0, 0, 10, 20), "x", 1).center == (5, 10)
