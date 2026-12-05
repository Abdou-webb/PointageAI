"""Moteur de repli, pour comparer sur le jeu de test. Nécessite le binaire tesseract."""

from collections import defaultdict

import numpy as np

from .base import OcrLine


class TesseractEngine:
    name = "tesseract"

    def __init__(self, lang: str = "fra"):
        import pytesseract

        self._t = pytesseract
        self._lang = lang
        self.version = str(pytesseract.get_tesseract_version())

    def read(self, gray: np.ndarray) -> list[OcrLine]:
        data = self._t.image_to_data(gray, lang=self._lang, config="--psm 6", output_type=self._t.Output.DICT)
        lines: dict[tuple, list[int]] = defaultdict(list)
        for i, word in enumerate(data["text"]):
            if word.strip() and float(data["conf"][i]) >= 0:
                lines[(data["block_num"][i], data["par_num"][i], data["line_num"][i])].append(i)

        out = []
        for idx in lines.values():
            x0 = min(data["left"][i] for i in idx)
            y0 = min(data["top"][i] for i in idx)
            x1 = max(data["left"][i] + data["width"][i] for i in idx)
            y1 = max(data["top"][i] + data["height"][i] for i in idx)
            conf = sum(float(data["conf"][i]) for i in idx) / len(idx) / 100
            text = " ".join(data["text"][i] for i in idx)
            out.append(OcrLine((x0, y0, x1, y1), text, conf))
        return out
