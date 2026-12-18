"""The branded frame around every notification e-mail.

    [logo]                                   COURSE ENROLLMENT     <- the notification type
    ███ You are enrolled in Workplace Safety ███                   <- the subject, on the brand's primary colour
    Hello Asha, ...                                                <- the type's template (catalog.py / the admin's text)
    [ View Course ]                                                <- when KANVAS_LMS_APP_URL is set: the page the
    https://lms.example.com/my-learning/12?ref=email                  notification is about, also written out
    footer: automated message, support address, (c) year

The brand is the one saved in Admin Panel > Branding (brands). Its logo is used when it is a PNG or
JPEG file (mail programs do not show SVG, and Outlook not WebP); otherwise, and when there is no brand, the bundled
Sagarsoft logo (email-logo.png beside this file). A sent e-mail carries the logo as an inline attachment (`cid:`), since
mail programs block images from a private server; the admin preview shows the same bytes as a `data:` address.

Everything is tables and inline styles: mail programs ignore <style> blocks and most layout CSS.
"""
from __future__ import annotations

import base64
import html
import logging
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy.orm import Session

from ...core.config import get_settings
from ...models import Brand
from ...services import brand_images
from ...repositories import branding as brand_repo

log = logging.getLogger("kanvas.lms.notifications")

LOGO_CID = "brand-logo"
DEFAULT_PRIMARY = "#1b2039"  # the app's default primary colour (frontend src/brand/palette.ts)
DEFAULT_NAME = "Sagarsoft LMS"
_DEFAULT_LOGO = Path(__file__).with_name("email-logo.png")
_MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}
_EXT = {"image/png": ".png", "image/jpeg": ".jpg"}
LOGO_HEIGHT, LOGO_MAX_WIDTH = 52, 220  # the logo is drawn at most this big, keeping its shape
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
_DARK_TEXT = "#1f2330"


@dataclass(frozen=True)
class EmailBrand:
    name: str
    primary: str  # "#rrggbb"
    logo: bytes  # the image itself, embedded in the mail
    logo_mime: str  # "image/png"
    support_email: str | None = None
    app_url: str | None = None  # the button's address; None: no button

    def logo_data_uri(self) -> str:
        return f"data:{self.logo_mime};base64,{base64.b64encode(self.logo).decode('ascii')}"

    @property
    def logo_box(self) -> tuple[int, int]:
        """(width, height) to draw the logo at. Outlook for Windows sizes an image by its width/height attributes only,
        so both are given, from the image's own pixel size."""
        sizes = brand_images._sizes(_EXT.get(self.logo_mime, ""), self.logo)
        w, h = sizes[0] if sizes and sizes[0][0] > 0 and sizes[0][1] > 0 else (LOGO_MAX_WIDTH, LOGO_HEIGHT)
        scale = min(LOGO_HEIGHT / h, LOGO_MAX_WIDTH / w)
        return max(1, round(w * scale)), max(1, round(h * scale))

    @property
    def on_primary(self) -> str:
        """Readable text on the primary colour: white on a dark colour, near-black on a light one."""
        r, g, b = (int(self.primary[i:i + 2], 16) / 255 for i in (1, 3, 5))
        lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
        luminance = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
        return _DARK_TEXT if luminance > 0.4 else "#ffffff"


def _default_logo() -> tuple[bytes, str]:
    return _DEFAULT_LOGO.read_bytes(), "image/png"


def _brand_logo(brand: Brand) -> tuple[bytes, str] | None:
    """The brand's uploaded logo file, when it is one mail programs can show."""
    stored = brand.logo_url
    if not stored or stored.startswith(("http://", "https://")):
        return None
    mime = _MIME.get(Path(stored).suffix.lower())
    if mime is None:
        return None
    folder = (Path(get_settings().branding_dir).resolve() / str(brand.id)).resolve()
    path = (folder / stored).resolve()
    if path.parent != folder or not path.is_file():
        return None
    try:
        return path.read_bytes(), mime
    except OSError:
        log.warning("notification e-mail: cannot read the brand logo of brand %s", brand.id)
        return None


def _app_url() -> str | None:
    url = get_settings().lms_app_url.strip()
    return url if url.startswith(("https://", "http://")) else None


def brand_for(db: Session) -> EmailBrand:
    """The e-mail look: the active brand, else the Sagarsoft defaults."""
    brand = brand_repo.current(db)
    logo = (_brand_logo(brand) if brand is not None else None) or _default_logo()
    primary = brand.primary_color if brand is not None and _COLOR.match(brand.primary_color or "") else DEFAULT_PRIMARY
    name = (brand.display_name if brand is not None else None) or DEFAULT_NAME
    support = (brand.support_email or None) if brand is not None else None
    return EmailBrand(
        name=name.strip() or DEFAULT_NAME, primary=primary, logo=logo[0], logo_mime=logo[1], support_email=support,
        app_url=_app_url(),
    )


def _table(style: str, rows: str, width: str = "100%") -> str:
    return (
        f'<table role="presentation" width="{width}" cellpadding="0" cellspacing="0" border="0" style="{style}">'
        f"{rows}</table>"
    )


