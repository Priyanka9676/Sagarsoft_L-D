"""The one place a `batchId` filter from a query string or request body is validated (422 when malformed).
A batch id in a URL path is different: a malformed one is simply a batch that does not exist (404), see
services/batches.py."""
import uuid

from fastapi import HTTPException

from ..core.utils import parse_batch_id


def batch_filter_id(raw: str | None) -> uuid.UUID | None:
    """None for a missing or blank value, the UUID otherwise, HTTP 422 for anything else."""
    if not raw:
        return None
    bid = parse_batch_id(raw)
    if bid is None:
        raise HTTPException(422, "batchId must be a UUID")
    return bid
