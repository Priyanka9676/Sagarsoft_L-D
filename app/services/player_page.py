"""HTML of the SCORM player page and the module menu. Pure presentation: plain data in, a string out (no database, no
grant), so the markup can change - or be tested - without touching the authorisation and progress rules."""
from __future__ import annotations

import json
from html import escape
from urllib.parse import quote


def split_launch_href(href: str) -> tuple[str, str]:
    """'a/b.html?x=1' -> ('a/b.html', '?x=1'); 'a/b.html#p' -> ('a/b.html', '#p'); 'a/b.html' -> ('a/b.html', '')."""
    path, sep, rest = href.partition("?")
    if not sep:
        path, sep, rest = href.partition("#")
        return path, ("#" + rest) if sep else ""
    return path, "?" + rest


def keep_alive_script(course_id: int) -> str:
    """Pings POST /lms/content/{id}/session every 5 minutes while the page is open: the answer renews the access-token
    cookie the player's saves are authorised with (it lives as long as an access token, 15 minutes at most)."""
    return (
        "<script>setInterval(function(){fetch('/lms/content/%d/session',{method:'POST',credentials:'same-origin'})"
        ".catch(function(){})},300000)</script>" % course_id
    )


def render_player(template: str, *, config: dict, title: str, course_id: int, multi: bool) -> str:
    """`template` is the Kanvas player page; `config` is the JSON the page reads (its `<` is escaped so the data
    can never close the surrounding <script>)."""
    cfg = json.dumps(config).replace("<", "\\u003c")
    if multi:
        menubar = (
            '<div style="position:fixed;top:0;left:0;right:0;height:34px;background:#1A1A2E;color:#fff;display:flex;'
            'align-items:center;padding:0 14px;font:600 12px system-ui,Arial,sans-serif;z-index:9999">'
            f'<a href="/lms/content/{course_id}/player" style="color:#fff;text-decoration:none">&lsaquo; All modules</a></div>'
        )
        iframe_style = 'style="height:calc(100% - 34px);margin-top:34px"'
    else:
        menubar, iframe_style = "", 'style="height:100%"'
    return (
        template.replace("__CFG__", cfg)
        .replace("__TITLE__", escape(title))
        .replace("__MENUBAR__", menubar + keep_alive_script(course_id))
        .replace("__IFRAME_STYLE__", iframe_style)
    )


def render_menu(course_id: int, course_name: str, items: list[tuple[str, str, str]]) -> str:
    """The module list of a multi-module course. `items` = (module id, title, status text) in display order."""
    rows = []
    for i, (module_id, module_title, status_text) in enumerate(items, start=1):
        rows.append(
            f'<a class="mod" href="/lms/content/{course_id}/player?m={quote(module_id)}">'
            f'<span class="num">{i:02d}</span><span class="title">{escape(module_title)}</span>'
            f'<span class="status">{escape(status_text)}</span></a>'
        )
    title = escape(course_name)
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + title + "</title><style>"
        "html,body{margin:0;background:#f6f5f8;font:14px system-ui,Arial,sans-serif;color:#1A1A2E}.wrap{max-width:640px;margin:0 auto;padding:28px 20px}"
        "h1{font-size:18px;margin:0 0 16px}.mod{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid #E5E7EB;border-radius:10px;"
        "padding:14px 16px;margin-bottom:10px;text-decoration:none;color:inherit}.num{font-weight:700;font-size:12px;color:#7c3aed;width:24px}"
        ".title{flex:1;font-weight:600}.status{font-size:11px;font-weight:700;text-transform:uppercase;color:#6B7280}</style></head>"
        f'<body><div class="wrap"><h1>{title}</h1>{"".join(rows)}</div>{keep_alive_script(course_id)}</body></html>'
    )
