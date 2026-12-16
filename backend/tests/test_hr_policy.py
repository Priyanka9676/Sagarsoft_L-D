"""General Policy Documents through the real routes, with real access tokens: who may call what, the review workflow,
acknowledgement, the dashboard and reports, and how many statements the read routes run."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.core.config import get_settings
from app import models as lm
from app.core.database import get_db
from app.core.security import create_access_token
from app.main import app

ROLES = {"admin": 11, "hr": 12, "manager": 13, "employee": 14}
# privilege code -> the roles that hold it by default (sql_change_scripts/01-12-2026/lms_policy_privileges.sql)
DEFAULTS = {
    "policy.acknowledge": {"admin", "hr", "manager", "employee"},
    "policy.dashboard.view": {"admin", "hr", "manager"},
    "policy.admin": {"admin", "hr"},
    "policy.approve": {"admin", "manager"},
    "report.export": {"admin", "hr"},  # held outside the policies module in the real seed; the policy reports' files need it
    "report.organization.view": {"admin", "hr"},  # without it (a manager) the reports cover direct reports only
}
ADMIN, HR, MANAGER, EMPLOYEE, OTHER_PLACE, INACTIVE = 3001, 3002, 3003, 3004, 3005, 3006
BASE = "/lms/hr-policies"
PDF = b"%PDF-1.4 policy"


@pytest.fixture(autouse=True)
def storage(tmp_path, monkeypatch):
    folder = tmp_path / "hr-policy"
    monkeypatch.setattr(get_settings(), "lms_hr_policy_dir", str(folder))
    return folder


@pytest.fixture()
def people(db, world):
    db.add_all([lm.Role(id=i, code=c, name=c.title()) for c, i in ROLES.items()])
    for pid, (code, holders) in enumerate(DEFAULTS.items(), start=1):
        db.add(lm.Privilege(id=pid, code=code, name=code, module="policies"))
        db.add_all([lm.RolePrivilege(role_id=ROLES[role], privilege_id=pid, is_default=True) for role in holders])
    # one privilege outside the module, which the switch must not touch
    db.add(lm.Privilege(id=50, code="dashboard.view", name="View Dashboard", module="dashboard"))
    db.add_all([lm.RolePrivilege(role_id=i, privilege_id=50, is_default=True) for i in ROLES.values()])

    def user(id_, role, department="Sales", location="Pune", **kw):
        db.add(lm.LmsUser(
            id=id_, name=f"User {id_}", password_hash="x", role_id=ROLES[role],
            employee_code=f"U{id_}", department=department, location=location, **kw,
        ))

    user(ADMIN, "admin", department="HR")
    user(HR, "hr", department="HR")
    user(MANAGER, "manager")
    user(EMPLOYEE, "employee", department=" sales ", location="PUNE")  # matched ignoring case and spaces
    user(OTHER_PLACE, "employee", location="Delhi")
    user(INACTIVE, "employee", is_active=False)
    db.commit()


@pytest.fixture()
def call(Session, people):
    """`call(user_id, method, path, **kw)` -> response; user_id None sends no token."""
    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _db
    client = TestClient(app)

    def make(user_id, method, path, **kw):
        headers = {}
        if user_id is not None:
            with Session() as s:
                u = s.get(lm.LmsUser, user_id)
                token, _ = create_access_token(u.id, "x", u.token_epoch, u.employee_code)
            headers["Authorization"] = f"Bearer {token}"
        return client.request(method, BASE + path, headers=headers, **kw)

    yield make
    app.dependency_overrides.clear()


def create(call, number="HR-1", user=HR, filename="leave.pdf", **fields):
    data = {"policyNumber": number, "policyName": f"Policy {number}", **fields}
    return call(user, "POST", "", data=data, files={"document": (filename, PDF, "application/pdf")})


def publish(call, version_id):
    for user, action in ((HR, "submit"), (MANAGER, "approve"), (HR, "publish")):
        r = call(user, "POST", f"/versions/{version_id}/{action}")
        assert r.status_code == 200, r.text
    return r.json()


def new_version(call, policy_id, filename="v2.pdf"):
    r = call(HR, "POST", f"/{policy_id}/versions", files={"document": (filename, PDF, "application/pdf")})
    assert r.status_code == 201, r.text
    return r.json()


def acknowledge(call, user, version_id):
    assert call(user, "POST", f"/view/{version_id}").status_code == 200
    r = call(user, "POST", f"/view/{version_id}/acknowledge", json={"confirm": True})
    assert r.status_code == 200, r.text


# (method, path, roles allowed)
ROUTES = [
    ("GET", "/admin", {"admin", "hr", "manager"}),
    ("GET", "/admin/filters", {"admin", "hr", "manager"}),
    ("GET", "/1", {"admin", "hr", "manager"}),
    ("GET", "/versions/1/file", {"admin", "hr", "manager"}),
    ("POST", "", {"admin", "hr"}),
    ("PUT", "/1", {"admin", "hr"}),
    ("DELETE", "/1", {"admin", "hr"}),
    ("POST", "/1/versions", {"admin", "hr"}),
    ("POST", "/versions/1/submit", {"admin", "hr"}),
    ("POST", "/versions/1/publish", {"admin", "hr"}),
    ("POST", "/versions/1/archive", {"admin", "hr"}),
    ("POST", "/versions/1/approve", {"admin", "manager"}),
    ("POST", "/versions/1/reject", {"admin", "manager"}),
    ("POST", "/1/restore", {"admin"}),
    ("GET", "/my", set(ROLES)),
    ("GET", "/my/pending", set(ROLES)),
    ("POST", "/view/1", set(ROLES)),
    ("GET", "/view/1/file", set(ROLES)),
    ("POST", "/view/1/acknowledge", set(ROLES)),
    ("GET", "/dashboard", {"admin", "hr", "manager"}),
    ("GET", "/dashboard/policies", {"admin", "hr", "manager"}),
    ("GET", "/reports/employee-status", {"admin", "hr", "manager"}),
    ("GET", "/reports/viewed?versionId=1", {"admin", "hr", "manager"}),
    ("GET", "/reports/pending?versionId=1", {"admin", "hr", "manager"}),
    ("GET", "/reports/department-compliance?versionId=1", {"admin", "hr", "manager"}),
    ("GET", "/reports/version-history", {"admin", "hr", "manager"}),
    ("GET", "/reports/employee-status/export", {"admin", "hr"}),  # also needs report.export, which a manager does not hold
]
USER_OF = {"admin": ADMIN, "hr": HR, "manager": MANAGER, "employee": EMPLOYEE}


class TestAccess:
    @pytest.mark.parametrize("method,path,allowed", ROUTES)
    def test_needs_a_token_and_an_allowed_role(self, call, method, path, allowed):
        assert call(None, method, path).status_code == 401
        for role, user in USER_OF.items():
            code = call(user, method, path).status_code
            if role in allowed:
                assert code not in (401, 403), (role, code)
            else:
                assert code == 403, (role, code)

    def test_an_override_grants_and_revokes(self, call, db):
        approve = list(DEFAULTS).index("policy.approve") + 1
        for role, active in (("hr", True), ("manager", False)):
            db.add(lm.RolePrivilege(role_id=ROLES[role], privilege_id=approve, is_default=False, is_active=active))
        db.commit()
        assert call(HR, "POST", "/versions/1/approve").status_code == 404  # allowed in; there is no such version
        assert call(MANAGER, "POST", "/versions/1/approve").status_code == 403

    def test_restore_also_needs_the_admin_role(self, call):
        pid = create(call).json()["id"]
        call(HR, "DELETE", f"/{pid}")
        assert call(HR, "POST", f"/{pid}/restore").status_code == 403
        assert call(ADMIN, "POST", f"/{pid}/restore").status_code == 200

def _me(Session, user_id):
    with Session() as s:
        u = s.get(lm.LmsUser, user_id)
        token, _ = create_access_token(u.id, "x", u.token_epoch, u.employee_code)
    return TestClient(app).get("/lms/auth/me", headers={"Authorization": f"Bearer {token}"}).json()


class TestAuthoring:
    def test_create_makes_a_draft_1_0_and_stores_the_file(self, call, storage):
        r = create(call, category="Leave")
        assert r.status_code == 201, r.text
        body = r.json()
        [version] = body["versions"]
        assert (version["versionNumber"], version["status"]) == ("1.0", "draft")
        assert body["currentVersionId"] == version["id"] and body["publishedVersionId"] is None
        assert [h["action"] for h in version["history"]] == ["created"]
        assert "storagePath" not in version
        [stored] = (storage / str(body["id"]) / "1.0").iterdir()
        assert stored.read_bytes() == PDF and stored.name.endswith("_leave.pdf")

    def test_a_non_ascii_file_name_keeps_its_extension(self, call):
        r = create(call, filename="नीति.pdf")
        assert r.json()["versions"][0]["fileName"] == "document.pdf"

    def test_rules(self, call, storage):
        assert create(call, number=" ").json()["detail"] == "Policy Number and Policy Name are required."
        r = call(HR, "POST", "", data={"policyNumber": "A", "policyName": "B"})
        assert (r.status_code, r.json()["detail"]) == (422, "A policy document, video or written content is required.")
        assert create(call, filename="virus.exe").status_code == 422
        assert create(call, effectiveDate="31-12-2026").status_code == 422
        assert create(call).status_code == 201
        again = create(call, number="hr-1", policyName="Another")
        assert (again.status_code, again.json()["detail"]) == (409, "That Policy Number is already in use.")
        same_name = create(call, number="HR-2", policyName=" policy hr-1 ")
        assert (same_name.status_code, same_name.json()["detail"]) == (409, "That Policy Name is already in use.")
        assert len(list(storage.rglob("*.pdf"))) == 1

    def test_a_version_can_have_a_document_a_video_or_both(self, call, storage):
        mp4 = b"\x00\x00\x00\x18ftypmp42video"
        both = call(HR, "POST", "", data={"policyNumber": "V-1", "policyName": "Both"}, files={
            "document": ("leave.pdf", PDF, "application/pdf"), "video": ("intro.mp4", mp4, "video/mp4")})
        assert both.status_code == 201, both.text
        [v] = both.json()["versions"]
        assert (v["fileName"], v["videoName"], v["videoSizeBytes"]) == ("leave.pdf", "intro.mp4", len(mp4))
        only_video = call(HR, "POST", "", data={"policyNumber": "V-2", "policyName": "Video only"}, files={
            "video": ("intro.mp4", mp4, "video/mp4")})
        assert only_video.status_code == 201, only_video.text
        [w] = only_video.json()["versions"]
        assert (w["fileName"], w["videoName"]) == (None, "intro.mp4")
        listed = call(HR, "GET", "/admin").json()["items"]
        assert {r["policyNumber"]: (r["fileName"], r["videoName"]) for r in listed} == {
            "V-1": ("leave.pdf", "intro.mp4"), "V-2": (None, "intro.mp4")}
        # each file is served from its own address, and a missing one is a 404
        assert call(HR, "GET", f"/versions/{v['id']}/file").content == PDF
        r = call(HR, "GET", f"/versions/{v['id']}/file", params={"video": "true"})
        assert (r.content, r.headers["content-type"], r.headers["content-disposition"].split(";")[0]) == (
            mp4, "video/mp4", "inline")
        assert call(HR, "GET", f"/versions/{w['id']}/file").status_code == 404

    def test_a_video_can_be_a_link_and_a_file_wins_over_it(self, call, storage):
        link = "https://www.youtube.com/watch?v=abcdefghijk"
        r = call(HR, "POST", "", data={"policyNumber": "L-1", "policyName": "Link", "videoUrl": link})
        assert r.status_code == 201, r.text
        [v] = r.json()["versions"]
        assert (v["fileName"], v["videoName"], v["videoUrl"]) == (None, None, link)
        assert call(HR, "GET", f"/versions/{v['id']}/file", params={"video": "true"}).status_code == 404
        both = call(HR, "POST", "", data={"policyNumber": "L-2", "policyName": "File wins", "videoUrl": link},
                    files={"video": ("intro.mp4", b"\x00\x00ftyp", "video/mp4")})
        assert (both.json()["versions"][0]["videoName"], both.json()["versions"][0]["videoUrl"]) == ("intro.mp4", None)

    @pytest.mark.parametrize("link, message", [
        ("ftp://x.example/v.mp4", "The video link must start with https://"),
        ("javascript:alert(1)", "The video link must start with https://"),
        ("https://a.example/a b", "The video link cannot contain spaces."),
        ("https://a.example/" + "x" * 500, "The video link is too long."),
    ])
    def test_a_video_link_must_be_a_plain_web_address(self, call, link, message):
        r = call(HR, "POST", "", data={"policyNumber": "L-3", "policyName": "Bad link", "videoUrl": link})
        assert (r.status_code, r.json()["detail"]) == (422, message)

    def test_a_version_can_be_written_content_with_or_without_a_document(self, call, storage):
        html = "<p>Leave is <b>earned</b>.</p>"
        r = call(HR, "POST", "", data={"policyNumber": "C-1", "policyName": "Written", "content": html})
        assert r.status_code == 201, r.text
        [v] = r.json()["versions"]
        assert (v["content"], v["fileName"], v["videoName"]) == (html, None, None)
        assert call(HR, "GET", "/admin").json()["items"][0]["hasContent"] is True
        both = call(HR, "POST", "", data={"policyNumber": "C-2", "policyName": "Written + file", "content": html},
                    files={"document": ("leave.pdf", PDF, "application/pdf")})
        assert (both.json()["versions"][0]["content"], both.json()["versions"][0]["fileName"]) == (html, "leave.pdf")
        # an editor with nothing in it is no content; a picture alone is content
        empty = call(HR, "POST", "", data={"policyNumber": "C-3", "policyName": "Empty", "content": "<p></p>"})
        assert (empty.status_code, empty.json()["detail"]) == (422, "A policy document, video or written content is required.")
        pic = call(HR, "POST", "", data={"policyNumber": "C-4", "policyName": "Picture", "content": '<p><img src="https://x.example/a.png"></p>'})
        assert pic.status_code == 201, pic.text
        too_long = call(HR, "POST", "", data={"policyNumber": "C-5", "policyName": "Long", "content": "<p>" + "x" * 200_001 + "</p>"})
        assert (too_long.status_code, too_long.json()["detail"]) == (422, "The content is too long.")

    def test_the_editor_can_upload_pictures_and_videos_for_admins_only(self, call, storage):
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 32
        r = call(HR, "POST", "/uploads/media", params={"kind": "image"}, files={"file": ("a.png", png, "image/png")})
        assert r.status_code == 201 and r.json()["media"].endswith(".png"), r.text
        r = call(HR, "POST", "/uploads/media", params={"kind": "document"}, files={"file": ("a.pdf", PDF, "application/pdf")})
        assert r.status_code == 422
        r = call(EMPLOYEE, "POST", "/uploads/media", params={"kind": "image"}, files={"file": ("a.png", png, "image/png")})
        assert r.status_code == 403

    def test_the_video_resumes_where_the_reader_stopped(self, call):
        r = call(HR, "POST", "", data={"policyNumber": "R-1", "policyName": "Resume"},
                 files={"video": ("intro.mp4", b"\x00\x00\x00\x18ftypmp42video", "video/mp4")})
        vid = r.json()["versions"][0]["id"]
        publish(call, vid)
        progress = f"/view/{vid}/video-progress"
        assert call(EMPLOYEE, "POST", progress, json={"position": 5}).status_code == 409  # not opened yet

        def opened(user=EMPLOYEE):
            body = call(user, "POST", f"/view/{vid}").json()
            return body["videoPosition"], body["videoWatched"]

        assert opened() == (0, False)
        assert call(EMPLOYEE, "POST", progress, json={"position": 21.5}).status_code == 204
        assert opened() == (21.5, False)
        call(EMPLOYEE, "POST", progress, json={"position": 3})  # an earlier point never moves it back
        assert opened() == (21.5, False)
        assert opened(HR) == (0, False)  # each reader has their own place
        assert call(EMPLOYEE, "POST", progress, json={"position": 35, "watched": True}).status_code == 204
        assert opened() == (35, True)
        # once watched, the place is wherever they stop, earlier too
        call(EMPLOYEE, "POST", progress, json={"position": 12})
        assert opened() == (12, True)
        assert call(EMPLOYEE, "POST", progress, json={"position": -1}).status_code == 422

    def test_video_rules(self, call, storage):
        data = {"policyNumber": "V-3", "policyName": "Bad video"}
        r = call(HR, "POST", "", data=data, files={"video": ("clip.exe", b"x", "video/mp4")})
        assert (r.status_code, r.json()["detail"]) == (422, "Unsupported video type. Allowed: MP4, WebM, MOV, M4V, OGV.")
        r = call(HR, "POST", "", data=data, files={"video": ("clip.mp4", b"", "video/mp4")})
        assert (r.status_code, r.json()["detail"]) == (422, "The uploaded video is empty.")
        assert not list(storage.rglob("*.mp4"))

    def test_update_keeps_the_number_and_remove_restore(self, call):
        pid = create(call).json()["id"]
        r = call(HR, "PUT", f"/{pid}", json={"policyName": "Renamed", "location": "Pune", "isMandatory": True})
        assert (r.json()["policyName"], r.json()["policyNumber"], r.json()["isMandatory"]) == ("Renamed", "HR-1", True)
        assert call(HR, "PUT", f"/{pid}", json={"policyName": " "}).status_code == 422
        assert call(HR, "DELETE", f"/{pid}").json()["isActive"] is False
        assert call(HR, "GET", "/admin").json()["total"] == 0
        assert call(HR, "GET", "/admin?includeDeleted=true").json()["total"] == 1
        restored = call(ADMIN, "POST", f"/{pid}/restore").json()
        assert restored["isActive"] is True
        assert [h["action"] for h in restored["versions"][0]["history"]] == ["restored", "soft_deleted", "created"]

    def test_only_active_policies_hold_their_number_and_name(self, call):
        old = create(call).json()["id"]
        second = create(call, number="HR-2").json()["id"]
        r = call(HR, "PUT", f"/{second}", json={"policyName": "POLICY HR-1"})
        assert (r.status_code, r.json()["detail"]) == (409, "That Policy Name is already in use.")
        assert call(HR, "PUT", f"/{second}", json={"policyName": "policy hr-2"}).status_code == 200  # its own name

        call(HR, "DELETE", f"/{old}")
        assert create(call).status_code == 201  # same number and name as the removed one
        r = call(ADMIN, "POST", f"/{old}/restore")
        assert (r.status_code, r.json()["detail"]) == (409, "That Policy Number is already in use.")

    def test_admin_list_filters_and_paging(self, call):
        create(call, "HR-1", category="Leave", department="Sales")
        create(call, "HR-2", category="Conduct", isMandatory="true")
        assert call(HR, "GET", "/admin?q=hr-2").json()["items"][0]["policyNumber"] == "HR-2"
        assert call(HR, "GET", "/admin?category=Leave").json()["total"] == 1
        assert call(HR, "GET", "/admin?mandatoryOnly=true").json()["total"] == 1
        assert call(HR, "GET", "/admin?status=published").json()["total"] == 0
        past = call(HR, "GET", "/admin?page=9&pageSize=5").json()
        assert (past["page"], past["total"], len(past["items"])) == (1, 2, 2)

    def test_filters_list_the_locations_and_every_department(self, call):
        found = call(HR, "GET", "/admin/filters").json()
        assert found["locations"] == ["Delhi", "PUNE"]  # " PUNE " and "Pune" are one place
        assert found["departments"][:2] == ["IT", "Finance & Accounts"] and {"HR", "Sales"} <= set(found["departments"])


class TestWorkflow:
    def test_only_the_expected_state_moves_and_reject_needs_a_comment(self, call):
        vid = create(call).json()["currentVersionId"]
        for user, action in ((MANAGER, "approve"), (HR, "publish"), (HR, "archive")):
            assert call(user, "POST", f"/versions/{vid}/{action}", json={}).status_code == 409
        assert call(HR, "POST", f"/versions/{vid}/submit").status_code == 200
        assert call(HR, "POST", f"/versions/{vid}/submit").status_code == 409
        assert call(MANAGER, "POST", f"/versions/{vid}/reject", json={"comment": " "}).status_code == 422
        rejected = call(MANAGER, "POST", f"/versions/{vid}/reject", json={"comment": "Fix page 2"}).json()
        version = rejected["versions"][0]
        assert (version["status"], version["rejectionReason"]) == ("draft", "Fix page 2")

    def test_a_new_version_replaces_the_live_one_only_when_published(self, call, storage):
        body = create(call).json()
        pid, v1 = body["id"], body["currentVersionId"]
        publish(call, v1)
        acknowledge(call, EMPLOYEE, v1)
        v2 = new_version(call, pid)["currentVersionId"]
        assert call(HR, "GET", "/admin").json()["items"][0]["status"] == "draft"
        assert call(EMPLOYEE, "GET", "/my").json()["items"][0]["versionId"] == v1
        assert call(EMPLOYEE, "POST", f"/view/{v2}").status_code == 404

        after = publish(call, v2)
        for number in ("1.0", "2.0"):  # one folder per version
            assert len(list((storage / str(pid) / number).iterdir())) == 1
        assert [(v["versionNumber"], v["status"]) for v in after["versions"]] == [
            ("2.0", "published"), ("1.0", "archived")
        ]
        [mine] = call(EMPLOYEE, "GET", "/my").json()["items"]
        assert (mine["versionId"], mine["acknowledgedAt"]) == (v2, None)
        assert call(EMPLOYEE, "GET", f"/view/{v1}/file").status_code == 404
        assert call(HR, "GET", f"/versions/{v1}/file").status_code == 200
        assert call(HR, "GET", "/dashboard").json()["totalAcknowledgements"] == 1  # old versions still count

    def test_archive_takes_the_policy_off_the_employee_list(self, call):
        vid = create(call).json()["currentVersionId"]
        publish(call, vid)
        assert call(HR, "POST", f"/versions/{vid}/archive").json()["publishedVersionId"] is None
        assert call(EMPLOYEE, "GET", "/my").json()["total"] == 0


class TestAcknowledgement:
    def test_open_then_confirm_once(self, call, db):
        vid = create(call).json()["currentVersionId"]
        publish(call, vid)
        url = f"/view/{vid}/acknowledge"
        r = call(EMPLOYEE, "POST", url, json={"confirm": True})
        assert (r.status_code, r.json()["detail"]) == (409, "Please open and review the document before acknowledging it.")
        first = call(EMPLOYEE, "POST", f"/view/{vid}").json()
        assert call(EMPLOYEE, "POST", f"/view/{vid}").json()["viewedAt"] == first["viewedAt"]
        assert call(EMPLOYEE, "POST", url, json={"confirm": False}).status_code == 422
        assert call(EMPLOYEE, "POST", url, json={"confirm": True}).status_code == 200
        assert call(EMPLOYEE, "POST", url, json={"confirm": True}).status_code == 409
        row = db.query(lm.HrPolicyAcknowledgement).one()
        assert row.acknowledged_at and row.ip_address and row.user_agent

    def test_the_list_and_pending_widget_follow_the_audience(self, call):
        for number, fields in (
            ("ALL", {}), ("PUNE-SALES", {"department": "Sales", "location": "Pune", "isMandatory": "true"}),
        ):
            publish(call, create(call, number, **fields).json()["currentVersionId"])
        create(call, "DRAFT")
        mine = call(EMPLOYEE, "GET", "/my").json()["items"]
        assert [p["policyNumber"] for p in mine] == ["PUNE-SALES", "ALL"]  # mandatory first
        assert [p["policyNumber"] for p in call(OTHER_PLACE, "GET", "/my").json()["items"]] == ["ALL"]
        assert call(EMPLOYEE, "GET", "/my?q=sales").json()["total"] == 1
        acknowledge(call, EMPLOYEE, mine[0]["versionId"])
        assert [p["policyNumber"] for p in call(EMPLOYEE, "GET", "/my/pending").json()] == ["ALL"]

    @pytest.mark.parametrize("fields", [{"location": "Pune"}, {"department": "Sales", "location": "Pune"}])
    def test_only_the_audience_can_see_open_or_acknowledge_it(self, call, fields):
        vid = create(call, **fields).json()["currentVersionId"]
        publish(call, vid)
        assert call(OTHER_PLACE, "GET", "/my").json()["total"] == 0  # works in Delhi
        assert call(OTHER_PLACE, "GET", "/my/pending").json() == []
        for method, path, kw in (
            ("POST", f"/view/{vid}", {}), ("GET", f"/view/{vid}/file", {}),
            ("POST", f"/view/{vid}/acknowledge", {"json": {"confirm": True}}),
        ):
            assert call(OTHER_PLACE, method, path, **kw).status_code == 404, path
        acknowledge(call, EMPLOYEE, vid)  # Sales, Pune
        assert call(EMPLOYEE, "GET", f"/view/{vid}/file").status_code == 200

    def test_all_means_everyone(self, call):
        r = create(call, department="All", location="ALL")
        assert (r.json()["department"], r.json()["location"]) == (None, None)
        vid = r.json()["currentVersionId"]
        publish(call, vid)
        for user in (ADMIN, HR, MANAGER, EMPLOYEE, OTHER_PLACE):
            assert call(user, "GET", "/my").json()["total"] == 1, user
            acknowledge(call, user, vid)

    def test_files_are_inline_when_the_browser_can_draw_them(self, call):
        pdf = create(call, "P").json()["currentVersionId"]
        sheet = create(call, "X", filename="rates.xlsx").json()["currentVersionId"]
        for vid in (pdf, sheet):
            publish(call, vid)
        r = call(EMPLOYEE, "GET", f"/view/{pdf}/file")
        assert r.content == PDF and r.headers["content-disposition"].startswith("inline")
        assert r.headers["cache-control"] == "private, no-store"
        assert call(EMPLOYEE, "GET", f"/view/{sheet}/file").headers["content-disposition"].startswith("attachment")
        assert call(HR, "GET", f"/versions/{pdf}/file?download=true").headers["content-disposition"].startswith("attachment")


class TestReports:
    @pytest.fixture()
    def sales(self, call):
        """A published Sales policy: manager, employee and the Delhi employee are its audience."""
        vid = create(call, "S", department="Sales", isMandatory="true").json()["currentVersionId"]
        publish(call, vid)
        acknowledge(call, EMPLOYEE, vid)
        assert call(MANAGER, "POST", f"/view/{vid}").status_code == 200
        waiting = create(call, "W").json()["currentVersionId"]
        call(HR, "POST", f"/versions/{waiting}/submit")
        return vid

    def test_dashboard_and_status(self, call, sales):
        assert call(HR, "GET", "/dashboard").json() == {
            "totalPublished": 1, "mandatoryPublished": 1, "pendingReview": 1, "totalAcknowledgements": 1,
        }
        [row] = call(HR, "GET", "/reports/employee-status").json()["items"]
        assert (row["totalEmployees"], row["viewedCount"], row["acknowledgedCount"], row["pendingCount"]) == (3, 2, 1, 2)
        assert row["pctCompleted"] == 33.3
        assert len(call(HR, "GET", "/dashboard/policies").json()) == 1
        assert len(call(HR, "GET", "/dashboard/policies?includeUnpublished=true").json()) == 2

    def test_a_manager_sees_their_direct_reports_only(self, call, db, sales):
        db.get(lm.LmsUser, EMPLOYEE).manager_user_id = MANAGER
        db.commit()
        assert [r["userId"] for r in call(MANAGER, "GET", f"/reports/viewed?versionId={sales}").json()["items"]] == [EMPLOYEE]
        assert call(MANAGER, "GET", f"/reports/pending?versionId={sales}").json()["items"] == []  # OTHER_PLACE is not theirs
        [row] = call(MANAGER, "GET", "/reports/employee-status").json()["items"]
        assert (row["totalEmployees"], row["acknowledgedCount"]) == (1, 1)
        assert call(MANAGER, "GET", "/dashboard").json()["totalAcknowledgements"] == 1

    def test_per_version_reports(self, call, sales):
        viewed = call(HR, "GET", f"/reports/viewed?versionId={sales}").json()["items"]
        assert {r["userId"] for r in viewed} == {EMPLOYEE, MANAGER}
        pending = call(HR, "GET", f"/reports/pending?versionId={sales}").json()["items"]
        assert {r["userId"] for r in pending} == {MANAGER, OTHER_PLACE}
        assert pending[0]["daysPending"] == 0
        [dept] = call(HR, "GET", f"/reports/department-compliance?versionId={sales}").json()["items"]
        assert (dept["totalEmployees"], dept["viewed"], dept["acknowledged"], dept["pending"]) == (3, 2, 1, 2)
        assert call(HR, "GET", "/reports/version-history").json()["total"] == 2

    @pytest.mark.parametrize("report,rows", [
        ("employee-status", 1), ("viewed", 2), ("pending", 2), ("departments", 1), ("version-history", 2),
    ])
    def test_every_dashboard_report_exports_to_excel(self, call, sales, report, rows):
        from io import BytesIO
        from openpyxl import load_workbook

        r = call(ADMIN, "GET", f"/reports/{report}/export?format=xlsx&versionId={sales}")
        assert r.status_code == 200, r.text
        assert r.headers["content-disposition"].startswith("attachment") and ".xlsx" in r.headers["content-disposition"]
        sheet = load_workbook(BytesIO(r.content)).active
        assert sheet.tables and not sheet.auto_filter.ref  # a real Excel table, so its filter and sort buttons work
        grid = [[c for c in row] for row in sheet.iter_rows(values_only=True)]
        head = next(i for i, row in enumerate(grid) if row and row[0] in ("Policy Name", "Employee ID", "Department"))
        assert len([row for row in grid[head + 1:] if any(v is not None for v in row)]) == rows

    def test_the_export_needs_its_version_and_a_real_one(self, call, sales):
        assert call(ADMIN, "GET", "/reports/viewed/export").status_code == 422
        assert call(ADMIN, "GET", "/reports/viewed/export?versionId=99999").status_code == 404
        assert call(ADMIN, "GET", "/reports/nothing/export").status_code == 422

    @pytest.mark.parametrize("path", [
        "/admin", "/admin/filters", "/my", "/my/pending", "/dashboard", "/dashboard/policies",
        "/reports/employee-status", "/reports/viewed?versionId={v}", "/reports/pending?versionId={v}",
        "/reports/department-compliance?versionId={v}", "/reports/version-history",
    ])
    def test_each_read_runs_one_statement_after_sign_in(self, call, engine, sales, path):
        seen: list[str] = []

        def record(conn, cursor, statement, *args):
            seen.append(statement)

        event.listen(engine, "before_cursor_execute", record)
        try:
            assert call(ADMIN, "GET", path.format(v=sales)).status_code == 200
        finally:
            event.remove(engine, "before_cursor_execute", record)
        # `call` reads the user to sign the token; signing in loads user + role, then the one privilege query. Exactly
        # one statement is left for the route.
        assert len(seen) == (5 if path == "/admin/filters" else 4), seen  # the filters also read the departments
        assert "role_privileges" in seen[2]
