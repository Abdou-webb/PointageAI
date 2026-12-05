import os
from dataclasses import dataclass, field


def _env(name: str, default: str) -> str:
    return os.environ.get(name, default)


@dataclass(frozen=True)
class Settings:
    engine: str = field(default_factory=lambda: _env("OCR_ENGINE", "indra"))
    threads: int = field(default_factory=lambda: int(_env("OCR_THREADS", "2")))
    # dossier de modèles déjà téléchargés ; vide = cache Hugging Face (intégré à l'image Docker)
    model_dir: str | None = field(default_factory=lambda: os.environ.get("INDRA_OCR_MODEL_DIR") or None)
    render_dpi: int = field(default_factory=lambda: int(_env("OCR_RENDER_DPI", "300")))
    max_bytes: int = field(default_factory=lambda: int(_env("OCR_MAX_BYTES", str(25 * 1024 * 1024))))
    max_pages: int = field(default_factory=lambda: int(_env("OCR_MAX_PAGES", "10")))
    # format attendu des matricules de l'entreprise, sert à corriger O/0, l/1...
    matricule_pattern: str = field(default_factory=lambda: _env("MATRICULE_PATTERN", r"^[A-Z]{0,3}\d{2,8}$"))
    # une case avec moins d'encre que ça est considérée vide
    ink_threshold: float = field(default_factory=lambda: float(_env("OCR_INK_THRESHOLD", "0.012")))


settings = Settings()
