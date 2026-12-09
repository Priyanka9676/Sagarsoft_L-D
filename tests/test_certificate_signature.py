"""Uploaded signature images on certificate templates: saved with the slot and returned to both apps, which draw them
(on screen and in the downloaded PDF) from the certificate details. Where the pictures are kept is in
test_certificate_images.py."""
from __future__ import annotations

import io
import uuid
from datetime import datetime
from types import SimpleNamespace

import pytest
from PIL import Image

from app import models as m
from app.services import certificates as service
from app.services import course_covers

SIGNATURE = "a" * 32 + ".png"
OTHER = "b" * 32 + ".png"
CERT = SimpleNamespace(
    number="LMS-0001", learner_name="Ann", course_name="Safety", score=90, issued_at=datetime(2026, 10, 1), valid_until=None,
    tenant_id=1, certificate_templates_id=1,
)


def url(certificate_id, name: str) -> str:
    """How a template's stored picture is given to the apps (services/certificate_images.py)."""
    return f"/certificate-templates/{certificate_id}/images/{name}"


@pytest.fixture()
def course_cover_dir(tmp_path, monkeypatch):
    folder = tmp_path / "course-covers"
    folder.mkdir()
    monkeypatch.setattr(course_covers, "covers_root", lambda: folder)
    return folder


def signers_sent(db) -> list[tuple[str, str, str | None]]:
    """The signers in the certificate details both apps draw from."""
    return [(s.title, s.name, s.image) for s in service.detail_out(db, CERT).signers]


def slot(title: str, image: str | None = None, enabled: bool = True) -> dict:
    return {"enabled": enabled, "title": title, "name": "", "image": image}


def template(db, *slots: dict) -> m.CertificateTemplate:
    t = m.CertificateTemplate(
        name="Signed", logo="Text logo", colors=["#5c2d91", "#f5b800", "#ffffff"], status="Active",
        signatures=[s["title"] for s in slots if s["enabled"]], signature_details=list(slots),
    )
    db.add(t)
    db.commit()
    CERT.certificate_templates_id = t.id  # the certificate under test was issued under this template
    return t


def test_design_carries_only_enabled_slots_images(db):
    t = template(db, slot("HR", SIGNATURE), slot("L&D", OTHER, enabled=False))
    assert service.design_for(db, t.id).signers == (("HR", "", SIGNATURE),)


def test_slot_without_an_image_key_still_works(db):
    # templates saved before signatures could be uploaded
    t = template(db, {"enabled": True, "title": "HR", "name": "Asha"})
    assert service.design_for(db, t.id).signers == (("HR", "Asha", None),)


def test_slot_with_signature_name_and_designation(db):
    t = template(db, {"enabled": True, "title": "Academic Director", "name": "Asha Rao", "image": SIGNATURE})
    design = service.design_for(db, t.id)
    assert design.signers == (("Academic Director", "Asha Rao", SIGNATURE),)


def test_the_details_send_each_signature(db):
    t = template(db, slot("HR", SIGNATURE), slot("L&D", OTHER))
    assert signers_sent(db) == [("HR", "", url(t.certificate_id, SIGNATURE)), ("L&D", "", url(t.certificate_id, OTHER))]


def test_the_details_send_one_signature_and_one_without(db):
    t = template(db, slot("HR", SIGNATURE), slot("L&D"))
    assert signers_sent(db) == [("HR", "", url(t.certificate_id, SIGNATURE)), ("L&D", "", None)]


def test_at_most_two_signers_are_sent(db):
    template(db, slot("HR", SIGNATURE), slot("L&D", OTHER), slot("CEO"))
    assert [title for title, _, _ in signers_sent(db)] == ["HR", "L&D"]


def test_a_template_without_signers_sends_the_default_signer(db):
    template(db, slot("HR", enabled=False))
    assert signers_sent(db) == [(service._DEFAULT_SIGNER, "", None)]


def png_bytes() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 20), (0, 0, 120)).save(buffer, "PNG")
    return buffer.getvalue()


def test_an_uploaded_signature_waits_in_the_uploads_folder(api, world, course_cover_dir, certificate_templates_dir):
    r = api(world.admin_id).post("/lms/certificate-templates/upload-signature", files={"file": ("sign.png", png_bytes(), "image/png")})
    assert r.status_code == 201
    preview = r.json()["signatureImage"]
    assert preview.startswith("/certificate-templates/uploads/")
    assert (certificate_templates_dir / "uploads" / preview.rsplit("/", 1)[1]).is_file()
    assert list(course_cover_dir.iterdir()) == []


def test_only_a_valid_image_can_be_uploaded(api, world, certificate_templates_dir):
    r = api(world.admin_id).post("/lms/certificate-templates/upload-signature", files={"file": ("sign.png", b"not a png", "image/png")})
    assert r.status_code == 422
    assert not (certificate_templates_dir / "uploads").exists() or list((certificate_templates_dir / "uploads").iterdir()) == []


def test_template_api_keeps_the_image(api, world):
    client = api(world.admin_id)
    body = {"name": "Signed", "colors": ["#5c2d91", "#f5b800", "#ffffff"], "signatures": ["HR"], "signatureDetails": [slot("HR", SIGNATURE)]}
    created = client.post("/lms/certificate-templates", json=body)
    assert created.status_code == 201
    assert created.json()["signatureDetails"][0]["image"] == url(created.json()["certificateId"], SIGNATURE)
    removed = client.put(f"/lms/certificate-templates/{created.json()['certificateId']}", json={"signatureDetails": [slot("HR")]})
    assert removed.status_code == 200
    assert removed.json()["signatureDetails"][0]["image"] is None


def test_an_app_can_read_the_certificate_images_cross_origin(api, world, course_cover_dir, certificate_templates_dir):
    # Both apps download the certificate by drawing it into an image in the browser, which needs CORS on its images.
    cover = "c" * 32 + ".png"
    (course_cover_dir / cover).write_bytes(png_bytes())
    certificate_id = uuid.uuid4()
    (certificate_templates_dir / str(certificate_id)).mkdir(parents=True)
    (certificate_templates_dir / str(certificate_id) / SIGNATURE).write_bytes(png_bytes())
    (certificate_templates_dir / "uploads").mkdir()
    (certificate_templates_dir / "uploads" / OTHER).write_bytes(png_bytes())
    client = api(world.admin_id)
    paths = (
        url(certificate_id, SIGNATURE), f"/certificate-templates/uploads/{OTHER}",
        f"/courses/covers/{cover}",
    )
    for path in paths:
        served = client.get(path, headers={"Origin": "http://localhost:5173"})
        assert served.status_code == 200 and served.headers["access-control-allow-origin"] == "http://localhost:5173", path
