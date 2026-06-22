"""Single source of truth for resource categorisation (Skill / MCP / Plugin / App).

Mirrors `frontend/lib/categories.ts` — keep both lists in sync.

v4 分类(2026-05):5 大类,按用户场景归并。
  研发 / 文档与设计 / 数据 / 办公业务 / 其他
"""

# 5 个统一分类。值即展示文案。
VALID_CATEGORIES: set[str] = {
    "研发",         # 编码、测试、DevOps、AI 构建
    "文档与设计",   # 文档、设计、PPT、图像、视频
    "数据",         # 数据处理、分析、SQL、可视化
    "办公业务",     # 飞书、邮件、日历、HR、财务、CRM、项目管理
    "其他",         # 兜底
}

# v3 (11 类) → v4 (5 类) 的归并映射
_LEGACY_V3_TO_V4: dict[str, str] = {
    "编码开发": "研发",
    "测试调试": "研发",
    "DevOps": "研发",
    "AI 构建": "研发",
    "文档写作": "文档与设计",
    "设计多媒体": "文档与设计",
    "数据分析": "数据",
    "办公协作": "办公业务",
    "项目研发": "办公业务",
    "业务系统": "办公业务",
    # "其他" 已在 VALID_CATEGORIES 里
}

# v2 七分类 → v3 中间形态
_LEGACY_V2_TO_V3: dict[str, str] = {
    "飞书集成": "办公协作",
    "代码生成": "编码开发",
    "效率工具": "其他",
}

# v1 五分类(早期)→ v3 中间形态
_LEGACY_V1_TO_V3: dict[str, str] = {
    "研发": "编码开发",
    "办公": "办公协作",
    "数据": "数据分析",
    "集成": "办公协作",
}

# 注:v1 的 "研发" / "数据" 字面跟 v4 不同义,所以走 V1→V3→V4 链路而不是直接匹配 v4。
# normalize_category 内部对 _NEEDS_LEGACY_CHECK 的判断保证这一点。
_NEEDS_LEGACY_CHECK = set(_LEGACY_V3_TO_V4) | set(_LEGACY_V2_TO_V3) | set(_LEGACY_V1_TO_V3)

# 上游(plugin.json / marketplace metadata)常见英文 → v4
_EN_TO_CN_CATEGORY: dict[str, str] = {
    "development": "研发",
    "code": "研发",
    "coding": "研发",
    "testing": "研发",
    "test": "研发",
    "debug": "研发",
    "devops": "研发",
    "deployment": "研发",
    "ci": "研发",
    "infra": "研发",
    "ai": "研发",
    "agent": "研发",
    "llm": "研发",
    "rag": "研发",
    "documentation": "文档与设计",
    "docs": "文档与设计",
    "writing": "文档与设计",
    "design": "文档与设计",
    "media": "文档与设计",
    "image": "文档与设计",
    "video": "文档与设计",
    "data": "数据",
    "database": "数据",
    "analytics": "数据",
    "office": "办公业务",
    "productivity": "办公业务",
    "collaboration": "办公业务",
    "feishu": "办公业务",
    "lark": "办公业务",
    "communication": "办公业务",
    "project": "办公业务",
    "pm": "办公业务",
    "issue": "办公业务",
    "business": "办公业务",
    "crm": "办公业务",
    "erp": "办公业务",
    "hr": "办公业务",
    "finance": "办公业务",
    "integration": "办公业务",
    "other": "其他",
    "misc": "其他",
}


def normalize_category(c: str | None) -> str | None:
    """把任意输入归一化到 v4 的 5 个分类。None → None;无法识别 → '其他'。

    顺序:
      1. 命中 v4 valid set 且不是 v1 残留同名词 → 直接返回
      2. v3 → v4
      3. v2/v1 → v3 → v4
      4. 英文 → v4
      5. 兜底 "其他"
    """
    if c is None:
        return None
    s = c.strip()
    if not s:
        return None
    # v1 的 "研发"/"数据" 是 v4 valid set 的真子串。先走 legacy 链路再回退
    # — _LEGACY_V1_TO_V3 里若也有相同 key 说明需要按老 v1 语义解释
    if s in _LEGACY_V1_TO_V3:
        v3 = _LEGACY_V1_TO_V3[s]
        return _LEGACY_V3_TO_V4.get(v3, v3 if v3 in VALID_CATEGORIES else "其他")
    if s in VALID_CATEGORIES:
        return s
    if s in _LEGACY_V3_TO_V4:
        return _LEGACY_V3_TO_V4[s]
    if s in _LEGACY_V2_TO_V3:
        v3 = _LEGACY_V2_TO_V3[s]
        return _LEGACY_V3_TO_V4.get(v3, "其他")
    return _EN_TO_CN_CATEGORY.get(s.lower(), "其他")
