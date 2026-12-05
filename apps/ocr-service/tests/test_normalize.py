import pytest

from app.normalize import normalize_code, normalize_matricule, normalize_minutes, normalize_time, score

PATTERN = r"^[A-Z]{0,3}\d{2,8}$"


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("8h30", "08:30"),
        ("08H30", "08:30"),
        ("8 h 30", "08:30"),
        ("8:30", "08:30"),
        ("8.30", "08:30"),
        ("830", "08:30"),
        ("0830", "08:30"),
        ("8h", "08:00"),
        ("8", "08:00"),
        ("8h5", "08:05"),
        ("8,5", "08:30"),
        ("17;45", "17:45"),
        ("24:00", "00:00"),
    ],
)
def test_time(raw, expected):
    assert normalize_time(raw)[0] == expected


def test_time_confusions_are_flagged():
    assert normalize_time("O8:3O") == ("08:30", True)
    assert normalize_time("l7h45") == ("17:45", True)
    assert normalize_time("08:30") == ("08:30", False)


@pytest.mark.parametrize("raw", ["", "abc", "25:00", "8:75", "12345"])
def test_time_rejects(raw):
    assert normalize_time(raw)[0] is None


def test_matricule():
    assert normalize_matricule("e 001", PATTERN) == ("E001", False)
    assert normalize_matricule("E0O1", PATTERN) == ("E001", True)
    assert normalize_matricule("l2345", PATTERN) == ("L2345", False)  # préfixe autorisé par le motif
    assert normalize_matricule("l2345", r"^\d{5}$") == ("12345", True)
    assert normalize_matricule("???", PATTERN) == (None, False)


def test_codes_and_minutes():
    assert normalize_code("cp") == ("CP", False)
    assert normalize_code("mal") == ("M", True)
    assert normalize_code("zz")[0] is None
    assert normalize_minutes("30")[0] == "30"
    assert normalize_minutes("1h30")[0] == "90"
    assert normalize_minutes("1,5")[0] == "90"
    assert normalize_minutes("2")[0] == "120"


def test_score():
    assert score(0.9, True, False) == 0.9
    assert score(0.9, True, True) == 0.81
    assert score(0.9, False, False) == 0.36


@pytest.mark.parametrize(
    "raw,expected",
    [("17:00 1", "17:00"), ("07:30  3", "07:30"), (". 08h30", "08:30"), ("| 16:30 |", "16:30")],
)
def test_time_with_noise_is_extracted_but_flagged(raw, expected):
    assert normalize_time(raw) == (expected, True)
