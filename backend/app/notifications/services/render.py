"""Sandboxed template rendering.

Templates may contain ONLY simple `{{ variable }}` placeholders from the type's whitelist (catalog.py). There is no Jinja,
no expression evaluation and no attribute access: rendering is a plain regex substitution. In an e-mail body every value
is HTML-escaped (and its line breaks become <br>); subjects and in-app texts are plain text, shown escaped by the web app.
"""
from __future__ import annotations

import html
import re
from collections.abc import Mapping

from . import catalog

_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")
_FORBIDDEN_MARKUP = re.compile(r"<\s*(script|iframe|object|embed|form|meta|link|base)\b|\bon\w+\s*=|javascript\s*:", re.I)
_TAG = re.compile(r"<[^>]+>")
_BLOCK_END = re.compile(r"</\s*(p|div|h[1-6]|li|tr)\s*>|<\s*br\s*/?\s*>", re.I)
_TAG_SPLIT = re.compile(r"(<[^>]*>)")
# an address in escaped text: it ends at a space or at an escaped quote or angle bracket
_URL = re.compile(r"""https?://(?:(?!&(?:quot|#x27|lt|gt|nbsp);)[^\s<>"'])+""")
_OLD_NAMES = {"tenant_name": "company_name"}  # saved templates may still use a former variable name
_LABEL_END = re.compile(r"</\s*th\s*>", re.I)  # a details row's label: "Course: ..."
_CELL_END = re.compile(r"</\s*td\s*>", re.I)


class TemplateError(ValueError):
    """The template text is not acceptable (the message is safe to show to the admin)."""


def validate(
    template_key: str, *, subject: str, body_html: str, inapp_title: str | None = None, inapp_body: str | None = None,
) -> None:
    spec = catalog.spec(template_key)
    if spec is None:
        raise TemplateError(f"Unknown notification type: {template_key}")
    allowed = set(spec.placeholders)
    fields = (("subject", subject), ("body", body_html), ("in-app title", inapp_title), ("in-app message", inapp_body))
    for label, text in fields:
        if text is None:
            continue
        for name in _PLACEHOLDER.findall(text):
            if _OLD_NAMES.get(name, name) not in allowed:
                raise TemplateError(f"Unknown variable '{name}' in the {label}. Allowed: {', '.join(sorted(allowed))}")
        leftover = _PLACEHOLDER.sub("", text)
        if any(tok in leftover for tok in ("{{", "}}", "{%", "%}", "{#", "#}")):
            raise TemplateError(f"Only simple {{{{ variable }}}} placeholders are allowed in the {label}")
    for label, text in (("subject", subject), ("in-app title", inapp_title)):
        if text is not None and ("<" in text or ">" in text or "\n" in text):
            raise TemplateError(f"The {label} must be plain text on one line")
    if _FORBIDDEN_MARKUP.search(body_html):
        raise TemplateError("The body contains disallowed HTML (scripts, frames, forms, event handlers or javascript: links)")


def render(text: str, values: Mapping[str, object], *, escape: bool) -> str:
    """`escape=True` for HTML (an e-mail body), False for plain text (subject, in-app texts)."""

    def sub(m: re.Match) -> str:
        v = str(values.get(_OLD_NAMES.get(m.group(1), m.group(1)), "") or "")
        return html.escape(v).replace("\r\n", "\n").replace("\n", "<br>") if escape else v.replace("\r", "")

    return _PLACEHOLDER.sub(sub, text)


def linkify(body_html: str) -> str:
    """Makes the web addresses written in the text of an e-mail body clickable (a meeting link, one in an announcement).
    Addresses inside a tag, and the text of an existing link, are left alone."""

    def anchor(m: re.Match) -> str:
        url = m.group(0).rstrip(".,:!?)]")
        rest = m.group(0)[len(url):]
        return f'<a href="{url}" target="_blank" style="color:#1d4ed8;word-break:break-all">{url}</a>{rest}'

    parts = _TAG_SPLIT.split(body_html)
    in_link = False
    for i, part in enumerate(parts):
        if i % 2:  # a tag
            if re.match(r"<a[\s>]", part, re.I):
                in_link = True
            elif re.match(r"</a\s*>", part, re.I):
                in_link = False
        elif not in_link:
            parts[i] = _URL.sub(anchor, part)
    return "".join(parts)


def single_line(text: str, limit: int) -> str:
    """A subject or title: one line, at most `limit` characters."""
    return " ".join(text.split())[:limit]


def plain_text(body_html: str) -> str:
    """The text part of an e-mail, from its HTML part."""
    text = _CELL_END.sub(" ", _LABEL_END.sub(": ", _BLOCK_END.sub("\n", body_html)))
    text = _TAG.sub("", text)
    lines = [" ".join(line.split()) for line in html.unescape(text).splitlines()]
    return "\n".join(line for line in lines if line).strip()
