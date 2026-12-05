from dataclasses import dataclass
from typing import Protocol

import numpy as np


@dataclass(frozen=True)
class OcrLine:
    box: tuple[float, float, float, float]  # x0, y0, x1, y1 en pixels
    text: str
    conf: float  # 0..1

    @property
    def center(self) -> tuple[float, float]:
        return (self.box[0] + self.box[2]) / 2, (self.box[1] + self.box[3]) / 2


class OcrEngine(Protocol):
    """Interface commune pour pouvoir comparer Indra à un moteur de repli."""

    name: str
    version: str

    def read(self, gray: np.ndarray) -> list[OcrLine]:
        """Lit une image en niveaux de gris (uint8) : page entière ou case découpée."""
        ...
