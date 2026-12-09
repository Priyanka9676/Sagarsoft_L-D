"""Certificate template pictures, kept like brand images (services/certificate_images.py): one folder per certificate,
named after its certificate_id and shared by every version of the template. An upload waits in uploads/ until the
template is saved; the apps are given each picture's URL and send it back unchanged."""
from __future__ import annotations

import io
import uuid
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi import UploadFile
from PIL import Image
from sqlalchemy import select

from app import models as m
from app.services import certificate_templates as lms_service
from app.services import certificates as cert_service
from app.schemas.certificates import CertificateTemplateIn

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]


def png(color=(0, 0, 120)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 20), color).save(buffer, "PNG")
    return buffer.getvalue()


def upload(client, signature: bool = False) -> str:
    """Uploads a picture as the Kanvas editor does; returns its preview URL."""
    path, key = ("upload-signature", "signatureImage") if signature else ("upload-image", "image")
    r = client.post(f"/lms/certificate-templates/{path}", files={"file": ("picture.png", png(), "image/png")})
    assert r.status_code == 201, r.text
    return r.json()[key]


def name_of(url: str) -> str:
    return url.rsplit("/", 1)[1]


def url(certificate_id, name: str) -> str:
    return f"/certificate-templates/{certificate_id}/images/{name}"


def body(**extra) -> dict:
    return {"name": "Pictured", "colors": COLORS, "signatures": ["HR"], **extra}


def signer(image: str | None) -> dict:
    return {"enabled": True, "title": "HR", "name": "Asha", "image": image}


def issued_under(template_id: int) -> SimpleNamespace:
    return SimpleNamespace(
        number="LMS-0001", learner_name="Ann", course_name="Safety", score=90, issued_at=datetime(2026, 10, 1),
        valid_until=None, tenant_id=1, certificate_templates_id=template_id,
    )


def test_an_upload_waits_in_uploads_and_is_served_for_the_preview(api, world, certificate_templates_dir):
    client = api(world.admin_id)
    preview = upload(client)
    assert preview.startswith("/certificate-templates/uploads/")
    assert (certificate_templates_dir / "uploads" / name_of(preview)).is_file()
    served = client.get(preview)
    assert served.status_code == 200 and served.headers["content-type"] == "image/png"


def test_saving_moves_the_pictures_into_the_certificates_folder(api, world, db, certificate_templates_dir):
    client = api(world.admin_id)
    logo, background, signature = upload(client), upload(client), upload(client, signature=True)
    r = client.post("/lms/certificate-templates", json=body(logo=logo, backgroundImage=background, signatureDetails=[signer(signature)]))
    assert r.status_code == 201, r.text
    created = r.json()
    cid = created["certificateId"]
    names = {name_of(logo), name_of(background), name_of(signature)}
    assert {p.name for p in (certificate_templates_dir / cid).iterdir()} == names
    assert list((certificate_templates_dir / "uploads").iterdir()) == []
    given = (created["logo"], created["backgroundImage"], created["signatureDetails"][0]["image"])
    assert given == (url(cid, name_of(logo)), url(cid, name_of(background)), url(cid, name_of(signature)))
    assert all(client.get(u).status_code == 200 for u in given)
    row = db.scalars(select(m.CertificateTemplate).where(m.CertificateTemplate.certificate_id == uuid.UUID(cid))).one()
    assert (row.logo, row.background_image, row.signature_details[0]["image"]) == (name_of(logo), name_of(background), name_of(signature))


def test_every_version_keeps_its_own_pictures_in_the_one_folder(api, world, db, certificate_templates_dir):
    client = api(world.admin_id)
    first_logo = upload(client)
    created = client.post("/lms/certificate-templates", json=body(logo=first_logo)).json()
    cid = created["certificateId"]
    second_logo = upload(client)
    edited = client.put(f"/lms/certificate-templates/{cid}", json={"logo": second_logo})
    assert edited.status_code == 200 and edited.json()["version"] == 2
    assert edited.json()["logo"] == url(cid, name_of(second_logo))
    assert {p.name for p in (certificate_templates_dir / cid).iterdir()} == {name_of(first_logo), name_of(second_logo)}
    # a certificate issued under the first version still draws the first logo, which is still served
    old = cert_service.detail_out(db, issued_under(created["id"]))
    assert old.logo == url(cid, name_of(first_logo)) and client.get(old.logo).status_code == 200
    assert cert_service.detail_out(db, issued_under(edited.json()["id"])).logo == url(cid, name_of(second_logo))


