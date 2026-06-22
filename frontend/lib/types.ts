export interface User {
  id: number;
  name: string;
  en_name: string | null;
  email: string | null;
  feishu_open_id: string;
  department_id: number | null;
  department_name: string | null;
  level1_dept_id: number | null;
  level1_dept_name: string | null;
  level2_dept_id: number | null;
  level2_dept_name: string | null;
  role: string;
  avatar_url: string | null;
  job_title: string | null;
  created_at?: string;
  last_login_at?: string;
  should_show_hctctl_tutorial?: boolean;
}

export interface Skill {
  id: number;
  name: string;
  display_name: string;
  description: string | null;
  description_zh: string | null;
  author_id: number;
  author_name: string | null;
  github_path: string | null;
  content_hash: string | null;
  status: string;
  install_count: number;
  star_count: number;
  download_count: number;
  featured: boolean;
  visibility: string;
  icon_url: string | null;
  review_comment: string | null;
  github_pr_url: string | null;
  files_json: string | null;
  source: string;
  github_owner: string | null;
  github_repo_name: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
  tags: string[];
  category: string | null;
  visible_dept_ids?: number[];
}

export interface SkillListResponse {
  items: Skill[];
  total: number;
  page: number;
  page_size: number;
}

export interface SkillContent {
  name: string;
  content: string;
  content_hash: string;
}

export interface ManifestResponse {
  skills: Record<string, string>;
}

// ── MCP types ─────────────────────────────────────────────────────────

export type ServerType = "stdio" | "sse" | "http" | "openapi";

export interface EnvVarSpec {
  key: string;
  label: string;
  description?: string | null;
  required: boolean;
}

export interface ToolInfo {
  name: string;
  description?: string | null;
}

export interface McpSpec {
  server_type: ServerType;
  command?: string | null;
  args: string[];
  url?: string | null;
  headers: Record<string, string>;
  env_required: EnvVarSpec[];
  npm_package?: string | null;
  homepage_url?: string | null;
  available_tools: ToolInfo[];
  note?: string | null;
  category?: string | null;
}

export interface Mcp {
  id: number;
  name: string;
  display_name: string;
  description: string | null;
  author_id: number;
  author_name: string | null;
  icon_url: string | null;
  status: string;
  visibility: string;
  source: string;
  featured: boolean;
  install_count: number;
  star_count: number;
  created_at: string;
  updated_at: string;
  spec: McpSpec;
  visible_dept_ids?: number[];
}

export interface McpListResponse {
  items: Mcp[];
  total: number;
  page: number;
  page_size: number;
}

// ── Plugin ──────────────────────────────────────────────────────────

export type PluginSourceType = "github" | "url" | "local";

export interface BundledComponent {
  kind: string; // 'skill' | 'command' | 'agent' | 'hook' | 'mcp'
  name: string;
  description?: string | null;
}

export interface PluginSpec {
  source_type: PluginSourceType;
  source_repo?: string | null;
  source_path?: string | null;
  git_sha?: string | null;
  ref?: string | null;
  plugin_version?: string | null;
  plugin_json?: Record<string, unknown> | null;
  bundled_components: BundledComponent[];
  category?: string | null;
  note?: string | null;
  homepage_url?: string | null;
  upstream_marketplace_name?: string | null;
  upstream_marketplace_source?: string | null;
}

export interface Plugin {
  id: number;
  name: string;
  display_name: string;
  description: string | null;
  author_id: number;
  author_name: string | null;
  icon_url: string | null;
  status: string;
  visibility: string;
  source: string;
  featured: boolean;
  install_count: number;
  star_count: number;
  created_at: string;
  updated_at: string;
  spec: PluginSpec;
  visible_dept_ids?: number[];
}

export interface PluginListResponse {
  items: Plugin[];
  total: number;
  page: number;
  page_size: number;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface AuthPollResponse {
  status: string;
  access_token: string | null;
}

export interface EventItem {
  id: number;
  user_id: number;
  event_type: string;
  skill_id: number | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface SyncResult {
  departments: { status: string; total: number; created: number; updated: number };
  users: { status: string; total: number; created: number; updated: number };
}

export interface SyncLog {
  id: number;
  sync_type: string;
  status: string;
  total_count: number;
  created_count: number;
  updated_count: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
  created_at: string;
}

// ── Internal App types ────────────────────────────────────────────────

export interface AppChangelogEntry {
  at: string;
  by: string | null;
  note: string;
}

export interface InternalApp {
  id: number;
  name: string;
  display_name: string;
  url: string;
  description: string | null;
  description_zh: string | null;
  category: string | null;
  icon_emoji: string;
  icon_url: string | null;
  owner_team: string | null;
  owner_user_id: number | null;
  owner_name: string | null;
  tags: string[];
  is_public: boolean;
  status: "published" | "archived";
  changelog: AppChangelogEntry[];
  click_count: number;
  last_checked_at: string | null;
  health_status: "up" | "down" | "unknown";
  created_at: string;
  updated_at: string;
  visible_dept_ids?: number[];
}

export interface DepartmentNode {
  id: number;
  name: string;
  level: number;
  parent_id: number | null;
  feishu_dept_id: string;
}

export interface AppListResponse {
  items: InternalApp[];
  total: number;
  page: number;
  page_size: number;
}
