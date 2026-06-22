"""Verify alembic 002 migration: counts must match between old and new tables.

Run AFTER alembic upgrade head. Compares against the pre-migration backup
(skills_hub.db.pre-resources-migration) to confirm row counts and a few
spot-checked rows.

Usage:
  cd backend && python scripts/verify_migration.py

Exit codes:
  0 = all checks passed
  1 = mismatch found (DO NOT continue with deploy)
"""

from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
NEW_DB = DATA_DIR / "skills_hub.db"
OLD_DB = DATA_DIR / "skills_hub.db.pre-resources-migration"


def count(conn: sqlite3.Connection, sql: str) -> int:
    return conn.execute(sql).fetchone()[0]


def main() -> int:
    if not OLD_DB.exists():
        print(f"[FAIL] backup not found: {OLD_DB}")
        print("       cp data/skills_hub.db data/skills_hub.db.pre-resources-migration before migrating")
        return 1
    if not NEW_DB.exists():
        print(f"[FAIL] db not found: {NEW_DB}")
        return 1

    old = sqlite3.connect(OLD_DB)
    new = sqlite3.connect(NEW_DB)
    failures: list[str] = []

    # ── row count parity ───────────────────────────────────────────
    pairs = [
        ("skills",         "SELECT COUNT(*) FROM resources WHERE type = 'skill'"),
        ("skill_versions", "SELECT COUNT(*) FROM resource_versions"),
        ("skill_installs", "SELECT COUNT(*) FROM resource_installs WHERE client IS NULL"),
        ("usage_events",   "SELECT COUNT(*) FROM resource_events"),
        ("skill_stars",    "SELECT COUNT(*) FROM resource_stars"),
        ("skill_tags",     "SELECT COUNT(*) FROM resource_tags"),
    ]

    print("=== row count parity ===")
    for old_table, new_query in pairs:
        old_n = count(old, f"SELECT COUNT(*) FROM {old_table}")
        new_n = count(new, new_query)
        ok = "OK" if old_n == new_n else "XX"
        print(f"  [{ok}] {old_table:18s} old={old_n:6d}  new={new_n:6d}")
        if old_n != new_n:
            failures.append(f"{old_table}: {old_n} -> {new_n}")

    # ── spot check skill rows ──────────────────────────────────────
    print("\n=== spot check (5 random skills) ===")
    samples = old.execute(
        "SELECT id, name, display_name, install_count FROM skills ORDER BY RANDOM() LIMIT 5"
    ).fetchall()
    for sid, name, dname, ic in samples:
        row = new.execute(
            "SELECT type, name, display_name, install_count FROM resources WHERE id = ?", (sid,)
        ).fetchone()
        if row is None:
            failures.append(f"skill id={sid} ({name}) missing from resources")
            print(f"  [XX] id={sid} {name}: NOT FOUND")
            continue
        if row[0] != "skill" or row[1] != name or row[2] != dname or row[3] != ic:
            failures.append(f"skill id={sid} ({name}) field mismatch")
            print(f"  [XX] id={sid} {name}: mismatch -> {row}")
        else:
            print(f"  [OK] id={sid} {name} install_count={ic}")

    # ── spot check skill_specs has matching github_path ────────────
    print("\n=== skill_specs github_path coverage ===")
    old_with_gh = count(old, "SELECT COUNT(*) FROM skills WHERE github_path IS NOT NULL")
    new_with_gh = count(
        new, "SELECT COUNT(*) FROM skill_specs WHERE github_path IS NOT NULL"
    )
    ok = "OK" if old_with_gh == new_with_gh else "XX"
    print(f"  [{ok}] skills with github_path: old={old_with_gh}  skill_specs={new_with_gh}")
    if old_with_gh != new_with_gh:
        failures.append(f"github_path count mismatch: {old_with_gh} -> {new_with_gh}")

    # ── new tables exist ───────────────────────────────────────────
    print("\n=== new tables ===")
    for t in ("mcp_specs",):
        n = count(new, f"SELECT COUNT(*) FROM {t}")
        print(f"  [OK] {t} exists, count={n}")

    # ── unaffected tables unchanged ────────────────────────────────
    print("\n=== unaffected tables (should be unchanged) ===")
    for t in ("users", "departments", "tags", "third_party_cache", "feishu_sync_logs"):
        old_n = count(old, f"SELECT COUNT(*) FROM {t}")
        new_n = count(new, f"SELECT COUNT(*) FROM {t}")
        ok = "OK" if old_n == new_n else "XX"
        print(f"  [{ok}] {t}: old={old_n}  new={new_n}")
        if old_n != new_n:
            failures.append(f"{t} unexpectedly changed: {old_n} -> {new_n}")

    print()
    if failures:
        print(f"[FAIL] {len(failures)} failure(s):")
        for f in failures:
            print(f"   - {f}")
        return 1

    print("[PASS] all migration checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
