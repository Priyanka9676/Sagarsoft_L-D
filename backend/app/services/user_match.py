"""Maps what was typed in the bulk upload Excel to the names that already exist, so a small mistake ("Enginer",
"finance and accounts", "HR") becomes the listed spelling. Pure functions. A value is mapped only when exactly one
name is clearly meant; otherwise nothing is returned and the caller reports the value."""
from __future__ import annotations

import re
from collections.abc import Iterable
from difflib import SequenceMatcher

CUTOFF = 0.85  # how alike the whole value and a name must be
WORD_CUTOFF = 0.75  # and every word of it: "Junior Engineer" must not become "Senior Engineer"
MARGIN = 0.05  # how much better than the next name the best one must be
PREFIX_MIN = 4  # shortest beginning of a name taken for the name ("Finance" for "Finance & Accounts")


def _words(value: str) -> list[str]:
    return re.findall(r"[^\W_]+", value.lower().replace("&", " and "))


def key(value: str) -> str:
    """A value without case, spaces and punctuation; "&" reads as "and"."""
    return "".join(_words(value))


def _ratio(a: str, b: str) -> float:
    return SequenceMatcher(None, a, b).ratio()


def _short(name: str, typed: str) -> bool:
    """True when `typed` is the initials of `name` ("HR") or an unfinished beginning of it ("Admin")."""
    words = [w for w in _words(name) if w != "and"]
    initials = "".join(w[0] for w in words)
    return (len(words) > 1 and typed == initials) or (len(typed) >= PREFIX_MIN and key(name).startswith(typed))


def closest(
    value: str, names: Iterable[str], *, cutoff: float | None = CUTOFF, short: bool = False,
    aliases: dict[str, str] | None = None,
) -> str | None:
    """The name `value` means, or None. `cutoff` None: only case, spaces and punctuation may differ. `short`: initials
    and beginnings count too. `aliases`: {key of another word for a name: that name}."""
    names = list(names)
    typed = key(value)
    if not typed:
        return None
    exact = next((n for n in names if n.lower() == value.strip().lower()), None)
    if exact is not None:
        return exact
    same = [n for n in names if key(n) == typed]
    if same:
        return same[0] if len(same) == 1 else None
    alias = (aliases or {}).get(typed)
    if alias in names:
        return alias
    if short:
        found = [n for n in names if _short(n, typed)]
        if len(found) == 1:
            return found[0]
    if cutoff is None:
        return None
    words = _words(value)
    scored = []
    for name in names:
        other = _words(name)
        if len(other) != len(words) or any(_ratio(a, b) < WORD_CUTOFF for a, b in zip(words, other)):
            continue
        scored.append((_ratio(typed, key(name)), name))
    scored.sort(key=lambda s: s[0], reverse=True)
    if not scored or scored[0][0] < cutoff or (len(scored) > 1 and scored[0][0] - scored[1][0] < MARGIN):
        return None
    return scored[0][1]
