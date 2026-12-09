"""The Approvals list: batches that went through approval (pending, approved, rejected) with who requested and decided."""
from __future__ import annotations

from ..core.enums import BatchStatus
from ..repositories import batch_approvals as repo
from ..schemas.common import PageParams, paged
from ..schemas.learning import BatchApprovalOut
from ..core.security import AuthContext


def list_approvals(ctx: AuthContext, *, course_id: int | None, batch_status: BatchStatus | None, p: PageParams) -> dict:
    rows, total = repo.list_rows(
        ctx.db, ctx.tenant_id, course_id=course_id, status=batch_status, limit=p.page_size, offset=p.offset
    )
    items = [
        BatchApprovalOut(
            batch_id=r.batch_id, course_id=r.course_id, course_name=r.course_name, name=r.name, start_date=r.start_date,
            end_date=r.end_date, due_date=r.due_date, status=r.status, rejection_reason=r.rejection_reason,
            member_count=r.member_count, completed_count=r.completed_count, requested_at=r.requested_at,
            requested_by=r.requested_by, approved_at=r.approved_at, approved_by=r.approved_by,
        ).model_dump(by_alias=True, mode="json")
        for r in rows
    ]
    return paged(items, total, p)
