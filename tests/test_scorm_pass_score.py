"""My Learning pass mark: the course's own pass score decides when it has one (the SCORM quiz is then not considered);
with none (null or 0) the quiz inside the SCORM - its pass mark and verdict - decides, and holds completion back
while it is failing. Elsewhere (`course_mark_first` off) the SCORM quiz still wins."""
from __future__ import annotations

import json

from app import models as lm
from app.services import learning_progress as lp
from app.services.scorm_progress import learner_report

from .conftest import PACKAGE_ID

MODULES = [{"id": "", "title": "Intro"}]


def _suspend(score: float, passing: float, passed: bool) -> str:
    """Rise's suspend_data for one quiz lesson (every character is its own LZW code)."""
    state = {"progress": {"lessons": {"q": {"s": score, "ps": passing, "pq": passed}}}}
    codes = [ord(c) for c in json.dumps(state, separators=(",", ":"))]
    return json.dumps({"v": 3, "d": codes}, separators=(",", ":"))


def _suspend_state(lesson: dict) -> str:
    codes = [ord(c) for c in json.dumps({"progress": {"lessons": {"q": lesson}}}, separators=(",", ":"))]
    return json.dumps({"v": 3, "d": codes}, separators=(",", ":"))


class TestQuizWithoutPassedFlag:
    """Rise leaves `pq` out of a quiz that has not been passed: {"s": 13, "ps": 80, "qd": true, "a": 7}."""

    def test_failed_quiz_without_pq_is_captured_and_failing(self):
        from app.services.rise_quiz import quiz_result
        q = quiz_result(_suspend_state({"a": 7, "ps": 80, "p": 40, "s": 13, "qd": True}))
        assert (q.score, q.passing, q.passed) == (13, 80, False)

    def test_score_at_the_pass_mark_without_pq_passes(self):
        from app.services.rise_quiz import quiz_result
        assert quiz_result(_suspend_state({"ps": 80, "s": 80})).passed is True

    def test_an_explicit_pq_still_wins(self):
        from app.services.rise_quiz import quiz_result
        assert quiz_result(_suspend_state({"ps": 80, "s": 90, "pq": False})).passed is False

    def test_a_lesson_with_a_score_but_no_mark_or_verdict_is_not_a_quiz(self):
        from app.services.rise_quiz import quiz_result
        assert quiz_result(_suspend_state({"s": 50})) is None

    def test_drives_the_verdict_in_my_learning(self):
        rep = _report(_rows(_suspend_state({"a": 7, "ps": 80, "s": 13, "qd": True})), None)
        assert rep["passed"] is False and rep["passScore"] == 80 and rep["score"] == 13


def _rows(suspend: str = "", score: float | None = None) -> list[lm.LmsScormProgress]:
    return [lm.LmsScormProgress(package_id="p", sco_id="", lesson_status="completed", suspend_data=suspend, score=score)]


def _report(rows, pass_score, first=True):
    return learner_report(rows, MODULES, True, pass_score, course_mark_first=first)


class TestMyLearningPassMark:
    def test_course_pass_score_wins_and_the_scorm_quiz_is_not_considered(self):
        rep = _report(_rows(_suspend(75, 80, False)), 70)  # the quiz failed itself (needs 80) but 75 >= the course's 70
        assert rep["passed"] is True and rep["passScore"] == 70 and rep["status"] == "completed"

    def test_course_pass_score_can_fail_a_quiz_that_passed_itself(self):
        rep = _report(_rows(_suspend(60, 50, True)), 70)
        assert rep["passed"] is False and rep["passScore"] == 70 and rep["status"] == "failed"

    def test_without_a_course_pass_score_the_scorm_quiz_decides(self):
        for unset in (None, 0):
            rep = _report(_rows(_suspend(60, 80, False)), unset)
            assert rep["passed"] is False and rep["passScore"] == 80
            rep = _report(_rows(_suspend(90, 80, True)), unset)
            assert rep["passed"] is True and rep["passScore"] == 80

    def test_a_zero_course_pass_score_without_a_quiz_still_passes_a_scored_module(self):
        assert _report(_rows(score=50), 0)["passed"] is True

    def test_no_course_pass_score_and_no_quiz_has_no_verdict(self):
        assert _report(_rows(score=50), None)["passed"] is None

    def test_outside_my_learning_the_scorm_quiz_still_wins(self):
        rep = _report(_rows(_suspend(75, 80, False)), 70, first=False)
        assert rep["passed"] is False and rep["passScore"] == 80


class TestPackageFinished:
    def test_failing_scorm_holds_completion_back_only_when_enforced(self):
        failing = _report(_rows(_suspend(60, 80, False)), None)
        assert lp.package_finished(failing, enforce=True) is False
        assert lp.package_finished(failing) is True  # not enforced: finished is finished

    def test_passing_or_unknown_never_holds_it_back(self):
        assert lp.package_finished(_report(_rows(_suspend(90, 80, True)), None), enforce=True) is True
        assert lp.package_finished(_report(_rows(score=50), None), enforce=True) is True  # no quiz, no verdict


class TestAssessmentRequired:
    """The My Learning items tell the frontend whether the course has a pass score (> 0)."""

    def test_follows_the_course_pass_score(self, db, world, learner):
        from app import models as m
        from app.services import learning

        def flag(pass_score):
            db.get(m.Course, world.live).pass_score = pass_score
            db.commit()
            items = learning.my_learning(learner(world.learner_a), None).items
            return next(i for i in items if i.course_id == world.live).assessment_required

        assert flag(70) is True
        assert flag(None) is False and flag(0) is False


class TestCompleteGate:
    def _seed(self, db, world, suspend):
        db.add(lm.LmsScormProgress(
            tenant_id=world.acme, enrollment_id=world.enr_a, package_id=PACKAGE_ID, sco_id="", lesson_status="completed",
            suspend_data=suspend,
        ))
        db.commit()

    def _check(self, db, world, pass_score):
        from app import models as m
        course = db.get(m.Course, world.live)
        course.pass_score = pass_score
        enrollment = db.get(lm.Enrollment, world.enr_a)
        return lp.package_completed(db, enrollment, course, PACKAGE_ID)

    def test_failing_scorm_blocks_completion_without_a_course_pass_score_until_a_passing_retake(self, db, world):
        self._seed(db, world, _suspend(60, 80, False))
        for unset in (None, 0):
            assert self._check(db, world, unset) is False
        row = db.query(lm.LmsScormProgress).one()
        row.suspend_data = _suspend(90, 80, True)  # a retake that passes
        db.commit()
        assert self._check(db, world, None) is True

    def test_a_course_pass_score_does_not_hold_completion_back(self, db, world):
        self._seed(db, world, _suspend(60, 80, False))
        assert self._check(db, world, 70) is True
