"""The application's own administration (settings.manage): /lms/brand, the login page's branding."""
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile, status

from ..schemas.branding import BrandAdminOut, BrandImageOut, BrandIn
from ..core.security import AuthContext, require_privilege
from ..services import branding as brand

router = APIRouter()
manage = require_privilege("settings.manage")


@router.get("/brand", response_model=BrandAdminOut | None, tags=["LMS Branding"])
def get_brand(ctx: AuthContext = Depends(manage)):
    return brand.get(ctx)


@router.put("/brand", response_model=BrandAdminOut, tags=["LMS Branding"])
def put_brand(body: BrandIn, request: Request, ctx: AuthContext = Depends(manage)):
    """Saves the login page's branding (made on the first save)."""
    return brand.save(ctx, request, body)


@router.post("/brand/images", response_model=BrandImageOut, status_code=status.HTTP_201_CREATED, tags=["LMS Branding"])
def upload_brand_image(
    kind: Literal["logo", "favicon", "hero"] = Query(), file: UploadFile = File(...), _: AuthContext = Depends(manage),
):
    """Stores a picture now; send the returned `url` as logoUrl, faviconUrl or loginHeroImageUrl when saving the brand."""
    return brand.upload_image(kind, file)
