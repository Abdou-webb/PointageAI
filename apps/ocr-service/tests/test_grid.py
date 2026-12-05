import cv2
import numpy as np

from app.grid import assign_lines, build_cells, detect_grid, ink_ratio, search_region
from app.preprocess import binarize, correct_perspective, estimate_skew, prepare, rotate

from .conftest import PAGE_H, PAGE_W, cell_box, draw_sheet


def _binary(img):
    return binarize(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))


def test_detect_grid_matches_template(layout):
    img, _ = draw_sheet(layout, {})
    grid = detect_grid(_binary(img), search_region(layout, PAGE_W, PAGE_H))
    assert grid is not None
    assert len(grid.rows) == layout.header_rows + layout.row_count + 1
    assert len(grid.cols) == len(layout.columns) + 1

    cells, used = build_cells(layout, PAGE_W, PAGE_H, grid)
    assert used
    assert len(cells) == layout.row_count * len(layout.columns)
    expected = cell_box(layout, 0, 2)
    got = next(c.box for c in cells if c.row == 0 and c.col.key == "time_in_mon")
    assert all(abs(a - b) <= 4 for a, b in zip(got, expected, strict=True))


def test_fallback_on_template_geometry(layout):
    cells, used = build_cells(layout, PAGE_W, PAGE_H, None)
    assert not used
    got = next(c.box for c in cells if c.row == 3 and c.col.key == "signature")
    assert got == cell_box(layout, 3, 4)


def test_assign_lines_by_center(layout):
    img, lines = draw_sheet(layout, {(0, 0): "E001", (0, 2): "08:30", (2, 3): "17:00"})
    cells, _ = build_cells(layout, PAGE_W, PAGE_H, None)
    assigned = assign_lines(lines, cells)
    by_key = {(cells[i].row, cells[i].col.key): [ln.text for ln in v] for i, v in assigned.items()}
    assert by_key == {
        (0, "matricule"): ["E001"],
        (0, "time_in_mon"): ["08:30"],
        (2, "time_out_mon"): ["17:00"],
    }


def test_ink_ratio_ignores_borders(layout):
    img, _ = draw_sheet(layout, {(1, 2): "08:30"})
    b = _binary(img)
    assert ink_ratio(b, cell_box(layout, 0, 2)) < 0.005
    assert ink_ratio(b, cell_box(layout, 1, 2)) > 0.02


def test_skew_is_estimated_and_corrected(layout):
    img, _ = draw_sheet(layout, {})
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    tilted = rotate(gray, -2.5)
    angle = estimate_skew(binarize(tilted))
    assert abs(angle - 2.5) < 0.4 or abs(angle + 2.5) < 0.4
    straightened = rotate(tilted, angle)
    assert abs(estimate_skew(binarize(straightened))) < 0.3


def test_flat_scan_is_not_cropped_to_table(layout):
    img, _ = draw_sheet(layout, {})
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    out, warped = correct_perspective(gray)
    assert not warped
    assert out.shape == gray.shape
    assert prepare(img).gray.shape == (PAGE_H, PAGE_W)


def test_photo_perspective_is_flattened(layout):
    img, _ = draw_sheet(layout, {})
    page = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    # feuille posée sur une table sombre, prise de biais
    canvas = np.full((2000, 1600), 40, np.uint8)
    src = np.float32([[0, 0], [PAGE_W, 0], [PAGE_W, PAGE_H], [0, PAGE_H]])
    dst = np.float32([[220, 120], [1380, 180], [1450, 1900], [150, 1820]])
    m = cv2.getPerspectiveTransform(src, dst)
    photo = cv2.warpPerspective(page, m, (1600, 2000), dst=canvas.copy(), borderMode=cv2.BORDER_TRANSPARENT)
    out, warped = correct_perspective(photo)
    assert warped
    h, w = out.shape
    assert 1.3 < h / w < 1.55


def test_qr_code_is_read(layout):
    from app.qr import read_qr

    img, _ = draw_sheet(layout, {})
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    qr = cv2.QRCodeEncoder.create().encode("PTG1|tpl|site|2026-11-30")
    # 6 px par module, comme sur une photo de fiche : hors de portée du détecteur classique
    qr = cv2.resize(qr, None, fx=6, fy=6, interpolation=cv2.INTER_NEAREST)
    n = qr.shape[0]
    gray[40 : 40 + n, PAGE_W - 60 - n : PAGE_W - 60] = qr
    assert read_qr(gray) == "PTG1|tpl|site|2026-11-30"
    assert read_qr(cv2.cvtColor(draw_sheet(layout, {})[0], cv2.COLOR_BGR2GRAY)) is None


def test_merged_row_line_is_split_across_cells(layout):
    from app.engines.base import OcrLine
    from app.grid import split_line

    cells, _ = build_cells(layout, PAGE_W, PAGE_H, None)
    a = cell_box(layout, 0, 2)
    b = cell_box(layout, 0, 3)
    # une seule ligne OCR couvrant entrée et sortie, comme Indra le fait sur une rangée
    text = "08:30     17:00"
    line = OcrLine((a[0] + 5, a[1] + 10, b[2] - 5, a[3] - 10), text, 0.97)
    parts = split_line(line, cells)
    assert [p.text for p in parts] == ["08:30", "17:00"]
    by_key = {
        (cells[i].row, cells[i].col.key): [ln.text for ln in v]
        for i, v in assign_lines([line], cells).items()
    }
    assert by_key == {(0, "time_in_mon"): ["08:30"], (0, "time_out_mon"): ["17:00"]}


def test_rules_are_removed_before_ocr(layout):
    from app.grid import remove_rules

    img, _ = draw_sheet(layout, {(0, 2): "08:30"})
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    clean = remove_rules(gray, binarize(gray))
    x0, y0, x1, y1 = cell_box(layout, 0, 2)
    # le trait vertical gauche de la case a disparu, le texte est resté
    assert (clean[y0 + 5 : y1 - 5, x0 - 2 : x0 + 3] < 128).sum() == 0
    assert (clean[y0:y1, x0 + 8 : x1 - 8] < 128).sum() > 50
