# Jeu de test OCR et jalon 1

Le jalon 1 est atteint quand au moins 90 % des cases sont lues exactement sur de vraies fiches, et que les cases jugées sûres (confiance ≥ seuil) sont justes à près de 100 %. Le second critère compte plus que le premier : une erreur sous le seuil passe en revue humaine, une erreur au-dessus du seuil part en paie.

## Constituer le jeu

1. Récupérer 50 à 100 fiches réelles, de plusieurs chefs d'équipe, en scans et en photos de téléphone.
2. Les anonymiser avant de les sortir du site : masquer les noms et CIN, garder matricules et heures.
3. Les placer dans `datasets/eval/`, qui n'est jamais commité (voir `.gitignore`).
4. Pour chaque fiche `xxx.jpg`, saisir la vérité terrain dans `xxx.truth.json` :

```json
{ "cells": [{ "row": 0, "col": "time_in_mon", "text": "08:30" }] }
```

`row` est la ligne d'employé (0 = première), `col` la clé de colonne du gabarit. Le gabarit commun va dans `datasets/eval/layout.json`. On peut l'exporter depuis la base (`sheet_templates.layout`) ou le générer avec le script ci-dessous.

Exemple de format, avec une fiche imprimée synthétique :

```bash
cd apps/ocr-service
python -m scripts.make_synthetic_sheet ../../datasets/eval --rows 20 --filled 6 --seed 1
```

## Mesurer

```bash
cd apps/ocr-service
python -m scripts.eval_accuracy ../../datasets/eval --engine indra --threshold 0.85
```

Le script affiche, par type de champ, le taux exact, la part de cases au-dessus du seuil et leur précision. Il écrit le détail case par case dans `eval_report.csv`. Il sort en erreur sous l'objectif, ce qui permet de l'utiliser en CI sur un jeu anonymisé.

Relancer la mesure à chaque changement de moteur, de prétraitement ou de seuil. Le moteur de repli (`--engine tesseract`) sert de point de comparaison.

## Si le jalon n'est pas atteint

Dans l'ordre d'efficacité :

1. Imposer la fiche imprimée depuis l'application : géométrie exacte, matricules pré-imprimés, QR.
2. Cases à chiffres séparées pour les heures (une case par chiffre) dans le gabarit.
3. Scanner à plat plutôt que photographier.
4. Ajuster le seuil (`OCR_REVIEW_THRESHOLD`) pour que la précision au-dessus du seuil reste proche de 100 %.
5. Comparer un autre moteur via l'interface `OcrEngine`.

## Résultat de référence

Fiche synthétique imprimée (`make_synthetic_sheet.py --seed 3`), Indra 1.2.0 :

| Mesure                   | Résultat          |
| ------------------------ | ----------------- |
| Cases exactes            | 46 / 46           |
| Cases au-dessus du seuil | 43, toutes justes |

Ce résultat ne dit rien de l'écriture manuscrite. Datalab annonce environ 25 % sur ses tests manuscrits. Seul le jeu de vraies fiches tranche.
