import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageSequence


@dataclass
class Prepared:
    gray: np.ndarray  # nettoyé, pour l'OCR
    binary: np.ndarray  # encre = 255, pour la détection de grille
    skew: float
    warped: bool


def load_pages(data: bytes, filename: str, dpi: int = 300, max_pages: int = 10) -> list[np.ndarray]:
    """PDF / JPG / PNG / TIFF multi-pages -> liste d'images BGR."""
    if filename.lower().endswith(".pdf") or data[:5] == b"%PDF-":
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(data)
        pages = []
        for i in range(min(len(pdf), max_pages)):
            pil = pdf[i].render(scale=dpi / 72).to_pil().convert("RGB")
            pages.append(cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR))
        pdf.close()
        return pages

    img = Image.open(io.BytesIO(data))
    pages = []
    for frame in ImageSequence.Iterator(img):
        frame = _exif_upright(frame).convert("RGB")
        pages.append(cv2.cvtColor(np.asarray(frame), cv2.COLOR_RGB2BGR))
        if len(pages) >= max_pages:
            break
    return pages


def _exif_upright(img: Image.Image) -> Image.Image:
    # photos de téléphone : l'orientation est souvent seulement dans l'EXIF
    from PIL import ImageOps

    try:
        return ImageOps.exif_transpose(img)
    except Exception:
        return img


def remove_shadows(gray: np.ndarray) -> np.ndarray:
    """Divise par une estimation du fond : efface ombres et dégradés des photos de chantier."""
    # le fond varie lentement : estimé sur une image réduite (x16 plus rapide à 300 dpi)
    h, w = gray.shape
    small = cv2.resize(gray, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    bg = cv2.medianBlur(cv2.dilate(small, np.ones((5, 5), np.uint8)), 15)
    bg = cv2.resize(bg, (w, h), interpolation=cv2.INTER_LINEAR)
    norm = cv2.divide(gray, bg, scale=255)
    return cv2.normalize(norm, None, 0, 255, cv2.NORM_MINMAX)


def _order_corners(pts: np.ndarray) -> np.ndarray:
    pts = pts.reshape(4, 2).astype(np.float32)
    s = pts.sum(axis=1)
    d = np.diff(pts, axis=1).ravel()
    return np.array([pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]], np.float32)


def _is_rectangle(quad: np.ndarray, tol_deg: float = 3.0) -> bool:
    """Angles intérieurs tous proches de 90° : simple rotation, pas de perspective."""
    for i in range(4):
        p, a, n = quad[i - 1], quad[i], quad[(i + 1) % 4]
        u, v = p - a, n - a
        cos = float(np.dot(u, v) / (np.linalg.norm(u) * np.linalg.norm(v) + 1e-9))
        if abs(np.degrees(np.arccos(np.clip(cos, -1, 1))) - 90) > tol_deg:
            return False
    return True


def correct_perspective(gray: np.ndarray, min_area: float = 0.35) -> tuple[np.ndarray, bool]:
    """Si la feuille est photographiée de biais, la remet à plat (plus grand quadrilatère)."""
    h, w = gray.shape
    small_scale = 1000 / max(h, w)
    small = cv2.resize(gray, None, fx=small_scale, fy=small_scale) if small_scale < 1 else gray
    small_scale = min(small_scale, 1.0)

    edges = cv2.Canny(cv2.GaussianBlur(small, (5, 5), 0), 50, 150)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    area = small.shape[0] * small.shape[1]

    for c in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
        if cv2.contourArea(c) < min_area * area:
            break
        approx = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
        if len(approx) != 4:
            continue
        quad = _order_corners(approx) / small_scale
        tl, tr, br, bl = quad
        out_w = int(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl)))
        out_h = int(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr)))
        # Rectangle = scan à plat, éventuellement tourné, et souvent c'est le cadre du
        # tableau et non la feuille : ne pas recadrer, le gabarit est relatif à la page.
        # La rotation est traitée ensuite par estimate_skew.
        if _is_rectangle(quad):
            return gray, False
        ratio = max(out_w, out_h) / max(1, min(out_w, out_h))
        if not 1.2 <= ratio <= 1.6:  # A4 = 1,414
            continue
        dst = np.array([[0, 0], [out_w - 1, 0], [out_w - 1, out_h - 1], [0, out_h - 1]], np.float32)
        m = cv2.getPerspectiveTransform(quad, dst)
        return cv2.warpPerspective(gray, m, (out_w, out_h), flags=cv2.INTER_CUBIC, borderValue=255), True
    return gray, False


def estimate_skew(binary: np.ndarray, max_angle: float = 10.0) -> float:
    """
    Angle médian des longs traits quasi horizontaux (lignes du tableau).
    Image réduite et pas angulaire grossier : l'angle est recalculé à partir des
    extrémités de chaque segment, il reste donc précis (6,6 s -> ~0,2 s à 300 dpi).
    """
    h, w = binary.shape
    scale = min(1.0, 1400 / w)
    small = (
        cv2.resize(binary, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else binary
    )
    small = (small > 96).astype(np.uint8) * 255
    sw = small.shape[1]
    lines = cv2.HoughLinesP(
        small, 1, np.pi / 360, threshold=int(sw * 0.15), minLineLength=sw // 4, maxLineGap=10
    )
    if lines is None:
        return 0.0
    angles = []
    for x1, y1, x2, y2 in lines[:, 0]:
        a = np.degrees(np.arctan2(y2 - y1, x2 - x1))
        if abs(a) <= max_angle:
            angles.append(a)
    return float(np.median(angles)) if angles else 0.0


def rotate(img: np.ndarray, angle: float, border: int = 255) -> np.ndarray:
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderValue=border)


def binarize(gray: np.ndarray) -> np.ndarray:
    return cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15)


def prepare(bgr: np.ndarray) -> Prepared:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY) if bgr.ndim == 3 else bgr
    gray, warped = correct_perspective(gray)
    gray = remove_shadows(gray)
    skew = estimate_skew(binarize(gray))
    if abs(skew) > 0.15:
        gray = rotate(gray, skew)
    return Prepared(gray=gray, binary=binarize(gray), skew=skew, warped=warped)
