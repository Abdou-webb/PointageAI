import base64
import logging
import time
from dataclasses import dataclass

import cv2
import numpy as np

from .config import Settings
from .engines.base import OcrEngine, OcrLine
from .grid import Cell, assign_lines, build_cells, crop, detect_grid, ink_ratio, remove_rules, search_region
from .layout import ScanLayout
from .normalize import (
    normalize_code,
    normalize_matricule,
    normalize_minutes,
    normalize_name,
    normalize_time,
    score,
)
from .preprocess import load_pages, prepare
from .qr import read_qr

log = logging.getLogger(__name__)


@dataclass
class FieldValue:
    text: str
    valid: bool
    corrected: bool


def normalize_field(field: str, raw: str, cfg: Settings) -> FieldValue:
    if field in ("time_in", "time_out"):
        v, corr = normalize_time(raw)
        return FieldValue(v or "", v is not None, corr)
    if field == "matricule":
        v, corr = normalize_matricule(raw, cfg.matricule_pattern)
        return FieldValue(v or "", v is not None, corr)
    if field == "absence":
        v, corr = normalize_code(raw)
        return FieldValue(v or "", v is not None, corr)
    if field in ("break", "overtime"):
        v, corr = normalize_minutes(raw)
        return FieldValue(v or "", v is not None, corr)
    if field == "full_name":
        v = normalize_name(raw)
        return FieldValue(v, len(v) >= 3, False)
    return FieldValue(raw.strip(), bool(raw.strip()), False)


def _read_cell(
    engine: OcrEngine, gray: np.ndarray, binary: np.ndarray, cell: Cell, found: list[OcrLine], cfg: Settings
) -> tuple[str, float]:
    if found:
        text = " ".join(ln.text for ln in found).strip()
        conf = float(np.mean([ln.conf for ln in found]))
        return text, conf
    # rien d'affecté par la lecture pleine page, mais de l'encre : on relit la case seule
    # (fréquent pour des chiffres manuscrits isolés)
    if ink_ratio(binary, cell.box) >= cfg.ink_threshold:
        lines = engine.read(crop(gray, cell.box))
        if lines:
            return " ".join(ln.text for ln in lines).strip(), float(np.mean([ln.conf for ln in lines]))
        return "", 0.0
    return "", 1.0  # case vide, et sûre de l'être


def _jpeg_b64(gray: np.ndarray, max_side: int = 1800, quality: int = 70) -> tuple[str, float]:
    """Aperçu de la page telle que lue (redressée) : les bbox tombent pile dessus."""
    h, w = gray.shape
    scale = min(1.0, max_side / max(h, w))
    img = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else gray
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return (base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""), scale


def process_page(
    bgr: np.ndarray,
    page_no: int,
    layout: ScanLayout,
    engine: OcrEngine,
    cfg: Settings,
    with_image: bool = False,
) -> dict:
    t0 = time.perf_counter()
    prep = prepare(bgr)
    h, w = prep.gray.shape
    t_pre = time.perf_counter()

    grid = detect_grid(prep.binary, search_region(layout, w, h))
    cells, used_grid = build_cells(layout, w, h, grid)

    # l'OCR lit une image sans les traits du tableau ; la détection d'encre garde l'original
    clean = remove_rules(prep.gray, prep.binary)
    lines = engine.read(clean)
    t_ocr = time.perf_counter()
    assigned = assign_lines(lines, cells)

    out_cells = []
    rows_with_ink: set[int] = set()
    for i, cell in enumerate(cells):
        if cell.col.field == "signature":
            signed = ink_ratio(prep.binary, cell.box) >= cfg.ink_threshold * 2
            if signed:
                rows_with_ink.add(cell.row)
            out_cells.append(
                {"row": cell.row, "col": cell.col.key, "text": "1" if signed else "", "raw_text": "",
                 "confidence": 0.9, "bbox": list(cell.box), "valid": True}
            )  # fmt: skip
            continue

        raw, conf = _read_cell(engine, clean, prep.binary, cell, assigned.get(i, []), cfg)
        if raw:
            rows_with_ink.add(cell.row)
            fv = normalize_field(cell.col.field, raw, cfg)
            confidence = score(conf, fv.valid, fv.corrected)
        else:
            fv = FieldValue("", True, False)
            confidence = conf
        out_cells.append(
            {"row": cell.row, "col": cell.col.key, "text": fv.text, "raw_text": raw,
             "confidence": round(min(1.0, confidence), 3), "bbox": list(cell.box), "valid": fv.valid}
        )  # fmt: skip

    # lignes du tableau restées vierges : inutile de les renvoyer
    out_cells = [c for c in out_cells if c["row"] in rows_with_ink]

    page = {
        "page": page_no,
        "width": w,
        "height": h,
        "grid_detected": used_grid,
        "skew": round(prep.skew, 2),
        "qr": read_qr(prep.gray),
        "cells": out_cells,
        "_timings": {"preprocess_ms": (t_pre - t0) * 1000, "ocr_ms": (t_ocr - t_pre) * 1000},
    }
    if with_image:
        # l'aperçu est réduit : le client recale avec width/height de la page
        page["image_jpeg_b64"], _ = _jpeg_b64(prep.gray)
    return page


def process_document(
    data: bytes,
    filename: str,
    layout: ScanLayout,
    engine: OcrEngine,
    cfg: Settings,
    with_images: bool = False,
) -> dict:
    t0 = time.perf_counter()
    pages = load_pages(data, filename, dpi=cfg.render_dpi, max_pages=cfg.max_pages)
    if not pages:
        raise ValueError("aucune page lisible")

    results = []
    timings = {"preprocess_ms": 0.0, "ocr_ms": 0.0}
    for i, img in enumerate(pages, start=1):
        page = process_page(img, i, layout, engine, cfg, with_image=with_images)
        for k, v in page.pop("_timings").items():
            timings[k] += v
        results.append(page)
        log.info("page %d : %d cases, grille=%s", i, len(page["cells"]), page["grid_detected"])

    timings["total_ms"] = (time.perf_counter() - t0) * 1000
    return {
        "pages": results,
        "engine": engine.name,
        "engine_version": engine.version,
        "timings_ms": {k: round(v, 1) for k, v in timings.items()},
    }
