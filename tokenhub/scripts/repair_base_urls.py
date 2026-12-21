#!/usr/bin/env python
"""Repair ``token_keys.base_url`` values corrupted by URL/prose glue.

Two generations of corruption are handled:

1. **pre-2026-10-09 URL regex** (non-ASCII): forum posts glue the key list onto
   the domain with full-width punctuation and no space::

       https://xlai.pro，sk-576a…，sk-19bf…。一个key5并发

   The regex was fixed (``URL_RE`` now stops at any non-ASCII code point).
   This script still truncates such rows at the first non-ASCII character, as
   the fixed regex would have done.

2. **ASCII label / key glued onto the URL** (found 2026-12-21 on the live keys
   page; the same text still occurs in older rows)::

       API URL：https://api.kunyou.asia/v1API KEY：sk-…
       地址：https://sub.ip233.comkey：sk-…
       key: sk-…: https://api.stepfun.com/step_plan/v1key: sk-…
       https://api.daidaishou.xyzkey:sk-…

   ``extract.credentials._clean_url`` now strips these known glue shapes;
   this script applies the same cleaner (single source of truth) to rows that
   were stored before the fix.

A URL whose cleaned form is still ambiguous (several URLs were concatenated
without separators, e.g. tid 27174) is reported but **not** silently rewritten.

Identity note
-------------
``token_keys`` is unique on ``(key_hash, base_url)``, so a repaired row is a new
identity for the push layer: the next round pushes the corrected row and the
site-side prune removes the stale corrupt one (it is no longer in the crawler's
``keep`` list). This script aborts instead of guessing if a repair would collide
with an existing ``(key_hash, base_url)``. The site rows are also repaired in
place by the operator (2026-12-21) so the address is correct immediately.

Usage
-----
    python scripts/repair_base_urls.py                  # dry run (default)
    python scripts/repair_base_urls.py --apply          # write
    python scripts/repair_base_urls.py --apply --db path/to/tokenhub.db
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parent.parent / "crawler" / "data" / "tokenhub.db"

#: Same set ``extract/credentials.py`` strips (``_URL_TRAILING``).
TRAILING = ")]},.;:!>\"'`"

# Make the crawler modules importable for the shared cleaner.  The crawler uses
# top-level imports (``interfaces``), so its own directory is the import root.
_CRAWLER_ROOT = str(Path(__file__).resolve().parent.parent / "crawler")
if _CRAWLER_ROOT not in sys.path:
    sys.path.insert(0, _CRAWLER_ROOT)

from extract.credentials import find_urls  # noqa: E402
from extract.provider import provider_for_base_url  # noqa: E402


def clean_base_url(raw: str) -> str:
    """Legacy step: truncate at the first non-ASCII char, then strip punctuation."""
    text = raw or ""
    cut = len(text)
    for index, character in enumerate(text):
        if ord(character) > 126:
            cut = index
            break
    return text[:cut].rstrip(TRAILING)


def repair_base_url(raw: str) -> tuple[str, bool]:
    """Return ``(candidate, ambiguous)`` for one stored base_url.

    * non-ASCII prose fragments are cut first (legacy repair);
    * the resulting text is scanned with the shared URL parser so new
      glue-shapes (``/v1API`` / ``…comkey`` / ``…key:sk-…``) are cleaned;
    * a value that yields ONE distinct URL is a safe replacement;
    * zero or several URLs (no boundary info left) are not rewritten.
    """
    cleaned = clean_base_url(raw)
    urls = find_urls(cleaned)
    if len(urls) == 1:
        return urls[0], False
    if not urls:
        return "", False
    return cleaned, True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--db", default=str(DEFAULT_DB), help="tokenhub SQLite path")
    parser.add_argument("--apply", action="store_true",
                        help="write the repairs (default: dry run, prints a plan only)")
    args = parser.parse_args(argv)

    db_path = Path(args.db)
    if not db_path.exists():
        print(f"db not found: {db_path}", file=sys.stderr)
        return 2

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT id, key_hash, base_url, provider, verdict, source_tid
            FROM token_keys
            WHERE base_url != ''
            ORDER BY id
            """
        ).fetchall()

        plan: list[tuple[sqlite3.Row, str]] = []
        conflicts: list[str] = []
        ambiguous: list[sqlite3.Row] = []
        for row in rows:
            old = row["base_url"]
            fixed, is_ambiguous = repair_base_url(old)
            if is_ambiguous:
                ambiguous.append(row)
                continue
            if not fixed or fixed == old:
                continue
            if not fixed.startswith("http"):
                print(f"  SKIP {row['id'][:8]}: nothing usable before the first "
                      f"non-ASCII char: {old[:60]!r}")
                continue
            clash = conn.execute(
                "SELECT id FROM token_keys WHERE key_hash = ? AND base_url = ?",
                (row["key_hash"], fixed),
            ).fetchone()
            if clash:
                conflicts.append(f"{row['id'][:8]} -> {clash['id'][:8]} at {fixed}")
                continue
            plan.append((row, fixed))

        for row, fixed in plan:
            new_provider = provider_for_base_url(fixed) or row["provider"]
            print(f"  {row['id'][:8]} tid={row['source_tid']:<6} verdict={row['verdict']:<10} "
                  f"{row['base_url']!r} -> {fixed!r}  provider: {row['provider']!r} -> {new_provider!r}")

        for row in ambiguous:
            print(f"  SKIP {row['id'][:8]} tid={row['source_tid']}: several URLs in one stored value "
                  f"(needs manual review): {row['base_url'][:70]!r}")

        if conflicts:
            print("\nABORT: repaired values would collide with existing rows "
                  "(UNIQUE(key_hash, base_url)):", file=sys.stderr)
            for line in conflicts:
                print(f"  {line}", file=sys.stderr)
            return 1

        if not args.apply:
            print(f"\ndry run: {len(plan)} row(s) would be repaired. "
                  f"Re-run with --apply to write.")
            return 0

        with conn:
            for row, fixed in plan:
                new_provider = provider_for_base_url(fixed) or row["provider"]
                conn.execute(
                    "UPDATE token_keys SET base_url = ?, provider = ? WHERE id = ?",
                    (fixed, new_provider, row["id"]),
                )
        print(f"\napplied: {len(plan)} row(s) repaired")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
