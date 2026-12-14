"""The fields of a user created or edited through the API follow the same rules as the Excel import: name (letters, single
spaces), email (at most 255 characters), and location and designation (letters, numbers, hyphens, single
spaces). They are checked on the request models. A department is checked against the departments table (test_departments)."""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas.admin import UserCreateIn, UserOut, UserPatchIn

FIELDS = ["location", "designation"]


def _create(**fields) -> UserCreateIn:
    return UserCreateIn(**{"employee_code": "E1", "name": "Some One", "role_code": "employee", **fields})


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("good", ["Pune", "Navi Mumbai", "Unit 5", "Pune-City", "Zürich", "  Pune City  "])
def test_allowed_values_are_accepted_and_trimmed(field, good):
    assert getattr(_create(**{field: good}), field) == good.strip()
    assert getattr(UserPatchIn(**{field: good}), field) == good.strip()


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("bad", ["Pune  City", "Pune_City", "Pune,", "R&D", "Pune.", "Sr. Engineer (Lead)", "x" * 121])
def test_anything_else_is_refused(field, bad):
    with pytest.raises(ValidationError):
        _create(**{field: bad})
    with pytest.raises(ValidationError):
        UserPatchIn(**{field: bad})


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("blank", [None, "", "   "])
def test_blank_means_none(field, blank):
    assert getattr(_create(**{field: blank}), field) is None
    assert getattr(UserPatchIn(**{field: blank}), field) is None  # an explicit blank clears the field


@pytest.mark.parametrize("good", ["Ravi Kumar", "Zoë"])
def test_a_name_is_letters_with_single_spaces(good):
    assert _create(name=good).name == good
    assert UserPatchIn(name=good).name == good


@pytest.mark.parametrize("bad", ["Ravi  Kumar", "Ravi2", "Ravi-Kumar", "Ravi_K", "R. Kumar", "x" * 151])
def test_any_other_name_is_refused(bad):
    with pytest.raises(ValidationError):
        _create(name=bad)
    with pytest.raises(ValidationError):
        UserPatchIn(name=bad)


def test_users_have_no_mobile_number_in_the_api():
    """A mobile number is not a field of a user: a request that still sends one has it ignored, and it is never returned."""
    assert "mobile_number" not in UserCreateIn.model_fields and "mobile_number" not in UserPatchIn.model_fields
    assert "mobile_number" not in UserOut.model_fields
    assert not hasattr(_create(mobile_number="9876543210"), "mobile_number")


def test_a_too_long_email_is_refused():
    with pytest.raises(ValidationError):
        _create(email="a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 63 + ".io")  # over 254 characters, as in the Excel import


@pytest.mark.parametrize("good", ["E1", "emp-001", "00123", "A" * 60])
def test_an_employee_code_is_letters_numbers_and_hyphens(good):
    assert _create(employee_code=good).employee_code == good
    assert UserPatchIn(employee_code=good).employee_code == good


@pytest.mark.parametrize("bad", ["E 1", "E_1", "E.1", "E@1", "A" * 61])
def test_any_other_employee_code_is_refused(bad):
    with pytest.raises(ValidationError):
        _create(employee_code=bad)
    with pytest.raises(ValidationError):
        UserPatchIn(employee_code=bad)


def test_a_blank_employee_code_means_none():
    assert _create(employee_code="", email="a@acme.io").employee_code is None
