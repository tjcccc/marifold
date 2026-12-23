import type { ContextTokensSetting } from './ModelWindows';
import type { MarifoldAgentConfig, PartialAgentConfig } from '../agent/ApprovalPolicy';
import type { ResponseMetrics } from '../sessions/ResponseMetrics';

export type ProviderType = 'ollama' | 'openai-compatible' | 'anthropic';
export type NativeWebSearchPreference = 'auto' | 'responses' | 'chat' | 'off';

export interface MarifoldDefaultConfig {
  provider?: string;
  model?: string;
  profile: string;
  timeoutSeconds?: number;
  maxOutputTokens?: number;
  maxSystemChars?: number;
  /** Conversation-context budget: a token count (0 = compaction off) or
   * `auto`, the model's own window. Unset means `auto`. */
  maxContextTokens?: ContextTokensSetting;
  /** Compact when a turn's context passes this percentage of the budget
   * (default 90; 0 = only `/compact`). Per-profile overridable. */
  compactAtPercent?: number;
  /** Recent turns kept verbatim when compacting; older turns fold into the summary. */
  compactionKeepTurns?: number;
  /** Hard cap on recent session turns replayed to the model (undefined = all). Per-profile overridable. */
  sessionContextTurns?: number;
  deep: boolean;
}

export interface MarifoldPathsConfig {
  profilesDir: string;
  sessionsDb: string;
  tasksDir: string;
  /** Defaults to ~/.marifold/schedules when omitted in older configs. */
  schedulesDir?: string;
  /** Defaults to ~/.marifold/skills when omitted in older configs. */
  skillsDir?: string;
  /** Defaults to ~/.marifold/apps when omitted in older configs. */
  appsDir?: string;
}

export interface MarifoldModelsConfig {
  workModel?: string;
  dailyDeep?: boolean;
  workDeep?: boolean;
  startInWork?: boolean;
  options: string[];
}

export interface MarifoldMemoryConfig {
  sizeLimit: number;
  contextLimit: number;
}

export type WebSearchProvider = 'builtin' | 'duckduckgo' | 'firecrawl' | 'ollama';

export interface MarifoldWebSearchConfig {
  /** Enables web search in chat and agent mode, preferring provider-hosted
   * search and otherwise using the configured fallback. False disables both.
   * Agent calls additionally honor the `network` approval policy. */
  enabled: boolean;
  maxResults: number;
  /** Active fallback backend. Defaults to experimental built-in direct search;
   * `firecrawl` adds AI-ready scraped results and `ollama` uses Ollama Cloud's
   * account-backed search API (both BYOK). */
  provider: WebSearchProvider;
  /** Env var holding the provider's API key. Preferred over `apiKey` so the
   * secret stays out of config.toml. */
  apiKeyEnv?: string;
  /** API key stored directly in config (BYOK). Prefer `apiKeyEnv`. */
  apiKey?: string;
  /** Firecrawl only: scrape each result into LLM-ready markdown (costs more
   * per the provider; off by default). */
  scrape?: boolean;
  /** HTTP proxy for the search backend, e.g. "http://127.0.0.1:7890".
   * Falls back to the HTTPS_PROXY/https_proxy environment variables. */
  proxy?: string;
}

export const DEFAULT_WEB_SEARCH_CONFIG: MarifoldWebSearchConfig = {
  enabled: true,
  maxResults: 5,
  provider: 'builtin',
};

export function resolveWebSearchConfig(partial?: Partial<MarifoldWebSearchConfig>): MarifoldWebSearchConfig {
  // Drop undefined values so an absent key never clobbers a default.
  const defined = Object.fromEntries(
    Object.entries(partial ?? {}).filter(([, value]) => value !== undefined),
  ) as Partial<MarifoldWebSearchConfig>;
  return { ...DEFAULT_WEB_SEARCH_CONFIG, ...defined };
}