def test_an_edit_sends_a_kept_picture_back_as_its_url(api, world, certificate_templates_dir):
    client = api(world.admin_id)
    created = client.post("/lms/certificate-templates", json=body(logo=upload(client))).json()
    edited = client.put(f"/lms/certificate-templates/{created['certificateId']}", json={"logo": created["logo"], "titleText": "Merit"})
    assert edited.status_code == 200 and edited.json()["version"] == 2
    assert edited.json()["logo"] == created["logo"]
    assert len(list((certificate_templates_dir / created["certificateId"]).iterdir())) == 1


def test_an_edit_does_not_fail_on_a_picture_whose_file_is_missing(api, world):
    # a template saved before the folders: its picture is not in the certificate's folder
    client = api(world.admin_id)
    created = client.post("/lms/certificate-templates", json=body(logo="d" * 32 + ".png")).json()
    edited = client.put(f"/lms/certificate-templates/{created['certificateId']}", json={"logo": created["logo"], "titleText": "Merit"})
    assert edited.status_code == 200 and edited.json()["logo"] == created["logo"]


def test_the_same_upload_may_be_on_two_fields(api, world, certificate_templates_dir):
    client = api(world.admin_id)
    preview = upload(client)
    r = client.post("/lms/certificate-templates", json=body(logo=preview, tenantLogo=preview))
    assert r.status_code == 201, r.text
    assert r.json()["logo"] == r.json()["tenantLogo"] == url(r.json()["certificateId"], name_of(preview))


def test_a_template_started_from_another_one_gets_its_own_copy(api, world, learner, certificate_templates_dir):
    kanvas = api(world.admin_id).post("/lms/certificate-templates", json=body(logo=upload(api(world.admin_id)))).json()
    own = lms_service.create(learner(world.learner_a), None, CertificateTemplateIn(name="Acme Copy", colors=COLORS, logo=kanvas["logo"]))
    name = name_of(kanvas["logo"])
    assert own.logo == url(own.certificate_id, name)
    assert (certificate_templates_dir / str(own.certificate_id) / name).is_file()
    assert (certificate_templates_dir / kanvas["certificateId"] / name).is_file()  # copied, not moved


def test_a_tenants_upload_moves_into_its_templates_folder(learner, world, certificate_templates_dir):
    ctx = learner(world.learner_a)
    preview = lms_service.upload_signature(UploadFile(file=io.BytesIO(png()), filename="sign.png")).signature_image
    assert preview.startswith("/certificate-templates/uploads/")
    own = lms_service.create(ctx, None, CertificateTemplateIn(name="Signed", colors=COLORS, signature_details=[signer(preview)]))
    assert own.signature_details[0]["image"] == url(own.certificate_id, name_of(preview))
    assert (certificate_templates_dir / str(own.certificate_id) / name_of(preview)).is_file()


@pytest.mark.parametrize("value", [
    "/certificate-templates/uploads/" + "f" * 32 + ".png",  # no such upload (or it was already used)
    "/certificate-templates/uploads/../secret.png",
    f"/certificate-templates/{uuid.UUID(int=7)}/images/" + "c" * 32 + ".png",  # another certificate, no such picture
    "/courses/covers/" + "c" * 32 + ".png",
    "https://example.com/picture.png",
    "Some text",
])
def test_a_picture_that_is_not_ours_is_refused(api, world, value):
    r = api(world.admin_id).post("/lms/certificate-templates", json=body(backgroundImage=value))
    assert r.status_code == 422


def test_a_signature_that_is_not_ours_is_refused(api, world):
    r = api(world.admin_id).post("/lms/certificate-templates", json=body(signatureDetails=[signer("https://example.com/sign.png")]))
    assert r.status_code == 422


def test_the_logo_may_still_be_text(api, world):
    client = api(world.admin_id)
    assert client.post("/lms/certificate-templates", json=body(name="Default logo")).json()["logo"] == "Company Default"
    assert client.post("/lms/certificate-templates", json=body(name="Typed", logo="Acme Learning")).json()["logo"] == "Acme Learning"
    assert client.post("/lms/certificate-templates", json=body(name="Long", logo="x" * 81)).status_code == 422


@pytest.mark.parametrize("path", [
    f"/certificate-templates/{uuid.UUID(int=7)}/images/" + "a" * 32 + ".png",  # no such picture
    f"/certificate-templates/{uuid.UUID(int=7)}/images/..%2F..%2Fsecret.png",
    "/certificate-templates/uploads/" + "a" * 32 + ".png",
    "/certificate-templates/uploads/not-a-picture",
])
def test_nothing_else_is_served(api, world, path):
    assert api(world.admin_id).get(path).status_code == 404
