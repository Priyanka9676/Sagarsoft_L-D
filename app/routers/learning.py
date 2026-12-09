"""Self service (own data only): My Learning, progress, quiz, certificate details, feedback."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from ..schemas.learning import (
    CertificateDetailOut, FeedbackCreatedOut, FeedbackIn, ModuleContentOut, ModuleProgressIn, ModuleProgressOut,
    MyLearningOut, ProgressOut, QuizOut, QuizResultOut, QuizSubmitIn,
)
from ..core.security import AuthContext, current_user, require_privilege
from ..services import learning as service

router = APIRouter(tags=["LMS Self service"])


@router.get("/my/learning", response_model=MyLearningOut)
def my_learning(tab: str | None = Query(None), ctx: AuthContext = Depends(require_privilege("learning.view"))):
    return service.my_learning(ctx, tab)


@router.get("/my/learning/export")
def my_learning_export(ctx: AuthContext = Depends(require_privilege("learning.view"))):
    return service.my_learning_export(ctx)


@router.get("/enrollments/{enrollment_id}/progress", response_model=ProgressOut)
def get_progress(enrollment_id: int, ctx: AuthContext = Depends(require_privilege("learning.view"))):
    return service.get_progress(ctx, enrollment_id)


@router.put("/enrollments/{enrollment_id}/modules/{module_id}/progress", response_model=ModuleProgressOut)
def put_module_progress(
    enrollment_id: int, module_id: int, body: ModuleProgressIn, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("progress.write_own")),
):
    return service.put_module_progress(ctx, enrollment_id, module_id, body, background)


@router.get("/enrollments/{enrollment_id}/modules/{module_id}", response_model=ModuleContentOut)
def get_module_content(enrollment_id: int, module_id: int, ctx: AuthContext = Depends(require_privilege("learning.launch"))):
    return service.get_module_content(ctx, enrollment_id, module_id)


@router.get("/enrollments/{enrollment_id}/quiz", response_model=QuizOut)
def get_quiz(enrollment_id: int, ctx: AuthContext = Depends(require_privilege("learning.launch"))):
    return service.get_quiz(ctx, enrollment_id)


@router.post("/enrollments/{enrollment_id}/quiz/submit", response_model=QuizResultOut)
def submit_quiz(
    enrollment_id: int, body: QuizSubmitIn, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("learning.launch")),
):
    return service.submit_quiz(ctx, request, background, enrollment_id, body)


@router.get("/certificates/{certificate_id}", response_model=CertificateDetailOut)
def certificate_detail(certificate_id: int, ctx: AuthContext = Depends(current_user)):
    return service.certificate_detail(ctx, certificate_id)


@router.post("/enrollments/{enrollment_id}/feedback", status_code=status.HTTP_201_CREATED, response_model=FeedbackCreatedOut)
def submit_feedback(
    enrollment_id: int, body: FeedbackIn, request: Request, ctx: AuthContext = Depends(require_privilege("feedback.submit"))
):
    return service.submit_feedback(ctx, request, enrollment_id, body)