export interface MarifoldProviderConfig {
  type: ProviderType;
  baseUrl?: string;
  apiKeyEnv?: string;
  apiKey?: string;
  oauthToken?: string;
  apiKeyExpiresAt?: number;
  /** Optional HTTP proxy for this provider's outbound calls (chat, token
   * refresh), e.g. "http://127.0.0.1:7890". Set per provider so proxied
   * providers (e.g. xai behind the GFW) route through it while local/direct
   * providers (ollama, Chinese providers) stay direct. Falls back to the
   * HTTPS_PROXY env var when unset. */
  proxy?: string;
  /** ChatGPT subscription account id, sent as the `chatgpt-account-id` header
   * on Codex-backend requests. Set during ChatGPT OAuth sign-in. */
  accountId?: string;
  /** Optional hosted-search transport override. `auto` uses Marifold's
   * verified provider/model matrix; Bailian users can force a newly released
   * model onto Responses or its non-standard Chat Completions search option. */
  nativeWebSearch?: NativeWebSearchPreference;
}

export interface MarifoldConfig {
  /** Terminal presentation preferences; full-screen mode defaults to true. */
  tui?: MarifoldTuiConfig;
  default: MarifoldDefaultConfig;
  models: MarifoldModelsConfig;
  memory: MarifoldMemoryConfig;
  paths: MarifoldPathsConfig;
  providers: Record<string, MarifoldProviderConfig>;
  /** Normalized [agent] section. Absent when the config file has none; use
   * resolveAgentConfig() for effective defaults. */
  agent?: MarifoldAgentConfig;
  /** Normalized [web_search] section. Absent when the config file has none;
   * use resolveWebSearchConfig() for effective defaults. */
  webSearch?: MarifoldWebSearchConfig;
  /** Normalized [channel.*] sections (messaging bridges). Absent when none. */
  channels?: MarifoldChannelsConfig;
  /** Normalized [service] section (local HTTP API). Absent when the config
   * file has none; the service falls back to tokenless loopback defaults. */
  service?: MarifoldServiceConfig;
}

export interface MarifoldTuiConfig {
  fullscreen: boolean;
}

/** Settings for the local `marifold service` HTTP API. */
export interface MarifoldServiceConfig {
  /** Env var holding the bearer token clients must send. Preferred over
   * `token` so the secret stays out of config.toml. */
  tokenEnv?: string;
  /** Bearer token stored directly in config. Prefer `tokenEnv`. */
  token?: string;
  /** Browser origins allowed to call the API (exact match, e.g.
   * "http://127.0.0.1:5173"). Empty = no cross-origin browser access. */
  corsOrigins: string[];
  /** Directory of built Web UI assets the service hosts at / (SPA fallback
   * to its index.html). Unset = no static hosting, API-only. */
  webDir?: string;
}

export interface MarifoldChannelsConfig {
  telegram?: TelegramChannelConfig;
}

/** A messaging bridge that runs a profile in-process over Telegram. */
export interface TelegramChannelConfig {
  /** When false, the bridge refuses to start even if configured. Defaults true. */
  enabled?: boolean;
  /** Env var holding the bot token. Preferred over `botToken` so the secret
   * stays out of config.toml. */
  botTokenEnv?: string;
  /** Bot token stored directly in config. Prefer `botTokenEnv`. */
  botToken?: string;
  /** Telegram user ids allowed to talk to the bot. Empty = nobody (locked). */
  allowlist: number[];
  /** Profile whose model + permissions the bot runs under. */
  profile: string;
  /** HTTP(S) proxy for Telegram API calls (Telegram is blocked in some
   * regions). Falls back to the service's `HTTPS_PROXY`/`HTTP_PROXY` env. */
  proxy?: string;
  /** Legacy compatibility field. Primary channel messages always use Agent. */
  defaultMode: ProfileMode;
}

export interface LoadedMarifoldConfig {
  config: MarifoldConfig;
  configPath: string;
  foundConfig: boolean;
}

/** Retained mode contract for old configs, APIs, and explicit Skill execution.
 * Primary clients route ordinary messages through Agent. */
export type ProfileMode = 'agent' | 'chat';

/** How profile.toml states the model: `unset` and `default` follow the global
 * default, `pinned` is `model = "provider/model"`, `legacy` the older pair of
 * `provider` and `model` keys (still read; `doctor --fix` rewrites it). */
export type ProfileModelSetting = 'unset' | 'default' | 'pinned' | 'legacy';

