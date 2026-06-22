import type { Skill } from './types';

/**
 * Mock 数据开关
 * 开发时 NEXT_PUBLIC_USE_MOCK=true 启用，生产环境不设置或设为 false
 */
export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === 'true';

/** Mock Skill 列表 — 生产环境不使用 */
export const MOCK_SKILLS: Skill[] = [];

/** Mock SKILL.md 内容 — 生产环境不使用 */
export const MOCK_SKILL_CONTENT = '';
