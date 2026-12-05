import cv2
import numpy as np
import pytest

from app.engines.base import OcrLine
from app.layout import ScanLayout

PAGE_W, PAGE_H = 1240, 1754  # A4 à 150 dpi


@pytest.fixture
def layout() -> ScanLayout:
    return ScanLayout.model_validate(
        {
            "table": {"x0": 0.05, "y0": 0.15, "x1": 0.95, "y1": 0.45},
            "headerRows": 1,
            "rowCount": 4,
            "columns": [
                {"key": "matricule", "field": "matricule", "x0": 0, "x1": 0.2},
                {"key": "full_name", "field": "full_name", "x0": 0.2, "x1": 0.55},
                {"key": "time_in_mon", "field": "time_in", "day": 0, "x0": 0.55, "x1": 0.7},
                {"key": "time_out_mon", "field": "time_out", "day": 0, "x0": 0.7, "x1": 0.85},
                {"key": "signature", "field": "signature", "x0": 0.85, "x1": 1},
            ],
        }
    )


def cell_box(layout: ScanLayout, row: int, col: int) -> tuple[int, int, int, int]:
    """Boîte pixel d'une case ; row = -1 pour l'en-tête."""
    t = layout.table
    x0, x1 = t.x0 * PAGE_W, t.x1 * PAGE_W
    y0, y1 = t.y0 * PAGE_H, t.y1 * PAGE_H
    rh = (y1 - y0) / (layout.header_rows + layout.row_count)
    c = layout.columns[col]
    tw = x1 - x0
    r = row + layout.header_rows
    return int(x0 + c.x0 * tw), int(y0 + r * rh), int(x0 + c.x1 * tw), int(y0 + (r + 1) * rh)


def draw_sheet(layout: ScanLayout, values: dict[tuple[int, int], str]) -> tuple[np.ndarray, list[OcrLine]]:
    """Fiche synthétique : grille + textes. Renvoie l'image BGR et les lignes « vraies »."""
    img = np.full((PAGE_H, PAGE_W, 3), 255, np.uint8)
    cv2.putText(img, "FICHE DE POINTAGE", (80, 120), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 3)
    t = layout.table
    x0, x1 = int(t.x0 * PAGE_W), int(t.x1 * PAGE_W)
    y0, y1 = int(t.y0 * PAGE_H), int(t.y1 * PAGE_H)
    n = layout.header_rows + layout.row_count
    for i in range(n + 1):
        y = int(y0 + i * (y1 - y0) / n)
        cv2.line(img, (x0, y), (x1, y), (0, 0, 0), 2)
    for c in layout.columns:
        x = int(x0 + c.x0 * (x1 - x0))
        cv2.line(img, (x, y0), (x, y1), (0, 0, 0), 2)
    cv2.line(img, (x1, y0), (x1, y1), (0, 0, 0), 2)

    lines = []
    for (row, col), text in values.items():
        bx0, by0, bx1, by1 = cell_box(layout, row, col)
        org = (bx0 + 10, (by0 + by1) // 2 + 10)
        cv2.putText(img, text, org, cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 2)
        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.8, 2)
        lines.append(OcrLine((org[0], org[1] - th, org[0] + tw, org[1] + 4), text, 0.95))
    return img, lines


class FakeEngine:
    """Renvoie des lignes prédéfinies pour la page, et `crop_text` pour une case relue seule."""

    name = "fake"
    version = "0"

    def __init__(self, page_lines: list[OcrLine], crop_text: str | None = None):
        self.page_lines = page_lines
        self.crop_text = crop_text
        self.crop_calls = 0

    def read(self, gray: np.ndarray) -> list[OcrLine]:
        if gray.shape == (PAGE_H, PAGE_W):
            return self.page_lines
        self.crop_calls += 1
        if self.crop_text is None:
            return []
        return [OcrLine((0, 0, gray.shape[1], gray.shape[0]), self.crop_text, 0.7)]
