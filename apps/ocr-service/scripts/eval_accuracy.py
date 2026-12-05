"""
Mesure de précision sur le jeu de test (jalon 1).

Arborescence attendue :
    datasets/eval/
        layout.json                 gabarit commun (ou <fiche>.layout.json)
        fiche_001.jpg
        fiche_001.truth.json        {"cells": [{"row": 0, "col": "time_in_mon", "text": "08:30"}, ...]}

Usage :
    python -m scripts.eval_accuracy datasets/eval --engine indra --out rapport.csv

Code de sortie 1 si la précision globale est sous l'objectif (0,90 par défaut).
"""

import argparse
import csv
import json
import sys
from collections import defaultdict
from dataclasses import replace
from pathlib import Path

from app.config import settings
from app.engines import build_engine
from app.layout import ScanLayout
from app.pipeline import process_document

IMAGE_EXT = {".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"}


def load_layout(sample: Path, root: Path) -> ScanLayout:
    own = sample.with_suffix(".layout.json")
    path = own if own.exists() else root / "layout.json"
    return ScanLayout.model_validate(json.loads(path.read_text(encoding="utf-8")))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("dataset", type=Path)
    ap.add_argument("--engine", default=settings.engine)
    ap.add_argument("--threshold", type=float, default=0.85, help="seuil de passage en revue")
    ap.add_argument("--target", type=float, default=0.90)
    ap.add_argument("--out", type=Path, default=Path("eval_report.csv"))
    args = ap.parse_args()

    cfg = replace(settings, engine=args.engine)
    engine = build_engine(cfg)
    samples = sorted(p for p in args.dataset.iterdir() if p.suffix.lower() in IMAGE_EXT)
    if not samples:
        print(f"aucune fiche dans {args.dataset}", file=sys.stderr)
        return 2

    stats = defaultdict(lambda: {"total": 0, "ok": 0, "auto": 0, "auto_ok": 0})
    rows = []

    for sample in samples:
        truth_path = sample.with_suffix(".truth.json")
        if not truth_path.exists():
            print(f"  ignoré (pas de vérité terrain) : {sample.name}")
            continue
        truth = {(c["row"], c["col"]): c["text"] for c in json.loads(truth_path.read_text("utf-8"))["cells"]}
        layout = load_layout(sample, args.dataset)
        field_of = {c.key: c.field for c in layout.columns}

        result = process_document(sample.read_bytes(), sample.name, layout, engine, cfg)
        got = {(c["row"], c["col"]): c for p in result["pages"] for c in p["cells"]}

        for key, expected in truth.items():
            cell = got.get(key, {"text": "", "confidence": 0.0})
            field = field_of.get(key[1], "?")
            ok = cell["text"].strip().upper() == str(expected).strip().upper()
            auto = cell["confidence"] >= args.threshold
            for bucket in (field, "_global"):
                s = stats[bucket]
                s["total"] += 1
                s["ok"] += ok
                s["auto"] += auto
                s["auto_ok"] += auto and ok
            rows.append([sample.name, key[0], key[1], field, expected, cell["text"], cell["confidence"], ok])

    with args.out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["fiche", "ligne", "colonne", "champ", "attendu", "lu", "confiance", "correct"])
        w.writerows(rows)

    print(f"\nmoteur : {engine.name} {engine.version} — {len(samples)} fiches\n")
    print(f"{'champ':<12} {'cases':>6} {'exact':>7} {'auto':>7} {'préc. auto':>11}")
    for field, s in sorted(stats.items()):
        if not s["total"]:
            continue
        acc = s["ok"] / s["total"]
        cover = s["auto"] / s["total"]
        prec = s["auto_ok"] / s["auto"] if s["auto"] else 0
        print(f"{field:<12} {s['total']:>6} {acc:>7.1%} {cover:>7.1%} {prec:>11.1%}")

    g = stats["_global"]
    acc = g["ok"] / g["total"] if g["total"] else 0
    print(f"\nprécision globale {acc:.1%} (objectif {args.target:.0%}) — détail dans {args.out}")
    # "auto" = part des cases au-dessus du seuil ; "préc. auto" doit rester proche de 100 %
    # sinon le seuil laisse passer des erreurs sans revue humaine
    return 0 if acc >= args.target else 1


if __name__ == "__main__":
    sys.exit(main())
