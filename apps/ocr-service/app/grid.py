from dataclasses import dataclass

import cv2
import numpy as np

from .engines.base import OcrLine
from .layout import Column, ScanLayout


@dataclass
class Grid:
    rows: list[int]  # ordonnées des traits horizontaux, triées
    cols: list[int]  # abscisses des traits verticaux, triées


@dataclass
class Cell:
    row: int  # index de ligne de données (0 = premier employé)
    col: Column
    box: tuple[int, int, int, int]


def _line_positions(profile: np.ndarray, min_len: float, gap: int = 4) -> list[int]:
    """Indices où le profil dépasse min_len, regroupés par paquets contigus -> centres."""
    idx = np.where(profile >= min_len)[0]
    if idx.size == 0:
        return []
    groups, start, prev = [], idx[0], idx[0]
    for i in idx[1:]:
        if i - prev > gap:
            groups.append((start + prev) // 2)
            start = i
        prev = i
    groups.append((start + prev) // 2)
    return [int(g) for g in groups]


def detect_grid(binary: np.ndarray, region: tuple[int, int, int, int]) -> Grid | None:
    """Traits du tableau par morphologie : ouverture avec des noyaux très allongés."""
    x0, y0, x1, y1 = region
    roi = binary[y0:y1, x0:x1]
    h, w = roi.shape
    if h < 50 or w < 50:
        return None

    horiz = cv2.morphologyEx(
        roi, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(w // 30, 10), 1))
    )
    vert = cv2.morphologyEx(
        roi, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(h // 30, 10)))
    )

    # un trait de tableau couvre au moins la moitié de la largeur (resp. 40 % de la hauteur)
    rows = _line_positions((horiz > 0).sum(axis=1), 0.5 * w)
    cols = _line_positions((vert > 0).sum(axis=0), 0.4 * h)
    if len(rows) < 3 or len(cols) < 3:
        return None
    return Grid(rows=[r + y0 for r in rows], cols=[c + x0 for c in cols])


def search_region(layout: ScanLayout, w: int, h: int, margin: float = 0.04) -> tuple[int, int, int, int]:
    t = layout.table
    return (
        int(max(0, t.x0 - margin) * w),
        int(max(0, t.y0 - margin) * h),
        int(min(1, t.x1 + margin) * w),
        int(min(1, t.y1 + margin) * h),
    )


def build_cells(layout: ScanLayout, w: int, h: int, grid: Grid | None) -> tuple[list[Cell], bool]:
    """
    Cases du tableau. On se fie aux traits détectés quand leur nombre colle
    au gabarit, sinon on retombe sur la géométrie relative du gabarit.
    Retourne aussi si la grille détectée a servi.
    """
    expected_rows = layout.header_rows + layout.row_count + 1
    expected_cols = len(layout.columns) + 1

    t = layout.table
    tx0, ty0, tx1, ty1 = t.x0 * w, t.y0 * h, t.x1 * w, t.y1 * h
    used_grid = False

    if grid and len(grid.rows) >= expected_rows:
        # on garde les derniers traits : un titre encadré au-dessus du tableau ajoute des lignes
        row_lines = grid.rows[-expected_rows:]
        ty0, ty1 = row_lines[0], row_lines[-1]
        used_grid = True
    else:
        row_h = (ty1 - ty0) / (layout.header_rows + layout.row_count)
        row_lines = [ty0 + i * row_h for i in range(expected_rows)]

    if grid and len(grid.cols) == expected_cols:
        col_bounds = [(grid.cols[i], grid.cols[i + 1]) for i in range(len(layout.columns))]
        used_grid = True
    else:
        if grid and len(grid.cols) >= 2:
            # bords extérieurs fiables même si des séparateurs internes manquent
            tx0, tx1 = grid.cols[0], grid.cols[-1]
        tw = tx1 - tx0
        col_bounds = [(tx0 + c.x0 * tw, tx0 + c.x1 * tw) for c in layout.columns]

    cells = []
    for r in range(layout.row_count):
        y_top = row_lines[layout.header_rows + r]
        y_bot = row_lines[layout.header_rows + r + 1]
        for col, (cx0, cx1) in zip(layout.columns, col_bounds, strict=True):
            if col.field == "ignore":
                continue
            cells.append(Cell(row=r, col=col, box=(int(cx0), int(y_top), int(cx1), int(y_bot))))
    return cells, used_grid


def split_line(line: OcrLine, cells: list[Cell]) -> list[OcrLine]:
    """
    Indra regroupe volontiers toute une rangée du tableau en une seule ligne
    ("08:30 17:00 08:30 18:00"). Si la ligne chevauche plusieurs cases de la même
    rangée, on la recoupe en mots, positionnés au prorata des caractères.
    """
    x0, y0, x1, y1 = line.box
    cy = (y0 + y1) / 2
    spanned = [c for c in cells if c.box[1] <= cy < c.box[3] and c.box[0] < x1 and c.box[2] > x0]
    if len(spanned) < 2 or " " not in line.text.strip():
        return [line]

    text = line.text
    char_w = (x1 - x0) / max(1, len(text))
    out = []
    pos = 0
    for word in text.split():
        start = text.index(word, pos)
        pos = start + len(word)
        wx0 = x0 + start * char_w
        out.append(OcrLine((wx0, y0, wx0 + len(word) * char_w, y1), word, line.conf))
    return out


def assign_lines(lines: list[OcrLine], cells: list[Cell]) -> dict[int, list[OcrLine]]:
    """Chaque ligne OCR va à la case qui contient son centre. Clé = index dans `cells`."""
    out: dict[int, list[OcrLine]] = {}
    for line in (part for ln in lines for part in split_line(ln, cells)):
        cx, cy = line.center
        for i, c in enumerate(cells):
            x0, y0, x1, y1 = c.box
            if x0 <= cx < x1 and y0 <= cy < y1:
                out.setdefault(i, []).append(line)
                break
    for v in out.values():
        v.sort(key=lambda ln: ln.box[0])
    return out


def remove_rules(gray: np.ndarray, binary: np.ndarray) -> np.ndarray:
    """
    Efface les traits du tableau avant l'OCR : sinon les verticales sont lues
    comme des "1" ou des "|" collés aux heures ("17:00 1").
    """
    h, w = binary.shape
    horiz = cv2.morphologyEx(
        binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(w // 40, 15), 1))
    )
    vert = cv2.morphologyEx(
        binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(h // 60, 15)))
    )
    mask = cv2.dilate(cv2.bitwise_or(horiz, vert), np.ones((3, 3), np.uint8))
    out = gray.copy()
    out[mask > 0] = 255
    return out


def ink_ratio(binary: np.ndarray, box: tuple[int, int, int, int], inset: float = 0.12) -> float:
    """Part de pixels d'encre dans la case, bords exclus pour ignorer les traits."""
    x0, y0, x1, y1 = box
    dx, dy = int((x1 - x0) * inset), int((y1 - y0) * inset)
    roi = binary[y0 + dy : y1 - dy, x0 + dx : x1 - dx]
    return float((roi > 0).mean()) if roi.size else 0.0


def crop(gray: np.ndarray, box: tuple[int, int, int, int], pad: int = 6) -> np.ndarray:
    x0, y0, x1, y1 = box
    roi = gray[max(0, y0 + 2) : y1 - 2, max(0, x0 + 2) : x1 - 2]
    return cv2.copyMakeBorder(roi, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=255)
