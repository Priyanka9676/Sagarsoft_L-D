"""GET /lms/auth/sso/config | login | callback (Microsoft sign-in), POST /lms/auth/login | refresh | logout, GET /lms/auth/me, PUT /lms/auth/me/time-zone, POST /lms/auth/change-password."""
from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..schemas.auth import ChangePasswordIn, LoginIn, LoginOut, MeOut, TokenOut
from ..schemas.calendar import TimeZoneIn
from ..core.security import AuthContext, current_user
from ..services import auth as service, azure, sso

router = APIRouter(prefix="/auth", tags=["LMS Auth"])


@router.post("/login", response_model=LoginOut, response_model_by_alias=True)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    return service.login(db, request, response, body)


@router.get("/sso/config")
def sso_config():
    """Whether the sign-in page offers "Sign in with Microsoft"."""
    return {"enabled": azure.is_configured()}


@router.get("/sso/login")
def sso_login(return_to: str | None = Query(None, alias="returnTo", max_length=300)):
    return sso.start(return_to)


@router.get("/sso/callback")
def sso_callback(
    request: Request, code: str | None = None, state: str | None = None, error: str | None = None,
    db: Session = Depends(get_db),
):
    return sso.callback(db, request, code, state, error)


@router.post("/refresh", response_model=TokenOut)
def refresh(
    request: Request,
    response: Response,
    x_lms_client: str | None = Header(None, alias="X-LMS-Client"),
    db: Session = Depends(get_db),
):
    return service.refresh(db, request, response, x_lms_client)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, db: Session = Depends(get_db)):
    return service.logout(db, request)


@router.get("/me", response_model=MeOut)
def me(ctx: AuthContext = Depends(current_user)):
    return service.me_payload(ctx)


@router.put("/me/time-zone", response_model=MeOut)
def set_time_zone(body: TimeZoneIn, request: Request, ctx: AuthContext = Depends(current_user)):
    """The time zone the user sees times in; null or "" = the organisation's."""
    return service.set_time_zone(ctx, request, body)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(body: ChangePasswordIn, request: Request, ctx: AuthContext = Depends(current_user)):
    return service.change_password(ctx, request, body)
