"""Nettoyage des valeurs lues. Même logique que packages/shared/src/time.ts."""

import re
import unicodedata

DIGIT_CONFUSIONS = str.maketrans(
    {"o": "0", "O": "0", "D": "0", "Q": "0", "l": "1", "I": "1", "i": "1", "|": "1", "!": "1",
     "S": "5", "s": "5", "B": "8", "Z": "2", "z": "2", "g": "9", "q": "9", "G": "6", "b": "6"}
)  # fmt: skip

ABSENCE_ALIASES = {
    "P": "P", "X": "P", "A": "A", "ABS": "A", "AJ": "AJ", "CP": "CP", "C": "CP", "M": "M",
    "MAL": "M", "AT": "AT", "F": "F", "JF": "F", "CE": "CE",
}  # fmt: skip

_HM = re.compile(r"^(\d{1,2})([hH:.,])(\d{1,2})?$")
_HM_IN_TEXT = re.compile(r"(?<!\d)(\d{1,2})\s?([hH:.,])\s?(\d{2})(?!\d)")


def _hm(hh: int, mm: int) -> str | None:
    if hh == 24 and mm == 0:
        hh = 0
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        return None
    return f"{hh:02d}:{mm:02d}"


def normalize_time(text: str) -> tuple[str | None, bool]:
    """'8h30', '8.30', '830', 'O8:3O' -> ('08:30', corrigé ?)."""
    s = re.sub(r"\s+", "", text or "")
    s = re.sub(r"(min|mn|m)$", "", s, flags=re.I)
    if not s:
        return None, False
    fixed = s.translate(DIGIT_CONFUSIONS)
    corrected = fixed != s
    # séparateurs parasites lus par l'OCR : "08;30", "08'30"
    fixed = re.sub(r"[;'`’]", ":", fixed)

    m = _HM.match(fixed)
    if not m:
        # heure entourée de bruit ("17:00 1", ". 08h30") : on prend le premier motif hh:mm,
        # mais la valeur est marquée corrigée pour baisser sa confiance
        # (recherche sur le texte avec ses espaces : "17:00 1" ne doit pas devenir "17:001")
        spaced = re.sub(r"[;'`’]", ":", (text or "").translate(DIGIT_CONFUSIONS))
        found = _HM_IN_TEXT.search(spaced)
        if found:
            m = _HM.match(found.group(0).replace(" ", ""))
            corrected = True
    if m:
        hh, sep, mm = int(m.group(1)), m.group(2), m.group(3) or ""
        if len(mm) == 1:
            minutes = round(int(mm) * 6) if sep in ".," else int(mm)
        else:
            minutes = int(mm or 0)
        return _hm(hh, minutes), corrected
    if re.fullmatch(r"\d{3,4}", fixed):
        n = int(fixed)
        return _hm(n // 100, n % 100), corrected
    if re.fullmatch(r"\d{1,2}", fixed):
        return _hm(int(fixed), 0), corrected
    return None, corrected


def normalize_matricule(text: str, pattern: str) -> tuple[str | None, bool]:
    raw = re.sub(r"[\s.\-_/]", "", text or "")
    if not raw:
        return None, False
    if re.fullmatch(pattern, raw.upper()):
        return raw.upper(), False
    # préfixe alphabétique conservé, confusions corrigées dans la partie numérique
    # (avant passage en majuscules : "l" et "L" ne se confondent pas de la même façon) ;
    # on essaie du préfixe le plus long au plus court
    for split in range(min(3, len(raw)), -1, -1):
        candidate = (raw[:split] + raw[split:].translate(DIGIT_CONFUSIONS)).upper()
        if re.fullmatch(pattern, candidate):
            return candidate, True
    return None, False


def normalize_code(text: str) -> tuple[str | None, bool]:
    s = re.sub(r"[^A-Za-z]", "", text or "").upper()
    if not s:
        return None, False
    if s in ABSENCE_ALIASES:
        return ABSENCE_ALIASES[s], ABSENCE_ALIASES[s] != s
    # "0" lu à la place de "O"... rien de fiable : on laisse en revue
    return None, False


def normalize_name(text: str) -> str:
    s = unicodedata.normalize("NFC", text or "")
    s = re.sub(r"[^\w\s'\-]", " ", s)
    return re.sub(r"\s+", " ", s).strip().upper()


def normalize_minutes(text: str) -> tuple[str | None, bool]:
    """Pause ou HS : '30', '1h', '1h30', '1,5' -> minutes en texte."""
    s = re.sub(r"\s+", "", text or "").translate(DIGIT_CONFUSIONS)
    if not s:
        return None, False
    m = re.fullmatch(r"(\d+)[hH:](\d{1,2})?", s)
    if m:
        return str(int(m.group(1)) * 60 + int(m.group(2) or 0)), False
    m = re.fullmatch(r"(\d+)[.,](\d+)", s)
    if m:
        return str(round(float(f"{m.group(1)}.{m.group(2)}") * 60)), False
    if s.isdigit():
        n = int(s)
        # "2" = 2 heures, "30" = 30 minutes
        return str(n * 60 if n <= 12 else n), False
    return None, False


def score(engine_conf: float, valid: bool, corrected: bool) -> float:
    """Confiance du champ = confiance OCR x réussite des règles."""
    if not valid:
        return round(engine_conf * 0.4, 3)
    return round(engine_conf * (0.9 if corrected else 1.0), 3)