export interface ProfileSettings {
  /** Optional human-readable label. Clients fall back to the profile name. */
  displayName?: string;
  /** Resolved pin; both undefined means the global default. */
  provider?: string;
  model?: string;
  modelSetting?: ProfileModelSetting;
  memories: boolean;
  /** Legacy compatibility override; primary clients ignore it for ordinary messages. */
  mode?: ProfileMode;
  /** Per-profile conversation-context budget; falls back to default.maxContextTokens. */
  maxContextTokens?: ContextTokensSetting;
  /** Per-profile compaction threshold; falls back to default.compactAtPercent. */
  compactAtPercent?: number;
  /** Per-profile cap on recent session turns replayed to the model (undefined = all);
   * falls back to default.sessionContextTurns. */
  sessionContextTurns?: number;
  /** A leftover per-profile `think` key. Ignored: Deep is global
   * (`default.deep`). `marifold doctor --fix` removes it. */
  legacyThink?: boolean;
  /** Per-profile agent overrides (approval/permissions, tool mode, iterations).
   * Merged over the global `[agent]`; undefined keys inherit global/defaults. */
  agent?: PartialAgentConfig;
}

export interface ProfileSummary {
  name: string;
  /** Human-readable label resolved from display_name, or name when unset. */
  displayName: string;
  source: 'directory' | 'json' | 'built-in';
  path?: string;
  /** Sidebar-only display state, stored separately from profile instructions. */
  pinned?: boolean;
  /** Most recent session activity for contact-style sorting. */
  updatedAt?: string;
  /** First non-empty line of the most recent session's latest response. */
  preview?: string;
  /** Present when the profile has a stored avatar image (served at
   * GET /v1/profiles/:name/avatar). */
  avatar?: { mediaType: string };
}

export interface ProfileFileSummary {
  path?: string;
  content: string;
}

export type ProfileInstructionsFormat = 'unified' | 'legacy' | 'missing' | 'json' | 'built-in';

export interface ProfileDetail extends ProfileSummary {
  settings: ProfileSettings;
  /** Source used to build the effective instruction document. */
  instructionFormat: ProfileInstructionsFormat;
  /** Legacy split files still present beside the canonical document. */
  legacyInstructionFiles: string[];
  files: {
    instructions: ProfileFileSummary;
    /** @deprecated Compatibility fields for older service clients. */
    profile: ProfileFileSummary;
    /** @deprecated Compatibility fields for older service clients. */
    rules: ProfileFileSummary;
    /** @deprecated Compatibility fields for older service clients. */
    custom: ProfileFileSummary;
    profileToml: ProfileFileSummary;
  };
}

export interface SessionSummary {
  id: string;
  profileName: string;
  createdAt: string;
  updatedAt: string;
  turnCount: number;
  /** User-assigned display title. This never changes the session id or turns. */
  title?: string;
  /** Pinned sessions sort ahead of ordinary sessions in list UIs. */
  pinned?: boolean;
  /** Archived sessions are hidden from the default session list. */
  archived?: boolean;
  /** Client-only optimistic marker while the first exchange is not durable. */
  pending?: boolean;
  /** Another page, terminal, or device holds the session; set by list calls
   * relative to the caller's session owner. */
  inUse?: boolean;
  /** First user message, whitespace-collapsed and truncated — the session's
   * fallback display title in list UIs. Absent for sessions without a user turn. */
  preview?: string;
  /** In a project's session list: the profiles that replied, in order of
   * their first reply. */
  speakers?: string[];
}

export interface SessionTurnSummary {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  /** Display-only images attached to this user turn. These are returned to
   * clients on replay but are never injected into later model context. */
  attachments?: SessionImageAttachment[];
  /** Marifold-owned completion metadata for this assistant response. */
  responseMetrics?: ResponseMetrics;
  /** The profile that gave this reply, recorded in project sessions, where
   * several profiles answer; absent means the session's own profile. */
  speaker?: string;
}

export interface SessionImageAttachment {
  kind: 'image';
  mediaType: string;
  /** Base64-encoded image bytes for local/embedded attachments. */
  data?: string;
  /** Original URL for remote image attachments. */
  url?: string;
  /** Stable attachment coordinates for authenticated, lazy byte delivery. */
  ref?: {
    userTurnIndex: number;
    attachmentIndex: number;
  };
}

export interface SessionDetail extends SessionSummary {
  turns: SessionTurnSummary[];
  /** Leading turns folded into the running summary (omitted when none). */
  summarizedTurns?: number;
  /** The project this session belongs to; absent for an ordinary profile session. */
  projectId?: string;
  /** In a project session, the profile that answers a message addressing no one; the Lead when absent. */
  floor?: string;
}