def page_of(brand: EmailBrand, path: str = "") -> tuple[str, str] | None:
    """(address, button label) of the web app page a mail leads to; None when the app's address is not set. `path` is the
    page the notification is about, "" for the home page."""
    if not brand.app_url:
        return None
    # the calendar page is switched off in the web app (frontend src/features/flags.ts): its events lead to My Learning
    if path.startswith("/calendar"):
        path = "/my-learning"
    label = (
        "View Course" if path.startswith("/my-learning/")
        else "View My Learning" if path == "/my-learning"
        else f"Open {brand.name}"
    )
    # the mark tells the sign-in page to go on to this page (without it, signing in lands on the dashboard)
    return brand.app_url.rstrip("/") + (f"{path}?ref=email" if path else ""), label


def _button(brand: EmailBrand, path: str = "") -> str:
    page = page_of(brand, path)
    if page is None:
        return ""
    url, label = html.escape(page[0], quote=True), html.escape(page[1])
    return (
        '<tr><td style="padding:4px 36px 32px">'
        + _table(
            "border-collapse:separate",
            # the padding is on the cell: Outlook for Windows ignores it on a link, and would hug the text
            f'<tr><td align="center" bgcolor="{brand.primary}" '
            f'style="padding:12px 28px;border-radius:6px;background:{brand.primary}">'
            f'<a href="{url}" target="_blank" style="display:inline-block;{_FONT}font-size:15px;line-height:20px;'
            f'font-weight:600;color:{brand.on_primary};text-decoration:none;border-radius:6px">{label}</a></td></tr>',
            width="auto",
        )
        + f'<p style="margin:14px 0 0;{_FONT}font-size:12px;line-height:1.6;color:#8a8f9e">Or copy this link:<br>'
        f'<a href="{url}" target="_blank" style="color:#5b6070;word-break:break-all">{url}</a></p>'
        + "</td></tr>"
    )


def wrap(
    content_html: str, brand: EmailBrand, *, inline_logo: bool, title: str = "", label: str = "", path: str = "",
) -> str:
    """The whole e-mail document around the message.

    `title`: the heading on the colour band (the subject); `label`: the small type name beside the logo;
    `path`: the web app page the button opens.
    `inline_logo`: True for a sent mail (the logo is the attachment LOGO_CID), False for a preview in the browser (the
    logo is a data: address)."""
    logo_src = f"cid:{LOGO_CID}" if inline_logo else brand.logo_data_uri()
    name, title_h, label_h = html.escape(brand.name), html.escape(title), html.escape(label.upper())
    support = (
        f'Need help? Contact <a href="mailto:{html.escape(brand.support_email, quote=True)}" '
        f'style="color:#5b6070;text-decoration:underline">{html.escape(brand.support_email)}</a><br>'
        if brand.support_email else ""
    )
    # the inbox's preview line: the title, then blank padding so the message's first words do not follow it
    preheader = (
        '<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">'
        f"{title_h}{'&#847;&zwnj;&nbsp;' * 40}</div>"
    ) if title else ""
    logo_w, logo_h = brand.logo_box
    header = (
        '<tr><td style="padding:22px 36px 18px">'
        + _table(
            "",
            f'<tr><td align="left" valign="middle"><img src="{logo_src}" alt="{name}" width="{logo_w}" height="{logo_h}" '
            f'style="display:block;width:{logo_w}px;height:{logo_h}px;border:0;outline:none;text-decoration:none"></td>'
            f'<td align="right" valign="middle" style="{_FONT}font-size:11px;font-weight:700;letter-spacing:1.2px;'
            f'color:#8a8f9e">{label_h}</td></tr>',
        )
        + "</td></tr>"
    )
    band = (
        f'<tr><td bgcolor="{brand.primary}" style="background:{brand.primary};padding:26px 36px">'
        f'<h1 style="margin:0;{_FONT}font-size:22px;line-height:1.35;font-weight:700;color:{brand.on_primary}">'
        f"{title_h}</h1></td></tr>"
    ) if title else f'<tr><td style="height:4px;line-height:4px;font-size:0;background:{brand.primary}">&nbsp;</td></tr>'
    message = (
        f'<tr><td style="padding:30px 36px 14px;{_FONT}font-size:15px;line-height:1.65;color:{_DARK_TEXT}">'
        f"{content_html}</td></tr>"
    )
    footer = (
        f'<tr><td align="center" style="padding:22px 36px 8px;{_FONT}font-size:12px;line-height:1.6;color:#8a8f9e">'
        f"{support}This is an automated message from {name}. Please do not reply to this e-mail.<br>"
        f"&copy; {date.today().year} {name}</td></tr>"
    )
    card = _table(
        "width:100%;max-width:600px;background:#ffffff;border:1px solid #e3e5ec;border-radius:10px;"
        "border-collapse:separate;overflow:hidden",
        header + band + message + _button(brand, path),
        width="600",
    )
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>'
        f'<body style="margin:0;padding:0;background:#eef0f5;{_FONT}">{preheader}'
        + _table(
            "background:#eef0f5",
            '<tr><td align="center" style="padding:32px 12px">'
            + card
            + _table("width:100%;max-width:600px", footer, width="600")
            + "</td></tr>",
        )
        + "</body></html>"
    )
