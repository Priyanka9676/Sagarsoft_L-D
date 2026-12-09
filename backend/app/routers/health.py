from fastapi import APIRouter

router = APIRouter(tags=["LMS Health"])


@router.get("/health", summary="Liveness probe (no auth, no DB detail)")
def health():
    return {"status": "ok"}
