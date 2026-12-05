FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf

# libglib pour opencv headless
RUN apt-get update \
 && apt-get install -y --no-install-recommends libglib2.0-0 curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt

# Modèles Indra (~76 Mo) intégrés à l'image : aucun appel réseau à l'exécution,
# l'image tourne telle quelle sur un serveur sans accès internet.
RUN python -c "from indra_ocr.models import model_dir; print(model_dir(math=False))" \
 && chmod -R a+rX /opt/hf
ENV HF_HUB_OFFLINE=1

COPY app ./app
COPY scripts ./scripts

RUN useradd --system --uid 1001 ocr
USER ocr

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD curl -fs http://localhost:8000/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
