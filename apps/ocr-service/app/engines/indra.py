import logging
from importlib.metadata import version

import numpy as np

from .base import OcrLine

log = logging.getLogger(__name__)


class IndraEngine:
    name = "indra-ocr"

    def __init__(self, threads: int = 2, model_dir: str | None = None):
        import indra_ocr  # import tardif : ~76 Mo de modèles chargés ici

        # mode "ocr" : on ignore la couche texte des PDF, une fiche scannée n'en a pas de fiable
        kwargs: dict = {"threads": threads, "mode": "ocr", "math": False}
        if model_dir:
            kwargs["path"] = model_dir
        self._conv = indra_ocr.load(**kwargs)
        self.version = version("indra-ocr")

    def read(self, gray: np.ndarray) -> list[OcrLine]:
        if gray.dtype != np.uint8 or gray.ndim != 2:
            raise ValueError("indra attend une image grise uint8")
        page = self._conv.ocr(gray)
        skew = getattr(page, "skew", 0) or 0
        if abs(skew) > 1.0:
            # on redresse en amont ; un angle résiduel fausse l'affectation aux cases
            log.warning("indra a redressé la page de %.1f°", skew)
        out = []
        for line in page.lines:
            box, text, conf = line.box, line.text, line.conf
            x0, y0, x1, y1 = (float(v) for v in box)
            out.append(OcrLine((x0, y0, x1, y1), text or "", max(0.0, min(1.0, float(conf)))))
        return out
