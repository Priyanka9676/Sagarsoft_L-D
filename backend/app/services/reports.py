"""Report use-case rules on top of repositories/reports.py (which owns every query and filters it before any
aggregation): shaping rows into report dictionaries and the rate / average maths.

Definitions (as in the Flask LMS): participant = active user with at least one completed enrolment; group report
pending = employees - participants; category report pending = users enrolled - participants; completion rate =
completed / enrolments; feedback is reported per course.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from ..core.utils import utcnow
from ..repositories import audience as audience_repo, reports as repo
from ..schemas.common import DateRange
from . import audience, departments
from .quiz import DEFAULT_PASS_SCORE

EXPORT_ROW_CAP = 50_000

# The Training Feedback form (statements and scale) exactly as the learner answers it (kanvas-lms-frontend
# features/self-service/feedbackForm.ts, from the source LMS's lms_feedback.py).
FEEDBACK_SCALE = [(5, "Strongly agree"), (4, "Agree"), (3, "Neutral"), (2, "Disagree"), (1, "Strongly disagree")]
FEEDBACK_STATEMENTS = [
    ("q1", "The training met my expectations"),
    ("q2", "I will be able to apply the knowledge learned"),
    ("q3", "The training objectives for each topic were identified and followed"),
    ("q4", "The content was organized and easy to follow"),
    ("q5", "The materials distributed were pertinent and useful"),
    ("q6", "The trainer was knowledgeable"),
    ("q7", "The quality of instruction was good"),
    ("q8", "The trainer met the training objectives"),
    ("q9", "Class participation and interaction were encouraged"),
    ("q10", "Adequate time was provided for questions and discussion"),
]
TRAINER_KEYS = ("q6", "q7", "q8")
CONTENT_KEYS = tuple(k for k, _ in FEEDBACK_STATEMENTS if k not in TRAINER_KEYS)
OVERALL_RATINGS = [("excellent", "Excellent"), ("good", "Good"), ("average", "Average"), ("poor", "Poor"), ("very_poor", "Very poor")]
OVERALL_RATING_LABELS = dict(OVERALL_RATINGS)
OVERALL_RATING_SCORE = {"excellent": 5, "good": 4, "average": 3, "poor": 2, "very_poor": 1}


def _z(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="seconds") + "Z" if dt else None


def _avg(values) -> float | None:
    vals = [v for v in values if v is not None]
    return round(sum(vals) / len(vals), 2) if vals else None


# ------------------------------------------------------------------------------------------- completion
def status_label(status: str, attempts: int) -> str:
    """"Pass (1 attempt)" / "Completed" (no assessment) / "Failed (3 attempts)" / "In Progress" / "Enrolled" - as the source report's status column. Reports
    keep showing how many attempts a learner made; there is just no "of N allowed" any more (attempts are not limited)."""
    noun = "attempt" if attempts == 1 else "attempts"
    if status == "completed":
        return f"Pass ({attempts} {noun})" if attempts else "Completed"
    if attempts:
        return f"Failed ({attempts} {noun})"
    return "In Progress" if status == "in_progress" else "Enrolled"


def completion_report(
    db: Session, rng: DateRange, *, offset: int | None, limit: int | None, **filters
) -> tuple[list[dict], int, dict]:
    rows = repo.completion_rows(db, rng, offset=offset, limit=limit, **filters)
    # org / band / grade come from the designation's place on the bands and grades chart
    placed = {name.lower(): (org, band, grade) for name, org, band, grade in audience_repo.title_rows(db)}
    items = []
    for r in rows:
        org, band, grade = placed.get((r.designation or "").strip().lower(), (None, None, None))
        status = r.status.value
        # Reports still show how many attempts the learner made (`attemptCount`, the status label and the score report).
        attempts = int(r.attempt_count or 0)
        items.append(
            {
                "enrollmentId": r.enrollment_id, "employeeName": r.employee_name, "email": r.email,
                "employeeCode": r.employee_code, "department": r.department, "org": org, "band": band, "grade": grade,
                "courseName": r.course_name, "category": r.category, "batchName": r.batch_name, "status": status,
                "statusLabel": status_label(status, attempts),
                "attemptCount": attempts,
                # a completed enrolment is 100% by definition (progress can lag behind status on older records)
                "progressPct": 100 if status == "completed" else r.progress_pct,
                "score": float(r.quiz_score) if r.quiz_score is not None else None,
                "hasScoreReport": attempts > 0,
                "enrolledAt": _z(r.created_at), "completedAt": _z(r.completed_at),
                "certificateId": r.certificate_id, "certificateNumber": r.certificate_number,
            }
        )
    c = repo.completion_counts(db, rng, utcnow().date(), **filters)
    summary = {
        "total": c["total"], "completed": c["completed"], "inProgress": c["in_progress"], "enrolled": c["enrolled"],
        "completionRate": round(c["completed"] / c["total"] * 100, 2) if c["total"] else 0,
        "certificatesIssued": c["certificates"], "overdue": c["overdue"],
    }
    return items, c["total"], summary


def completion_filter_options(db: Session, team: int | None = None) -> dict:
    o = repo.completion_filter_options(db, team)
    bands, grades = audience.band_and_grade_names(db)
    return {
        # the Org / Band / Grade drop-downs offer what has a job title on the chart (sent here: report viewers may
        # not have the privilege of /job-titles)
        "titles": [{"name": n, "org": org, "band": b, "grade": g} for n, org, b, g in audience_repo.title_rows(db)],
        "bands": bands,
        "grades": grades,
        "departments": list(departments.by_lower_name(db).values()),
        "courses": [{"id": cid, "name": name} for cid, name in o["courses"]],
        "batches": [{"batchId": str(bid), "name": name, "courseId": cid} for bid, name, cid in o["batches"]],
    }


# ------------------------------------------------------------------------------------- group / category
def group_training_report(db: Session, rng: DateRange, team: int | None = None) -> tuple[list[dict], dict]:
    """One row per location (every location with active employees, plus any with enrolments) and a TOTAL row that is
    the column sums."""
    employees = repo.employees_by_location(db, team)
    agg = {r.grp: r for r in repo.participation_by_location(db, rng, team)}
    rows = []
    for name in sorted(set(employees) | set(agg)):
        a = agg.get(name)
        n_employees = employees.get(name, 0)
        participants = a.participants if a else 0
        rows.append(
            {
                "location": name, "employees": n_employees,
                "elearningSessions": a.sessions if a else 0, "participants": participants,
                "totalTrainingHours": round(float(a.hours), 1) if a else 0.0, "male": a.male if a else 0,
                "female": a.female if a else 0, "pendingParticipants": max(0, n_employees - participants),
            }
        )
    totals = {"location": "TOTAL"}
    for k in ("employees", "elearningSessions", "participants", "male", "female", "pendingParticipants"):
        totals[k] = sum(r[k] for r in rows)
    totals["totalTrainingHours"] = round(sum(r["totalTrainingHours"] for r in rows), 1)
    return rows, totals


def category_report(db: Session, rng: DateRange, team: int | None = None) -> tuple[list[dict], dict]:
    rows = []
    for a in sorted(repo.participation_by_category(db, rng, team), key=lambda r: r.grp):
        hours = round(float(a.hours), 1)
        rows.append(
            {
                "category": a.grp, "elearningSessions": a.sessions, "participants": a.participants, "totalHours": hours,
                "hoursPerEmployee": round(hours / a.participants, 1) if a.participants else 0.0,
                "pendingParticipants": a.enrolled_users - a.participants,
            }
        )
    hours = round(sum(r["totalHours"] for r in rows), 1)
    participants = sum(r["participants"] for r in rows)
    totals = {
        "category": "TOTAL", "elearningSessions": sum(r["elearningSessions"] for r in rows), "participants": participants,
        "totalHours": hours, "hoursPerEmployee": round(hours / participants, 1) if participants else 0.0,
        "pendingParticipants": sum(r["pendingParticipants"] for r in rows),
    }
    return rows, totals


# ------------------------------------------------------------------------------- participation drill-down
def participation_report(
    db: Session, dim: str, key: str | None, view: str, rng: DateRange, *, offset: int, limit: int, team: int | None = None
) -> dict:
    rows, total = repo.participation_detail(db, dim, key, view, rng, offset=offset, limit=limit, team=team)
    today = utcnow().date()
    items = [
        {
            "enrollmentId": r.enrollment_id, "employeeCode": r.employee_code, "employeeName": r.employee_name, "email": r.email,
            "location": r.location, "department": r.department, "courseName": r.course_name,
            "category": r.category or repo.UNCATEGORISED, "status": r.status.value, "progressPct": r.progress_pct,
            "completedAt": _z(r.completed_at), "daysPending": (today - r.created_at.date()).days if r.created_at else None,
        }
        for r in rows
    ]
    return {
        "items": items, "total": total, "keys": repo.participation_keys(db, dim, team),
        "pendingEmployees": repo.participation_pending_employees(db, dim, key, rng, team),
    }


# ----------------------------------------------------------------------------------------------- feedback
def _empty_feedback(courses: list[dict]) -> dict:
    return {
        "courseId": None, "courseName": "", "courses": courses, "responseCount": 0, "completedCount": 0, "responseRate": 0,
        "scale": [{"value": v, "label": label} for v, label in FEEDBACK_SCALE],
        "statements": [], "trainerAvg": None, "contentAvg": None, "overallAvg": None, "combinedAvg": None,
        "overallDist": {k: 0 for k, _ in OVERALL_RATINGS},
        "overallRatings": [{"code": k, "label": label} for k, label in OVERALL_RATINGS], "comments": [],
    }


def feedback_report(db: Session, rng: DateRange, course_id: int | None, team: int | None = None) -> dict:
    """Ratings of ONE course (the first course with feedback when `course_id` is not given), as the source report."""
    courses = [{"id": cid, "name": name, "responses": n} for cid, name, n in repo.feedback_courses(db, rng, team)]
    if not courses:
        return _empty_feedback(courses)
    chosen = next((c for c in courses if c["id"] == course_id), None) if course_id is not None else None
    if chosen is None and course_id is not None:
        chosen = {"id": course_id, "name": "", "responses": 0}  # a course without feedback: an empty report for it
    chosen = chosen or courses[0]
    rows = repo.feedback_rows(db, rng, chosen["id"], team)
    completed = repo.completed_enrollment_count(db, chosen["id"], team)

    def rating(ratings: dict | None, key: str) -> int | None:
        v = (ratings or {}).get(key)
        return v if isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 5 else None

    statements = []
    for key, text in FEEDBACK_STATEMENTS:
        col = [rating(r.ratings, key) for r in rows]
        statements.append(
            {
                "key": key, "text": text, "avg": _avg(col), "count": sum(1 for v in col if v is not None),
                "dist": {str(v): sum(1 for x in col if x == v) for v, _ in FEEDBACK_SCALE},
            }
        )
    overall_codes = [getattr(r.overall_rating, "value", r.overall_rating) for r in rows]
    comments = [
        {
            "employeeName": r.name, "department": r.department, "location": r.location,
            "overallRating": OVERALL_RATING_LABELS.get(code, code), "submittedAt": _z(r.submitted_at), "text": r.improvement_text.strip(),
        }
        for r, code in zip(rows, overall_codes) if (r.improvement_text or "").strip()
    ]
    return {
        "courseId": chosen["id"], "courseName": chosen["name"], "courses": courses,
        "responseCount": len(rows), "completedCount": completed,
        "responseRate": round(len(rows) / completed * 100) if completed else 0,
        "scale": [{"value": v, "label": label} for v, label in FEEDBACK_SCALE],
        "statements": statements,
        "trainerAvg": _avg(rating(r.ratings, k) for r in rows for k in TRAINER_KEYS),
        "contentAvg": _avg(rating(r.ratings, k) for r in rows for k in CONTENT_KEYS),
        "overallAvg": _avg(OVERALL_RATING_SCORE.get(c) for c in overall_codes),
        "combinedAvg": _avg(s["avg"] for s in statements),
        "overallDist": {k: sum(1 for c in overall_codes if c == k) for k, _ in OVERALL_RATINGS},
        "overallRatings": [{"code": k, "label": label} for k, label in OVERALL_RATINGS],
        "comments": comments,
    }


# ------------------------------------------------------------------------------------------ score report
def score_report(db: Session, enrollment_id: int, team: int | None = None) -> dict | None:
    """The final-assessment attempts of an enrolment with every question reviewed (None: no such enrolment)."""
    head = repo.score_report_header(db, enrollment_id, team)
    if head is None:
        return None
    attempts = repo.final_attempts(db, enrollment_id)
    questions = repo.questions_by_id(db, sorted({int(q) for a in attempts for q in (a.question_ids or [])}))
    out = []
    for a in attempts:
        reviewed = []
        for qid in a.question_ids or []:
            q = questions.get(int(qid))
            if q is None:
                continue
            given = (a.answers or {}).get(str(qid))
            selected = set(given) if isinstance(given, list) else ({given} if isinstance(given, int) else set())
            correct = selected == {q.correct_index}
            reviewed.append(
                {
                    "text": q.text, "marks": max(1, q.marks or 1), "isCorrect": correct,
                    "explanation": q.explanation or None,
                    "options": [
                        {"text": text, "isCorrect": i == q.correct_index, "selected": i in selected}
                        for i, text in enumerate(q.options or [])
                    ],
                }
            )
        out.append(
            {
                "attemptNo": a.attempt_no, "scoredMarks": a.scored_marks, "totalMarks": a.total_marks,
                "scorePct": float(a.score_pct), "passed": a.passed, "submittedAt": _z(a.submitted_at), "questions": reviewed,
            }
        )
    name, email, course, pass_score = head
    return {
        "enrollmentId": enrollment_id, "employeeName": name, "email": email, "courseName": course,
        "passScore": pass_score if pass_score is not None else DEFAULT_PASS_SCORE, "attempts": out,
    }
