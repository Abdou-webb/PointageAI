from ..config import Settings
from .base import OcrEngine, OcrLine


def build_engine(cfg: Settings) -> OcrEngine:
    if cfg.engine == "indra":
        from .indra import IndraEngine

        return IndraEngine(threads=cfg.threads, model_dir=cfg.model_dir)
    if cfg.engine == "tesseract":
        from .tesseract import TesseractEngine

        return TesseractEngine()
    raise ValueError(f"moteur OCR inconnu : {cfg.engine}")


__all__ = ["OcrEngine", "OcrLine", "build_engine"]
