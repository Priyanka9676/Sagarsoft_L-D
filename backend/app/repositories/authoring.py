"""Queries/writes for course authoring (courses, modules, quiz). The service commits."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Course, CourseModule, QuizQuestion, ScormPackage
from ..core.constants import LOCK_COURSES


def add_course(db: Session, course: Course) -> Course:
    """Insert a new course (the caller flushes to get its id)."""
    db.add(course)
    return course


def lock_course_authoring(db: Session) -> None:
    """Serialises course creates / renames for the rest of the transaction, so the duplicate-name check and the write of
    two concurrent requests cannot interleave. Only PostgreSQL has advisory locks."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(select(func.pg_advisory_xact_lock(LOCK_COURSES)))


def name_taken(db: Session, name: str, exclude_course_id: int | None = None) -> bool:
    """Whether a course already has that name (case-insensitive)."""
    stmt = select(Course.id).where(func.lower(Course.name) == name.lower())
    if exclude_course_id is not None:
        stmt = stmt.where(Course.id != exclude_course_id)
    return db.scalar(stmt.limit(1)) is not None


def code_taken(db: Session, code: str) -> bool:
    """Whether a course already has that code (codes are stored upper-case)."""
    return db.scalar(select(Course.id).where(Course.code == code).limit(1)) is not None


def get_owned_course(db: Session, course_id: int) -> Course | None:
    """The course, or None."""
    return db.get(Course, course_id)


def get_scorm_package(db: Session, package_id: str) -> ScormPackage | None:
    return db.get(ScormPackage, package_id)


def scorm_package_in_use(db: Session, package_id: str, exclude_module_id: int | None = None) -> str | None:
    """'module' / 'course' when the package is already attached to one, else None. `exclude_module_id` skips the
    module being edited, so re-sending its own package is not a conflict."""
    in_module = select(CourseModule.id).where(CourseModule.scorm_package_id == package_id)
    if exclude_module_id is not None:
        in_module = in_module.where(CourseModule.id != exclude_module_id)
    if db.scalar(in_module) is not None:
        return "module"
    if db.scalar(select(Course.id).where(Course.scorm_package_id == package_id)) is not None:
        return "course"
    return None


def delete_scorm_package(db: Session, package_id: str) -> None:
    """Drop the package row (the caller removes its files once the transaction has committed)."""
    pkg = db.get(ScormPackage, package_id)
    if pkg is not None:
        db.delete(pkg)


def add_module(db: Session, module: CourseModule) -> CourseModule:
    db.add(module)
    return module


def module_count(db: Session, course_id: int) -> int:
    return db.scalar(select(func.count()).select_from(CourseModule).where(CourseModule.course_id == course_id)) or 0


def get_module(db: Session, module_id: int) -> CourseModule | None:
    return db.get(CourseModule, module_id)


def add_question(db: Session, question: QuizQuestion) -> QuizQuestion:
    db.add(question)
    return question


def get_question(db: Session, question_id: int) -> QuizQuestion | None:
    return db.get(QuizQuestion, question_id)


def delete_question(db: Session, question: QuizQuestion) -> None:
    db.delete(question)
