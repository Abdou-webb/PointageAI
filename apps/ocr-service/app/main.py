import json
import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from .config import settings
from .engines import OcrEngine, build_engine
from .layout import ScanLayout
from .pipeline import process_document

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("ocr")

ALLOWED = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/tiff",
    "image/webp",
    "application/octet-stream",
}


class State:
    engine: OcrEngine | None = None
    # un seul document à la fois : le moteur occupe déjà tous les threads alloués
    lock = threading.Lock()


state = State()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if state.engine is None:
        log.info("chargement du moteur %s", settings.engine)
        state.engine = build_engine(settings)
        log.info("moteur prêt : %s %s", state.engine.name, state.engine.version)
    yield


app = FastAPI(title="pointage-ocr", version="0.1.0", lifespan=lifespan)


@app.get("/health")
def health():
    if state.engine is None:
        raise HTTPException(503, "moteur non chargé")
    return {"status": "ok", "engine": state.engine.name, "engine_version": state.engine.version}


def _run(data: bytes, filename: str, layout: ScanLayout, with_images: bool) -> dict:
    with state.lock:
        return process_document(data, filename, layout, state.engine, settings, with_images=with_images)


@app.post("/ocr")
async def ocr(
    file: UploadFile = File(...),
    layout: str = Form(..., description="gabarit JSON (sheet_templates.layout)"),
    template_id: str | None = Form(None),
    return_images: bool = Form(False, description="renvoyer l'aperçu JPEG redressé de chaque page"),
):
    if file.content_type not in ALLOWED:
        raise HTTPException(415, f"type non pris en charge : {file.content_type}")
    try:
        parsed = ScanLayout.model_validate(json.loads(layout))
    except (json.JSONDecodeError, ValidationError) as e:
        raise HTTPException(422, f"gabarit invalide : {e}") from e

    data = await file.read(settings.max_bytes + 1)
    if len(data) > settings.max_bytes:
        raise HTTPException(413, "fichier trop volumineux")

    try:
        result = await run_in_threadpool(_run, data, file.filename or "upload", parsed, return_images)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    log.info("template=%s fichier=%s pages=%d", template_id, file.filename, len(result["pages"]))
    return result
