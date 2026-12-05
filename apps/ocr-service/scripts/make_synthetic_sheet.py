"""
Fiche hebdo standard remplie en caractères d'imprimerie, avec sa vérité terrain.

Sert au test de fumée du pipeline avec le vrai moteur et d'exemple de format pour
eval_accuracy.py. Ne remplace pas le jeu de vraies fiches manuscrites (jalon 1).

    python -m scripts.make_synthetic_sheet out/ --rows 6 --seed 3
"""

import argparse
import json
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

DPI = 300
W, H = int(8.27 * DPI), int(11.69 * DPI)  # A4
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
NAMES = [
    ("C1001", "EL AMRANI YOUSSEF"),
    ("C1002", "BENNANI HAMZA"),
    ("C1003", "OUAZZANI RACHID"),
    ("C1004", "TAZI ABDELILAH"),
    ("C1005", "AIT BENHADDOU LAHCEN"),
    ("U2001", "SAIDI FATIMA ZAHRA"),
    ("U2002", "CHRAIBI MEHDI"),
]


def standard_layout(rows: int) -> dict:
    """Même géométrie que weeklyStandardLayout() côté TypeScript."""
    cols = [
        {"key": "matricule", "field": "matricule", "x0": 0, "x1": 0.08},
        {"key": "full_name", "field": "full_name", "x0": 0.08, "x1": 0.24},
    ]
    start, w = 0.24, (0.9 - 0.24) / 14
    for i, d in enumerate(DAYS):
        cols.append(
            {
                "key": f"time_in_{d}",
                "field": "time_in",
                "day": i,
                "x0": start + 2 * i * w,
                "x1": start + (2 * i + 1) * w,
            }
        )
        cols.append(
            {
                "key": f"time_out_{d}",
                "field": "time_out",
                "day": i,
                "x0": start + (2 * i + 1) * w,
                "x1": start + (2 * i + 2) * w,
            }
        )
    cols.append({"key": "absence", "field": "absence", "x0": 0.9, "x1": 0.95})
    cols.append({"key": "signature", "field": "signature", "x0": 0.95, "x1": 1})
    return {
        "version": 1,
        "table": {"x0": 0.04, "y0": 0.14, "x1": 0.96, "y1": 0.94},
        "headerRows": 2,
        "rowCount": rows,
        "columns": cols,
        "nightShift": False,
    }


def font(size: int) -> ImageFont.ImageFont:
    for name in ("arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--rows", type=int, default=6)
    ap.add_argument("--filled", type=int, default=4, help="lignes réellement remplies")
    ap.add_argument("--seed", type=int, default=1)
    args = ap.parse_args()
    rnd = random.Random(args.seed)
    args.out.mkdir(parents=True, exist_ok=True)

    layout = standard_layout(args.rows)
    t = layout["table"]
    tx0, ty0, tx1, ty1 = t["x0"] * W, t["y0"] * H, t["x1"] * W, t["y1"] * H
    n = layout["headerRows"] + layout["rowCount"]
    rh = (ty1 - ty0) / n

    img = Image.new("L", (W, H), 255)
    d = ImageDraw.Draw(img)
    d.text((tx0, 0.05 * H), "FICHE DE POINTAGE HEBDOMADAIRE", font=font(70), fill=0)
    d.text((tx0, 0.09 * H), "Site : Chantier Anfa Park     Semaine du 30/11/2026", font=font(40), fill=0)

    d.rectangle([tx0, ty0, tx1, ty1], outline=0, width=5)
    for i in range(1, n):
        y = ty0 + i * rh
        d.line([tx0, y, tx1, y], fill=0, width=5 if i == layout["headerRows"] else 3)
    for c in layout["columns"][1:]:
        x = tx0 + c["x0"] * (tx1 - tx0)
        d.line([x, ty0, x, ty1], fill=0, width=3)

    small = font(26)
    for c in layout["columns"]:
        x = tx0 + c["x0"] * (tx1 - tx0) + 6
        d.text(
            (x, ty0 + rh + 10),
            {"time_in": "Ent.", "time_out": "Sor."}.get(c["field"], c["field"][:6]),
            font=small,
            fill=0,
        )

    truth = []
    value_font = font(40)
    for r, (mat, name) in enumerate(NAMES[: args.filled]):
        y = ty0 + (layout["headerRows"] + r) * rh + rh * 0.3

        def put(key: str, text: str, row: int = r, y: float = y) -> None:
            c = next(c for c in layout["columns"] if c["key"] == key)
            x = tx0 + c["x0"] * (tx1 - tx0) + 8
            f = value_font if c["field"] != "full_name" else font(26)
            d.text((x, y), text, font=f, fill=0)
            truth.append({"row": row, "col": key, "text": text})

        put("matricule", mat)
        put("full_name", name)
        for day in DAYS[:5]:
            if rnd.random() < 0.1:
                continue
            start = rnd.choice(["07:30", "08:00", "08:30"])
            end = rnd.choice(["16:30", "17:00", "17:30", "18:00"])
            put(f"time_in_{day}", start)
            put(f"time_out_{day}", end)
        # signature : un gribouillis
        c = layout["columns"][-1]
        sx = tx0 + c["x0"] * (tx1 - tx0) + 10
        d.line([sx, y + 30, sx + 40, y, sx + 70, y + 35], fill=0, width=4)

    stem = args.out / f"fiche_synth_{args.seed:03d}"
    img.save(stem.with_suffix(".png"), dpi=(DPI, DPI))
    stem.with_suffix(".truth.json").write_text(
        json.dumps({"cells": truth}, ensure_ascii=False, indent=1), "utf-8"
    )
    (args.out / "layout.json").write_text(json.dumps(layout, indent=1), "utf-8")
    print(f"{stem}.png — {len(truth)} cases renseignées")


if __name__ == "__main__":
    main()
