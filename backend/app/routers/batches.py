"""Batches (one lms.batches row per learner, shared course_id + backend-generated batch_id) and their approval."""
from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from ..core.enums import BatchStatus
from ..schemas.common import PageParams
from ..schemas.learning import (
    BatchCreatedOut, BatchCreateIn, BatchDetailOut, BatchesCreatedOut, BatchesCreateIn, BatchSummaryOut, RejectIn,
)
from ..core.security import AuthContext, require_privilege
from ..services import batches as service

router = APIRouter(prefix="/batches", tags=["LMS Batches"])


@router.post("", status_code=status.HTTP_201_CREATED, response_model=BatchCreatedOut)
def create_batch(
    body: BatchCreateIn, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege("batch.manage"))
):
    return service.create_batch(ctx, request, background, body)


@router.post("/multiple", status_code=status.HTTP_201_CREATED, response_model=BatchesCreatedOut)
def create_batches(
    body: BatchesCreateIn, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("batch.manage")),
):
    return service.create_batches(ctx, request, background, body)


@router.get("")
def list_batches(
    course_id: int | None = Query(None, alias="courseId"),
    batch_status: BatchStatus | None = Query(None, alias="status"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("batch.manage")),
):
    return service.list_batches(ctx, course_id=course_id, batch_status=batch_status, p=p)


@router.get("/summary", response_model=BatchSummaryOut)
def batches_summary(ctx: AuthContext = Depends(require_privilege("batch.manage"))):
    return service.get_summary(ctx)


@router.get("/{batch_id}", response_model=BatchDetailOut)
def get_batch(batch_id: str, ctx: AuthContext = Depends(require_privilege("batch.manage"))):
    return service.get_batch(ctx, batch_id)


@router.post("/{batch_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
def approve_batch(
    batch_id: str, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege("batch.approve"))
):
    return service.approve_batch(ctx, request, background, batch_id)


@router.post("/{batch_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
def reject_batch(batch_id: str, body: RejectIn, request: Request, ctx: AuthContext = Depends(require_privilege("batch.approve"))):
    return service.reject_batch(ctx, request, batch_id, body)
