"""Security audit service for skill file contents."""

from __future__ import annotations

import re


# ── Risk patterns ──────────────────────────────────────────────────────

_DANGER_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("danger", "Shell 命令注入", re.compile(r"\b(eval|exec|system|subprocess)\b", re.IGNORECASE)),
    ("danger", "文件系统越界", re.compile(r"\.\./|/etc/|/root/|/proc/|/sys/")),
    ("danger", "Base64 编码长字符串", re.compile(r"[A-Za-z0-9+/]{100,}={0,2}")),
    ("danger", "隐藏 Unicode 字符", re.compile(r"[\u200b\u200c\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")),
]

_WARNING_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("warning", "外部网络请求", re.compile(
        r"\b(curl|wget)\b|requests\.(get|post|put|delete|patch)\s*\(|"
        r"http\.request|fetch\s*\(|urllib\.request",
        re.IGNORECASE,
    )),
    ("warning", "环境变量读取", re.compile(r"os\.environ|process\.env|getenv\b", re.IGNORECASE)),
    ("warning", "Script 标签", re.compile(r"<script\b", re.IGNORECASE)),
    ("warning", "Data URI", re.compile(r"data:[a-z]+/[a-z]+;base64,", re.IGNORECASE)),
]

ALL_PATTERNS = _DANGER_PATTERNS + _WARNING_PATTERNS


def audit_files(files: dict[str, str]) -> tuple[int, list[dict]]:
    """Audit file contents for security risks.

    Returns:
        (score, risks) — score from 0 to 100, list of risk dicts.
    """
    risks: list[dict] = []

    for filename, content in files.items():
        if not isinstance(content, str) or content == "<binary>":
            continue
        for line_no, line in enumerate(content.splitlines(), start=1):
            for level, desc, pattern in ALL_PATTERNS:
                if pattern.search(line):
                    risks.append({
                        "level": level,
                        "file": filename,
                        "line": line_no,
                        "detail": f"检测到{desc}",
                    })

    deductions = sum(20 if r["level"] == "danger" else 5 for r in risks)
    score = max(0, 100 - deductions)

    return score, risks


def has_danger_risks(risks: list[dict]) -> bool:
    """Check if any risk is danger-level."""
    return any(r["level"] == "danger" for r in risks)
