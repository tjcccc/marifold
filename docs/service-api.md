# marifold Service API (v1)

The HTTP contract for `marifold service` — the local API every app client (Web UI first, desktop/mobile later) is built on. One service process powers the HTTP API, the schedule runner, and the Telegram bridge.

- **Base URL:** `http://127.0.0.1:32140` by default (`--host` / `--port`). Every non-loopback bind accepts only private LAN, link-local, Tailscale/CGNAT, and private IPv6 peers; bearer authentication never widens that boundary.
- **Versioning:** all routes are under `/v1` except `GET /health`. Additive changes (new fields, new event types) may land within v1 — clients must ignore unknown fields and unknown SSE event types. Breaking changes get a new prefix.
- **Foreground:** `marifold service [options]` or `marifold service start [options]`
- **Background:** `marifold service start --daemon [options]`; inspect with `marifold status [--logs]`, restart with `marifold service restart`, and stop with `marifold service stop`. Restart reuses the previous safe launch options and mode. Raw `--token` values are not persisted, so repeat one as `marifold service restart --token <token>` when required.
- **Startup output:** Foreground and background starts print concrete URLs that can be opened. A `--host 0.0.0.0` bind lists the active loopback, private LAN, link-local, and Tailscale IPv4 URLs; use `--verbose` to also show the raw bind, Web UI directory, CORS allowlist, config path, and request-logging state.

## Authentication

Off by default on loopback and private networks. When a bearer token is configured, every **`/v1/*`** route requires it — `GET /health`, CORS preflights, and the hosted Web UI shell (static files) stay reachable; the shell carries no secrets and every stateful route is versioned under `/v1`:

```
Authorization: Bearer <token>
```

Configure via `config.toml` (preferred: the env indirection keeps the secret out of the file) or CLI flags (flags win):

```toml
[service]
token_env = "MARIFOLD_SERVICE_TOKEN"   # preferred
# token = "inline-secret"             # discouraged
cors_origins = ["http://127.0.0.1:5173"]
# web_dir = "/path/to/other/dist"     # optional override for the bundled Web UI
```

Failures return `401` with error code `UNAUTHORIZED`.

The bearer token is a user-chosen shared secret, not a credential marifold issues or exposes through the API. Generate and store it on the service host, preferably through `token_env`, then enter the same value in the client. The sanitized Config screen intentionally reports only whether a token is present.

A non-loopback `--host` makes the service listen on that interface. For example, listen on every interface while accepting only direct loopback, private LAN, link-local, IPv6 ULA, and Tailscale (`100.64.0.0/10`) peers with:

```sh
marifold service --host 0.0.0.0
```

Then open `http://<service-host-ip>:32140`. A token remains optional but supported in private mode. Private mode also restricts request Host values to private IPs, loopback, single-label names, `.local`, `.ts.net`, and the explicit bind host to resist DNS rebinding.

`0.0.0.0` opens every active interface; binding a specific Tailscale or LAN address is narrower. Source filtering uses the direct socket peer and ignores forwarded-IP headers. Public reverse proxies and internet tunnels are not a supported deployment: they can hide the original peer and bypass this network boundary. Use a trusted private LAN or an encrypted private overlay such as Tailscale; bearer authentication remains available as defense in depth.

This private service contract is suitable for a future native iOS client. An iPhone on the same LAN, or connected to the service host through Tailscale, uses the host's private address and can optionally send the bearer token.

A Web UI hosted by another marifold instance can instead save this endpoint as a named Connection. That is a cross-origin browser request, so this service must allow the shell's exact origin in `cors_origins`. Native app clients send the bearer token but are not subject to browser CORS.

**SSE exception:** native `EventSource` cannot set headers, so `GET /v1/runs/:id/events` also accepts `?access_token=<token>`. Prefer fetch-based SSE with the header; the query form exists only for `EventSource` and may appear in local logs.

## Request environment

`POST /v1/ask`, `POST /v1/chat/stream`, and `POST /v1/runs` accept an optional `environment` object with `interface: "terminal" | "web" | "desktop" | "mobile"` and a valid `timezone` name, for example `{ "interface": "web", "timezone": "Asia/Shanghai" }`. Web and terminal clients send these hints automatically. Older clients may omit them; the runtime uses its timezone and omits an unknown interface.

The runtime adds a compact instruction block, separate from the user message:

```text
<environment>
time: 2026-09-16T08:00:00+08:00
timezone: Asia/Shanghai
interface: web
request: remote
</environment>
```

Time comes from the runtime clock with the selected timezone's current offset. The service derives `request: local|remote` relative to the workspace host from the direct peer and authenticated workspace provenance, including requests through its own workspace facade. Client-supplied `request` and `time` fields have no authority. Loopback and the host's own network addresses count as local; forwarded IP headers are not trusted. This is presentation context, not a device selection or permission grant.

The block is refreshed for each turn, inherited by device delegation, and never prepended to the user prompt or stored as conversation text. It contains no location, working directory, workspace inventory, or delivery flags. Filesystem tools retain their separate execution-path context. `list_devices` supplies workspace and device details on demand. Terminal answers use absolute paths on the execution device; graphical clients attach generated files and image previews.

## CORS and origin policy

Browser access is allowlist-only, exact-match against `cors_origins`:

- Allowed origin → `Access-Control-Allow-Origin` echoes it; preflight `OPTIONS` short-circuits to `204` with `Access-Control-Allow-Methods: GET,POST,PATCH,DELETE,OPTIONS`, `Access-Control-Allow-Headers: authorization, content-type, last-event-id`.
- **Same-origin exception:** an `Origin` equal to the request's allowed `Host` always passes — that is the service-hosted Web UI talking to itself (browsers send `Origin` on every non-GET request, same-origin included).
- Any other `Origin` → `403 ORIGIN_FORBIDDEN`, even before auth. With no `cors_origins` configured, all cross-origin browser requests are rejected.
- Requests without an `Origin` header (curl, native apps) are unaffected.
- A non-loopback `Host` header is rejected `403` under the default loopback bind. Private mode allows only private/local Host forms regardless of bearer authentication.

## Errors

Every non-2xx response uses one envelope:

```json
{ "ok": false, "error": { "code": "RUN_NOT_FOUND", "message": "Run not found: run_x", "details": { "runId": "run_x" } } }
```

| Code | HTTP | Meaning |
|---|---|---|
| `CONFIG_INVALID` | 400 | Malformed request body or parameter |
| `PROFILE_INVALID`, `MEMORY_INVALID`, `TASK_INVALID`, `SCHEDULE_INVALID`, `AGENT_TOOL_INVALID`, `AGENT_RUN_INVALID`, `PROJECT_INVALID`, `ARTIFACT_INVALID` | 400 | Domain validation failed |
| `UNAUTHORIZED` | 401 | Missing/invalid bearer token |
| `NETWORK_FORBIDDEN` | 403 | Public source address rejected by private-network mode |
| `ORIGIN_FORBIDDEN` | 403 | Disallowed browser origin or Host for the active bind scope |
| `NOT_FOUND` | 404 | Unknown route |
| `TASK_NOT_FOUND`, `SESSION_NOT_FOUND`, `SCHEDULE_NOT_FOUND`, `RUN_NOT_FOUND`, `ARTIFACT_NOT_FOUND`, `APPROVAL_NOT_FOUND`, `USER_INPUT_NOT_FOUND`, `CONFIG_FILE_NOT_FOUND`, `PROJECT_NOT_FOUND`, `PROJECT_ASSET_NOT_FOUND` | 404 | Unknown resource |
| `PROJECT_MEMBER_REQUIRED` | 409 | A project message mentions a profile that is not on the project's roster; `details.profile` names it, so a client can offer "Invite painter?" |
| `PROJECT_ASSET_LIMIT` | 413 | A stored asset would pass its project's limit, or one asset's 25 MB cap |
| `ARTIFACT_LIMIT` | 413 | An artifact version would pass 25 MB or 500 files, or the library its 1 GB |
| `VIEW_EXPIRED` | 410 | An artifact view ticket is unknown or expired; open the artifact again |
| `PROVIDER_ERROR` | 502 | Upstream provider rejected the request or returned no usable response |
| `CHANNEL_ERROR` | 502 | A messaging channel's upstream (the Telegram Bot API) refused or was unreachable |
| `RUN_LIMIT_EXCEEDED` | 429 | Too many active agent runs (default limit 5) |
| anything else | 500 | Internal error |

## SSE conventions

Two streaming routes, one framing (`text/event-stream`):

```
id: 7                      ← runs stream only
event: tool_request
data: {"type":"tool_request", ...}
```

- Run-stream `data:` is a self-describing `AgentEvent` object that repeats the event name as `type`. Chat frames use the `event:` name with a compact `{text}` or `{}` payload.
- Comment frames (`: ping`) arrive every 15 s as keepalives — ignore them.
- **Runs stream** (`/v1/runs/:id/events`) is *resumable*: every frame has an `id:` sequence number, a `retry: 3000` hint is sent at open, and a reconnect with `Last-Event-ID: <seq>` (or `?after=<seq>`) replays only later events. Very old events can drop out of the buffer (it is bounded); backfill from the run's durable task record (`GET /v1/tasks/:taskId`).
- **Chat stream** (`/v1/chat/stream`) is *one-shot*: it is a POST whose reconnect would re-run the prompt, so it has no ids and no resume. Events: optional `reasoning` (`{"text": "..."}`) safe-summary fragments, `chunk` (`{"text": "..."}`) answer fragments, then `done` (`{"latencyMs": 1234, "usage": {"inputTokens": 120, "outputTokens": 30, "totalTokens": 150}}`). `usage` is omitted when the provider does not report it. On failure an `error` event (error envelope shape) is followed by an empty `done`. Opaque provider reasoning continuation is never serialized. Client disconnect aborts the in-flight model call.

## Compatibility

The service and its clients are released together today, but the contract is kept stable for clients that are not (a future native app):

- **Additive within `v1`.** New routes, optional request fields, response fields, `AgentEvent` variants, and enum values may appear in any release. Clients ignore fields and event types they do not know; the Web UI and TUI already treat unknown run events as no-ops.
- **Breaking means `v2`.** Removing or renaming a field, changing its type or meaning, or making an optional request field required changes `apiVersion` (`GET /health`, `GET /v1/status`); `v1` routes then stay until clients move.
- **Version check.** A client reads `apiVersion` to decide whether it can talk to the service at all, and `version` (the marifold release) for features added later in `v1`.
- **Wire examples.** [`docs/api/agent-events.json`](api/agent-events.json) holds one example of every `AgentEvent` variant, generated from `packages/core/src/contract/AgentEventExamples.ts`. Adding a variant without an example fails to compile, and `tests/ApiContract.test.ts` fails until the file is regenerated (`UPDATE_API_CONTRACT=1 pnpm --filter @marifold/core exec vitest run tests/ApiContract.test.ts`).

## Route reference

Responses are `{ "ok": true, ... }` unless noted. Bodies are JSON.

### Health and status

| Route | Returns |
|---|---|
| `GET /health` | `{ ok, service: "marifold", apiVersion: "v1" }` — auth-exempt liveness probe |
| `GET /v1/status` | `apiVersion`, `version` (the marifold release, e.g. `"0.101.0"`), config path, `default` settings, state paths |

### Config, providers, models

| Route | Returns |
|---|---|
| `GET /v1/config` | Sanitized config — secrets are replaced by `hasApiKey`-style booleans; includes resolved `agent` defaults, sanitized `webSearch`, and the `service` view (`webDir?`, `tokenEnv?`, `corsOrigins`, `hasToken`) |
| `PATCH /v1/config` | Body `{ key, value }` (both strings) — sets one dotted config key with **exactly** the CLI `config set` routing and validation (`default.*`, the four `models` preferences below, `paths.*`, `memory.*`, `agent.*`, `agent.approval.*`, `web_search.*`, `service.*`, `providers.<name>.*`; comma lists and empty-string clearing follow each key's CLI semantics). Returns the sanitized config |
| `GET /v1/providers` | `providers: [{ name, type, baseUrl?, hasApiKey, hasOauthToken, ... }]` |
| `GET /v1/providers/catalog` | Ordered non-secret setup catalog shared with `marifold provider add`: `{ providers: [{ name, label, kind, type, defaultBaseUrl?, apiKeyEnv? }] }` |
| `POST /v1/providers` → 201 | Add one catalog provider atomically with `{ name, baseUrl?, apiKeyEnv?, proxy? }`, applying shared registry defaults. Existing/unknown providers are rejected. Raw keys and OAuth tokens are ignored and never cross this route. Returns the sanitized config |
| `GET /v1/providers/status` | Live reachability probe per provider (CLI `provider status`): adds `configured`, `reachable` (`null` = not probeable), `models`, `message`. Sanitized — key/token presence booleans and env-var *names* only |
| `GET /v1/providers/:name/models` | Models the provider serves right now (feeds model pickers): `{ provider, reachable, models, message }`. Never errors — unconfigured/unreachable providers return an empty list with a message |
| `DELETE /v1/providers/:name` | Remove the provider's local config, stored credentials, and saved model options. Refuses the global default provider and providers referenced by profile overrides. Returns `{ removed, removedModels, config, models }`; provider-owned models and remote accounts are untouched |
| `GET /v1/models` | `default: { provider, model }`, saved `options: ["provider/model", ...]`, `deepOptions` for supported saved models, `controls` mapping supported model IDs to `levels` or `switch`, and resolved Web `modes: { dailyDeep, workDeep, startInWork, workModel? }`. Host and paired workspace clients can PATCH `/v1/config` with `models.daily_deep`, `models.work_deep`, `models.start_in_work` or `models.work_model` (saved option or empty to follow Daily). |
| `POST /v1/models` → 201 | Body `{ provider, model, type?, baseUrl?, apiKeyEnv? }` — add a saved option, creating/updating the provider entry (CLI `model add`). **Raw `api_key` values are not accepted over the wire** — set the env-var name and keep secrets in the environment or config file. Returns the models view |
| `DELETE /v1/models` | Body `{ provider, model }` — remove a saved option; `{ removed, wasDefault }` (the default itself is left untouched) |
| `PUT /v1/models/default` | Body `{ provider, model }` — set the global default (also registers the option). Returns the models view |

### Profiles and memories

| Route | Returns |
|---|---|
| `GET /v1/profiles` | Profile summaries, pinned first and then by recent session activity. Every summary includes the stable `name` plus effective `displayName` (`profile.toml` `display_name`, falling back to `name`); summaries may also carry contact-list metadata: `pinned?`, `updatedAt?`, and `preview?` (the first non-empty line of the latest assistant response in the profile's most recent session) |
| `GET /v1/profiles/:name` | Profile detail (files, settings), including canonical `files.instructions`, `instructionFormat`, any `legacyInstructionFiles`, the effective top-level `displayName`, and optional stored `settings.displayName` override. Deprecated `files.profile`/`rules`/`custom` fields remain during compatibility migration |
| `POST /v1/profiles` → 201 | Body `{ name }` — scaffold a new profile directory (`INSTRUCTIONS.md` + profile.toml + memories, the `profile init` layout). Names must match `[A-Za-z0-9_-]+` (ASCII letters, numbers, underscores, and hyphens; no spaces). The display-name override starts unset, so `displayName` falls back to `name`. Duplicate or invalid names are 400. Follow up with `PATCH` / avatar `PUT` for initial settings |
| `PATCH /v1/profiles/:name/display` | Body `{ pinned: boolean }` — persist contact-list pin state and return the freshly sorted profile summaries. Display metadata never enters profile instructions or model context |
| `POST /v1/profiles/:name/rename` | Body `{ to }` — rename the profile with its sessions and profile pin (one transaction), task records, schedules, `default.profile`, the Telegram channel profile and its agent computer account; returns `{ rename: { from, to, fromPath?, toPath?, sessions, tasks, schedules, defaultProfile, telegram } }`. When `:name` no longer exists but `to` does, only the records still under `:name` move (repairing a rename from before 0.95). Active requests/runs for the profile must be cancelled first. `marifold profile rename` uses this route while the service runs |
| `DELETE /v1/profiles/:name` | Remove the stored profile directory/JSON and its display metadata. Deletes instructions, memories, skills, and avatar but retains SQLite session history. The built-in/current-default profile cannot be removed, and active requests/runs must be cancelled first |
| `GET /v1/profiles/:name/avatar` | Raw avatar image bytes (`content-type` = stored media type, `ETag` + `no-cache`; honors `If-None-Match` with 304). 404 `AVATAR_NOT_FOUND` when unset. Auth'd clients fetch with headers and render a blob URL (`<img src>` can't send a bearer token) |
| `PUT /v1/profiles/:name/avatar` | Body `{ data: <base64>, mediaType }` — store the avatar (PNG/JPEG/WebP, ≤2 MB; replaces any previous one). Returns the fresh profile detail (summaries carry `avatar?: { mediaType }`) |
| `DELETE /v1/profiles/:name/avatar` | `{ removed: boolean }` + fresh profile detail |
| `PATCH /v1/profiles/:name` | Update per-profile settings. Optional fields: `displayName` (single-line string up to 100 characters; blank or `null` clears to the profile-name fallback), `provider`+`model` (both strings, or both `null` to clear the override), `memories` (`boolean\|null`; a `think` field from older clients is ignored because Deep is global: `PATCH /v1/config` `default.deep`), `maxContextTokens` (`"auto"\|int ≥ 0\|null`; `0` turns compaction off, `null` inherits the global setting), `sessionContextTurns` (`int ≥ 0\|"all"\|null`), `approval` (`{ read\|write\|shell\|network\|delegate: "allow"\|"ask"\|"deny"\|null }` — `null` clears the override so the kind inherits again). Absent = untouched. Returns the fresh profile detail. The older `mode` field remains accepted for wire compatibility but primary clients always run ordinary messages as Agent. |
| `PUT /v1/profiles/:name/files/:file` | Overwrite `INSTRUCTIONS.md` (`:file = instructions`); body `{ content }`. Returns the fresh profile detail. Deprecated `profile\|rules\|custom` aliases remain for unmigrated clients; `rules`/`custom` writes are rejected once canonical instructions exist |
| `POST /v1/profiles/:name/trusted-folders` | Body `{ folder }` — add a trusted folder, stored as `~/…` inside home and `~` for home itself (safety refusals for broad/sensitive roots are 400) |
| `GET /v1/folders?path=` | Folder picker: subfolders of `path` (`~` or `~/…`, default `~`) in this device's home as `{ path, parent?, folders: [{ name, path }], truncated }`. Names only; files, hidden folders and credential stores are left out; paths that resolve outside home are 400. Also reachable through a workspace |
| `DELETE /v1/profiles/:name/trusted-folders` | Body `{ folder }` (in the body — folders contain slashes) — `{ removed: boolean }` + fresh profile detail |
| `DELETE /v1/profiles/:name/sensitive-read-grants` | Body `{ grant }` (e.g. `"~/.ssh"`) — stop allowing silent reads of that sensitive root; returns `{ grant }` + fresh profile detail. Grants are added by a `trust` approval answer |
| `GET /v1/profiles/:name/memories?all=&limit=` | Structured memory records; `all=true` includes superseded |
| `DELETE /v1/profiles/:name/memories/:id?mode=forget\|delete` | Exact-by-id: `forget` (default) supersedes the entry (recoverable); `delete` removes it permanently. Returns the fresh active list |
| `POST /v1/profiles/:name/memories/:id/restore` | Make a forgotten or replaced (superseded) entry active again; an active entry with the same conflict key is superseded in its place. Returns `{ restored, memories }` (the fresh active list) |

Memories come from conversations (the model's hidden `memory_save` blocks plus a conservative prompt fallback, in agent runs and chat) and from `/remember` (`POST /v1/profiles/:name/memories` with `{ text }`). `/remember` saves a recognizable fact (name, favorite, single-value preference such as a drink, meeting) with its conflict key, so a new value replaces the old one; other text is kept verbatim as short-term memory.

### Sessions

| Route | Returns |
|---|---|
| `GET /v1/sessions?limit=&profile=&archived=&q=` | Sessions matching the active/archived view and optional case-insensitive title/first-prompt query, with pinned sessions first. Summaries may carry sidebar-only `title?`, `pinned?`, `archived?`, plus the first-user-message `preview?`, and `inUse: true` when a client other than the caller (by `x-marifold-session-owner`) holds the session |
| `POST /v1/sessions/:id/lease` | Reserve or renew a session for this client. The `x-marifold-session-owner` header names the client app (`web`, `terminal`, …; lowercase, up to 32 characters). The service derives the owner as device plus app, where the device is this service (`local`) or, for requests forwarded through the workspace bridge, the bridge-authenticated device. So every browser and tab on this service's Web UI shares the session (on this machine or opening it over the network), as do its terminals, while another app or another workspace device sees it as in use and can take it over. A client's app claim is not an authorization boundary (any token holder can take over); only one process runs work in a session at a time. Reservations expire after 60 seconds without renewal; Web/TUI renew every 15 seconds. A running task keeps its session reserved for the owner that started it until the task ends, even if that client releases or disconnects; a release made meanwhile takes effect when the task ends. Conflicts return 409 `SESSION_BUSY`. A body of `{ "takeover": true }` moves a session held by another client to this one (the owner continuing on another device); the displaced client sees `SESSION_BUSY` at its next renewal, and a task running there keeps running and saves its turn. Local TUI processes share this lease storage with the service |
| `DELETE /v1/sessions/:id/lease` | Release only the caller's reservation, using the same owner header. Clients release on session changes and exit/page close |
| `GET /v1/sessions/:id` | Session detail with all turns. A user turn can be followed by several assistant turns (each a reply from a different profile in a project session). Assistant turns may include `speaker` (the profile that replied, recorded in project sessions; absent means the session's `profileName`) and durable `responseMetrics: { mode, provider, model, deep, startedAt, finishedAt, latencyMs, usage? }`; usage may carry input/output/total/cached/reasoning tokens and estimated USD cost. Embedded display-only images are references (`{ kind: "image", mediaType, ref: { userTurnIndex, attachmentIndex } }`) rather than base64; remote attachments retain `url`. Metrics and images are not replayed into model context. A project session also carries `projectId` and, when a profile holds it, `floor` (who answers a message without a mention; absent means the Lead). 404 `SESSION_NOT_FOUND` |
| `GET /v1/sessions/:id/attachments/:userTurnIndex/:attachmentIndex` | Authenticated binary delivery for one embedded or local-path transcript image, with its stored image content type. `?thumbnail=1` generates a WebP on the host, capped at 480px and 80,000 bytes, for transcript display. The default preserves stored bytes or reads the original local file. Local paths stay server-only; moved/deleted source files return 404. This keeps large base64 payloads out of session JSON |
| `PATCH /v1/sessions/:id` | Update sidebar-only metadata with `{ title?: string \| null, pinned?: boolean, archived?: boolean }`. `null` clears a custom title. Does not change the session id, transcript, model context, or conversation recency. Returns the updated session; 404 `SESSION_NOT_FOUND` |
| `DELETE /v1/sessions/:id` | `{ deleted: boolean }`. Refuses with `AGENT_RUN_INVALID` while a run for that session is active, preventing its final save from recreating deleted history |
| `POST /v1/sessions/:id/truncate` | Low-level destructive operation: body `{ fromUserTurnIndex }` deletes that user turn and everything after it. The Web UI does **not** use this for prompt editing. Returns `{ truncated, removedTurns }`; 404 `SESSION_NOT_FOUND` |

### Projects

A project is a named group of profiles (its roster, led by its **Lead**) whose sessions every roster profile can answer in; see [Projects](projects.md). Project sessions leave the per-profile session lists and are listed by project.

| Route | Returns |
|---|---|
| `GET /v1/projects` | Project summaries by name: `{ id, name, description?, icon?, lead, members, sessionCount, createdAt, updatedAt }`; `members` is the roster in join order; `icon` is `{ mediaType }` when the project has one |
| `POST /v1/projects` → 201 | Body `{ name, lead?, members?, description?, instructions? }`. `lead` defaults to `default.profile`, and the Lead is always on the roster. Names are 1–100 characters, unique ignoring case; every profile must exist |
| `GET /v1/projects/:id` | One project: a summary plus `instructions` and `assetLimitBytes`. 404 `PROJECT_NOT_FOUND` |
| `PATCH /v1/projects/:id` | Body `{ name?, description?: string \| null, instructions?, lead?, assetLimitBytes?: number \| null }`; a new Lead joins the roster; the asset limit is 1 MB to 1 TB, `null` returns to the 100 MB default |
| `DELETE /v1/projects/:id` | `{ sessions }`: its sessions are kept, as ordinary sessions of the profile each started with; its icon and assets are deleted; its artifacts stay in the library, no longer attached to it |
| `POST /v1/projects/:id/members` | Body `{ profile }`: invite a profile to the roster |
| `DELETE /v1/projects/:id/members/:profile` | Dismiss a profile; its earlier replies stay in the transcripts. The Lead cannot be dismissed |
| `GET /v1/projects/:id/sessions?limit=&archived=&q=` | The project's sessions, like `GET /v1/sessions`; each also lists `speakers`, the profiles that have replied in it, first speaker first |
| `GET /v1/projects/:id/icon?thumbnail=1` | The project icon, like a profile avatar (`ETag`, `304`, a 256px `thumbnail`); 404 `ICON_NOT_FOUND` when it has none, so clients draw the folder |
| `PUT /v1/projects/:id/icon` | Body `{ data, mediaType }`: base64 PNG, JPEG, or WebP, up to 2 MB. Returns `{ project }` |
| `DELETE /v1/projects/:id/icon` | Back to the folder. Returns `{ removed, project }` |
| `GET /v1/projects/:id/assets` | `{ assets, usage: { usedBytes, limitBytes } }`, by name. A stored asset is `{ id, kind: 'stored', name, description?, version, size, mediaType, sha256, savedBy?, runIds?, createdAt, updatedAt }` for its latest version; `savedBy` is the profile that saved it, absent when the user did, and `runIds` lists the runs whose outputs became any of its versions. A linked one is `{ id, kind: 'linked', name, description?, deviceId?, path, deviceName?, available, unavailable?, createdAt, updatedAt }`: `deviceId` absent means the host, `deviceName` is the device's current name, and `available` is false while it is offline, has execution disabled, or left the workspace, which `unavailable` says as `offline`, `execution-off` or `removed` |
| `POST /v1/projects/:id/assets` | Body `{ name, data, mediaType, description? }`, base64, so a file of up to about 18 MB fits the 25 MB request limit. A name that exists (ignoring case) gets a new version; 201 with `{ asset, newVersion: true }`, or 200 with `newVersion: false` when the content equals the latest version |
| `POST /v1/projects/:id/assets/from-run` | Body `{ runId, artifactId, name?, description? }`: **Add to assets** for a run output, read from the device that ran it; `name` defaults to the file's name, and the version is credited to the run's profile. Responds like an upload; 400 once the output is gone (outputs are kept for a day) |
| `POST /v1/projects/:id/links` | Body `{ target, name?, description? }` links a file or folder on a workspace device: `@device/~/path`, `@device/` followed by an absolute path (`@office/Volumes/data`), or a bare `~/…` or absolute path on the device sending the request. `name` defaults to the last path part (`home` for `~`) and shares the stored assets' names; one device path is linked once. 201 with `{ asset }` |
| `GET /v1/projects/:id/assets/:assetId/versions` | `{ versions }`, newest first: `{ version, size, mediaType, sha256, savedBy?, runId?, createdAt }` |
| `GET /v1/projects/:id/assets/:assetId/content?version=` | The content (latest by default) as a download (`attachment`, `nosniff`, a sandbox CSP), never rendered on the service's origin |
| `PATCH /v1/projects/:id/assets/:assetId` | Body `{ name?, description?: string \| null }`; names are 1–200 characters without `/` or `\`, unique ignoring case. Returns `{ asset }` |
| `DELETE /v1/projects/:id/assets/:assetId` | Deletes every version (a link only forgets its path); returns the remaining `{ assets, usage }` |
| `POST /v1/sessions/:id/project` | Body `{ projectId }` moves an existing session into a project (its profile joins the roster and holds the floor); `{ projectId: null }` moves it out. Returns `{ project }` (the session's new link, or `null`) |

All project routes are also reachable through a workspace, so a guest device sees the host's projects.

**Stored assets** live on the host as `projects/<id>/assets/<sha256>` beside `sessions.db`. The limit counts each distinct content once across every version and asset; one version is at most 25 MB (saved run outputs; uploads stop at about 18 MB), so a guest can still download it through the workspace bridge. Renaming a profile relabels what it saved.

**Linked assets** stay on their device and count nothing. They have no versions (`versions` is empty) and no content route (400); an upload or save under a linked name is refused (400).

**Who answers** a run in a project session is decided on the host, so every client and device routes alike:

- Profiles are mentioned by name (`@dev_test`), never by display name. Mentions of roster profiles pick the speakers, in mention order. A mention of an existing profile off the roster fails with `PROJECT_MEMBER_REQUIRED`. Any other mention is left for [execution-device routing](#execution-device-mentions), which reads the text without the profile mentions: `@painter on @office …` means painter answers, executing on office.
- No profile mention: the floor (the profile last addressed alone), else the Lead. One mention gives that profile the floor; several give it back to the Lead. Regenerating an earlier message leaves the floor alone.
- Each speaker answers as its own run (below), with the project's block placed before the request's `instructions`: who it is, the roster with the Lead marked, and the project instructions.
- Each speaker's run also gets the project's asset manifest (names, types, sizes, versions, descriptions; never content), read as that run starts, so a later speaker sees what an earlier one saved, and the tools `list_assets`, `read_asset` and `save_asset`. Saving needs no approval unless the profile denies writes. `save_asset` takes a file from the run's output folder, wherever the run executes, or text. Linked assets are listed with where to read them: with the run's own file tools when it executes on their device, which may then read them without asking (sensitive folders and marifold state excepted), or by `delegate_device` to that device. A run that `delegate_device` starts carries the project too.

### Artifacts

The artifact library holds pages and documents profiles make for the user (see [Artifacts](artifacts.md)): one library per service, beside `sessions.db` in `artifacts/`. An artifact is a bundle of files with an entry file (`.html` or `.md`), immutable versions, and an optional folder.

| Route | Returns |
|---|---|
| `GET /v1/artifacts?folder=&projectId=&sessionId=&q=&unread=&deleted=&limit=&offset=` | `{ artifacts, usage: { usedBytes, limitBytes } }`, most recently updated first (Recently deleted: most recently deleted). A summary is `{ id, title, description?, kind: 'html' \| 'markdown', folderId?, projectId?, currentVersion, createdBy?, sessionId?, runId?, sourceOutput?, seen, deletedAt?, createdAt, updatedAt }`; `sourceOutput` is the run output it came from (the file Save as artifact read, or the entry file of a profile's save). `folder` is a folder id or `unfiled`; `q` matches titles; `deleted=true` lists Recently deleted (kept 30 days) instead |
| `POST /v1/artifacts` → 201 | Body `{ runId, artifactId, title?, folderId? }`: **Save as artifact** for one `.html` or `.md` run output, read from the device that ran it and credited to the run's profile, session, and project. Returns `{ artifact }`; when the output already became an artifact that is not deleted (by this route, or as the entry file of a profile's save in the same run), 200 with that artifact instead of a copy |
| `GET /v1/artifacts/:id` | `{ artifact }`: a summary plus `entry`, the current version's `files` (`{ path, size, mediaType }`), and `versions` (`{ version, entry, fileCount, size, createdBy?, runId?, note?, createdAt }`, oldest first). 404 `ARTIFACT_NOT_FOUND` |
| `PATCH /v1/artifacts/:id` | Body `{ title?, description?: string \| null, folderId?: string \| null, seen? }`. Returns `{ artifact }` |
| `DELETE /v1/artifacts/:id?permanent=` | Moves it to Recently deleted; `permanent=true` removes it and every version for good |
| `POST /v1/artifacts/:id/undelete` | Back from Recently deleted, into its folder if that still exists. Returns `{ artifact }` |
| `POST /v1/artifacts/:id/restore` | Body `{ version }`: copies that version as the newest. Returns `{ artifact }` |
| `POST /v1/artifacts/:id/view` | Body `{ version? }` (the current one by default) → `{ path, entryPath, expiresAt, version, entry, kind }`: a view ticket. Opening the current version marks the artifact read |
| `GET /v1/artifact-views/<ticket>/<file>` | One file of the ticket's version, for a sandboxed frame (below) |
| `GET /v1/artifact-folders` | `{ folders, counts: { all, unread, unfiled, deleted } }`; a folder is `{ id, name, sortOrder, keepLatest?, count, unread }` |
| `POST /v1/artifact-folders` → 201 | Body `{ name }`; names are unique ignoring case. Returns `{ folder }` |
| `PATCH /v1/artifact-folders/:id` | Body `{ name?, sortOrder?, keepLatest?: number \| null }`. Returns `{ folder }` |
| `DELETE /v1/artifact-folders/:id` | Its artifacts become Unfiled |

**View tickets** are capabilities: a 48-hex-digit ticket serves one version's files under `/v1/artifact-views/<ticket>/`, stays alive while used (1 hour idle, 12 hours at most), and then answers 410 `VIEW_EXPIRED`. These paths alone skip the origin allowlist and the bearer token, because a sandboxed frame sends `Origin: null` and no credentials; the private-network and Host checks still apply, and only normalized paths of a live ticket qualify. Every file is served with `nosniff`, `Access-Control-Allow-Origin: *`, and a CSP that sandboxes it with `allow-scripts allow-popups allow-popups-to-escape-sandbox` (never `allow-same-origin`) and limits scripts, styles, images, fonts, media, `fetch`, and workers to the ticket's own prefix plus inline code and `data:`/`blob:` URLs: no CDN, no remote image, no other route of the service.

**Profiles** get `list_artifacts`, `read_artifact`, and `save_artifact` in top-level Web and remote TUI runs. They see the session's artifacts, the project's when the session belongs to one, and those the message names: `@[Title]` in the text, or ids in `POST /v1/runs` `artifactIds` (at most 20, the composer's picked chips). `save_artifact` takes a folder of the run's output folder (`dir`, all its files) or listed `files`, wherever the run executes, and needs no approval. It creates an artifact only when the user's message asks for one (it mentions "artifact", or names or picks one); otherwise it only saves new versions of artifacts in scope, and a page the profile was asked to make stays a run output. A save emits the `artifact_saved` event.

**Through a workspace**, every artifact and folder route is forwarded to the host. `POST …/view` is re-issued by the guest: the guest returns its own ticket, serves the files to its browser under the CSP built for its own origin, and fetches each from the host's ticket through the bridge (one file per request, so a file of up to the 25 MB version limit fits the bridge's transfer limit).

### Chat

**`POST /v1/ask`** — one-shot request/response.

```json
{ "prompt": "Hello", "profile": "default", "provider": "ollama", "model": "gemma4:e4b",
  "sessionId": "abc", "memories": false, "deep": false,
  "originalImages": false,
  "images": [{ "data": "<base64>", "mediaType": "image/png" }, { "url": "https://..." }] }
```

Only `prompt` is required. Returns `{ response: { ok, text, settings, latencyMs?, session? } }`.

**`POST /v1/chat/stream`** — same body; SSE response (see conventions above). Pass `sessionId` to continue a conversation; sessions are created on demand. To regenerate a historical exchange, also pass `replaceUserTurnIndex` (zero based among persisted user turns). The model receives only the earlier prefix; the selected user/assistant pair is replaced in place and later turns remain. `instructions` supplies request-scoped authoritative guidance. `userTurn` may carry a different display/persistence value than the model-facing `prompt`; direct skill runs use it to retain the original `$skill …` invocation. With `isolated: true`, a chat turn does not replay the session to the model, but its clean user/assistant pair is still appended to that durable session. `profileContext: false` omits the profile's unified instructions (or legacy fallback) while retaining request-scoped instructions and marifold's minimal runtime framing. App routes set this server-side from the definition; ordinary clients should not use it as a way to bypass profile policy accidentally. Session reads, edits, and new requests reject a different active owner. The transport generates a separate owner identifier per page/terminal; it is not stored in browser history or shared across tabs.

Embedded/URL image sources are retained beside their user turn so clients can restore transcript thumbnails after navigation or reload. Local file uploads retain only their original paths on the host; paths are never exposed through this API. Missing local files return 404 from the image route. Successful session-backed chat and agent responses also retain content-free completion metrics beside the exchange. Editing replaces that exchange's metrics, while truncation/deletion removes the matching companion rows.

### Skill invocation

**`GET /v1/skills?profile=`** returns the effective skill hints used by `$` autocomplete. The merged list includes protected built-ins plus user-managed skills after profile-over-global shadowing. Built-in names are reserved and cannot be replaced through mutable skill directories.

**`POST /v1/skills/resolve`** resolves one direct invocation before chat or agent execution.

```json
{ "profile": "default", "invocation": "$make-grok-imagine-prompt \"summer morning\"" }
```

The response contains `{ invocation: { name, userTurn, prompt, instructions, mode?, missing, usage } }`. `prompt` is model-facing while `userTurn` is the original transcript text. `instructions` contains the expanded selected skill body and its exact bundled-file location; clients must not ask the model to search for the skill. Unknown skills return 404 `SKILL_NOT_FOUND`; invalid invocations return 400 `SKILL_INVALID`. A non-empty `missing` list means the client must collect the required variables before starting a run. `$skill-installer` and `$skill-creator` resolve with `mode: "agent"`; their mutations run through the same per-run approval stream as other write tools. They default to the global Skill catalog; `--profile <name>` selects one existing profile's profile-only catalog.

### Apps

App definitions stay on the service host. Clients receive normalized JSON and submit typed values only:

| Route | Returns |
|---|---|
| `GET /v1/apps` | `{ apps: SkillAppDefinition[], invalidApps: [{ name, code, message }] }`. `apps` is sorted by display title; a bundle that fails to compile or validate (including a renamed or removed profile Skill) appears only in `invalidApps`, sorted by folder name, with its exact error, so one bad bundle never breaks the catalog. Static host permission paths are omitted |
| `GET /v1/apps/:name` | `{ app: SkillAppDefinition }` with host permission paths omitted; 404 `APP_NOT_FOUND` |
| `POST /v1/apps/:name/instances` | Create ephemeral state for a `marifold.skillapp.v1` or `.v2` definition |
| `GET /v1/app-instances/:id` | Read the complete instance snapshot, including the service-owned execution state |
| `PATCH /v1/app-instances/:id/state` | Update editable state and run matching declarative triggers |
| `PUT /v1/app-instances/:id/attachments/:state` | Replace one declared attachment slot. Body: `{ attachments: [{ kind, name, mediaType, size, data, inspectionText? }] }`; `data` is base64, snapshots return metadata only |
| `POST /v1/app-instances/:id/executions` | Start one button-bound operation and return at once. Body: `{ operation, values? }`; `values` are editable states applied (and validated like a state update; the automatic triggers they owe run after the execution ends) before the run reads them |
| `POST /v1/app-instances/:id/operations/:operation` | Blocking compatibility form: an ordinary operation answers when its execution finishes (`superseded` when cancelled); an interactive one returns `running`. Since v0.85 a run is exclusive like an interactive one (state updates and a second run are refused while it runs instead of superseding it), and a runtime failure comes back as `completed` with an error result rather than an HTTP error |
| `POST /v1/app-instances/:id/executions/:executionId/input` | Answer the current single/multiple question request with a normalized `UserInputSubmission` |
| `POST /v1/app-instances/:id/executions/:executionId/approval` | Answer the current approval with `{ action: "once" | "deny" }` |
| `POST /v1/app-instances/:id/executions/:executionId/cancel` | Abort the active execution |
| `DELETE /v1/app-instances/:id` | Cancel work and release an instance |

For both schemas, the server loads and statically compiles `<apps_dir>/<name>/skillapp.ts`; it never imports or executes the TypeScript. v1 definitions remain profile-free. v2 definitions may name a configured profile and one of its effective profile/global Skills. Profile documents and the selected Skill bundle stay server-owned and never cross this API as raw source or host paths. A v2 definition may declare static read-only `FileAccess`/`FolderAccess` capabilities. They are resolved and enforced only on the service host and never serialized to clients. Attachment bytes likewise remain in ephemeral service-owned instance state and are staged into the selected Agent operation's read-only run workspace. A v2 operation may expose `skillState` plus a static `skillOptions` allowlist; the bound `Select` values must match that list, and state updates cannot select an undeclared Skill. Every button-started operation runs as one exclusive execution: starting it returns `status: "running"`, and `instance.execution` moves from `running` to `completed`, `failed`, or `cancelled`. An operation with `interactive: true` instead names one fixed profile Agent Skill, cannot have an automatic trigger, and may also pause in `waiting_for_input` or `waiting_for_approval`. Only one execution may own an instance at a time, so state, attachment, and operation mutations fail while it is active; a late result from a cancelled execution is discarded. Question and approval payloads reuse the same renderer-neutral contracts as live Agent runs. An instance begins with the declared `State(...)` values. A state update body is:

```json
{ "values": { "source": "早上好", "targetLanguage": "English" } }
```

The mutation response has `status: "idle" | "running" | "completed" | "superseded"`, a complete instance/state snapshot, optional `operation` and `reason` fields, and an optional normalized Skill result:

```json
{
  "ok": true,
  "status": "completed",
  "operation": "translate",
  "instance": {
    "id": "app_...",
    "appName": "translator",
    "state": {
      "source": "早上好",
      "targetLanguage": "English",
      "result": "Good morning"
    }
  },
  "result": {
    "status": "ok",
    "data": { "text": "Good morning" },
    "meta": {
      "engine": "ollama",
      "model": "maternion/hy-mt2:1.8b",
      "durationMs": 830
    }
  }
}
```

The operation resolves only `<app>/skills/<name>/SKILL.md` and uses the definition's model directly. It loads no profile, memory, history, transcript, or tools. Output states are server-owned. Debounced triggers use latest-wins concurrency, cancelling older work and preventing stale state writes; they return their result in the state-update response rather than as an execution, and a button start cancels a pending trigger run of the same operation. Required, default-less Skill variables identify operation inputs that must be non-empty. When inputs or attachments change, the server preserves an existing output and lists its state name in `instance.staleOutputs` until a successful rerun replaces it. If a required input becomes empty, the server cancels that operation and returns `status: "idle"` with `reason: "missing_required_input"`; it does not return an App error. Invalid definitions or values return 400 `APP_INVALID`; the complete schema and example are in [docs/app.md](app.md).

### Agent runs (live layer)

An agent run executes a multi-step objective with tools (file read/write, shell, web search, profile delegation) under the profile's approval policy. The run itself is ephemeral in-service state; its durable record is a task (`run.taskId` → `GET /v1/tasks/:taskId`). Live diagnostics retain up to 50 finished runs for 24 hours. Completed records with generated files are also stored separately for durable downloads, including child-run provenance.

**`POST /v1/runs` → 201**

```json
{ "objective": "Summarize ~/notes into notes.md",
  "userTurn": "$summarize ~/notes",
  "profile": "default", "provider": "ollama", "model": "gemma4:e4b",
  "sessionId": "abc", "replaceUserTurnIndex": 1,
  "cwd": "/Users/me/project", "trustedFolders": ["~/tempfiles"], "deep": false,
  "originalImages": false,
  "images": [{ "data": "<base64>", "mediaType": "image/png" }, { "url": "https://..." }],
  "files": [{ "name": "v23.xlsx",
              "mediaType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "data": "<base64>",
              "inspectionText": "Sheet: Budget\nA1: Revenue" }],
  "instructions": ["Write in English."], "maxIterations": 20,
  "forcePlan": false, "lean": false }
```

Only `objective` is required. `images` follow the same shape as chat/ask (base64 `{data, mediaType}` or URL; exactly one of `data`/`url` per entry) and are staged in an agent run's attachment manifest. The model calls `inspect_attachment` when it needs an image; the selected image then remains available through later tool iterations in that run, while earlier and uninspected iterations consume no image input tokens. The service accepts JSON bodies up to 25 MiB to make room for base64 payloads. Returns the **RunRecord**:

`files` contains original file bytes for agent tools, limited to 16 MiB aggregate with local/embedded images. Files are name-sanitized and staged read-only under the private run's `input/` directory. Optional `inspectionText` is a bounded (256 KiB) client-supplied readable view for formats such as DOCX/XLSX/PPTX. The model receives an opaque attachment manifest. `inspect_attachment` returns metadata, the authoritative run-scoped path, capabilities, and at most an 8k-character preview; `read_attachment` returns at most 20k characters from a selected offset and `search_attachment` returns at most 20 literal line matches. Complete-file transformations use local tools against the read-only path and write to `$MARIFOLD_OUTPUT_DIR`. The full document never needs to enter model context.

For a resolved skill, `objective` carries the model-facing prompt, `instructions` carries the resolved body, and `userTurn` carries the original `$skill …` text stored in the transcript. Skill agent runs set `lean: true`, so they skip the optional planning pass and verbose agent framing and do not receive prior session turns.

With `sessionId`, optional `replaceUserTurnIndex` regenerates that historical exchange using only its earlier prefix as context, then replaces it in place; later exchanges retain their original order.

**Project sessions.** A run on a session in a project follows [who answers](#projects). `projectId` starts a new session in that project (an existing session must be moved there first; another project's session is refused). Each speaker is one run, one after another on the session: the first saves the message (or replaces it, with `replaceUserTurnIndex`), and the others reply to it, seeing the earlier replies. The `201` returns the first speaker's run; when it ends, its stream emits `handoff` with the next speaker's run id just before `done`. Every speaker's RunRecord carries `projectTurn: { id, projectId, speakers, index }`. A failed speaker does not stop the others; cancelling any speaker stops the turn, as does a regenerated message whose first answer did not complete. The turn keeps its session reserved from the first speaker to the last: a client's release takes effect after the last, and after a takeover the remaining speakers run for the new owner. `provider`, `model`, `deep` and `instructions` apply only to the speaker named by `profile`. A skill (`lean`) was resolved for one profile, so it must route to exactly that profile. A new session's `profileName` is its first speaker.

Local and base64 images are decoded and validated in core, limited to four and 16 MiB aggregate source bytes, MIME-corrected, and optimized before the provider request. URL images remain remote references. Set `originalImages: true` for a single request to preserve supported JPEG/PNG/WebP/GIF encoded bytes; validation and safety limits still apply. The TUI/Web UI expose this as `/attach-original <prompt>`.

```json
{ "ok": true, "run": {
  "id": "run_20260704151200_ab12cd34", "objective": "...", "profile": "default",
  "status": "running", "sessionId": "abc",
  "createdAt": "2026-07-04T15:12:00.000Z",
  "eventCount": 0, "pendingApprovals": [], "pendingUserInputs": [] } }
```

`status` is `running | blocked | completed | failed | cancelled`. Unset fields are omitted, not null: `taskId` appears once the first event lands, and `finishedAt` / `summary` / `usage` arrive with the terminal `done`. `cwd` may be `~/…`, resolved in the execution device's home (a missing or protected folder falls back to the run's work folder). `trustedFolders` adds session-only trusted folders: `~/…` entries only, validated like profile folders; others are dropped. **Trust model:** `cwd`, configured in-home trusted folders, and the private run directories form the shell capability set. On macOS, shell network is denied and all other host writes remain blocked even after approval. External paths always require one-time approval; global/system runtime writes are refused. Auth + loopback is still an important access boundary — give tokens only to clients you'd let run the agent within those capabilities.

| Route | Returns |
|---|---|
| `GET /v1/runs?sessionId=` | Without a filter: live + recently finished RunRecords. With `sessionId`: that session's retained runs plus durable completed records with generated files. Newest first |
| `GET /v1/runs/:id` | One live or retained artifact RunRecord (poll `pendingUserInputs` / `pendingApprovals` for live runs if not using SSE) |
| `GET /v1/runs/:id/events` | Resumable SSE of AgentEvents (below). An archived artifact run returns only its terminal `done` event when the cursor is behind |
| `GET /v1/runs/:id/artifacts` | Retained file metadata with a fresh optional `available` flag. `false` means the output file is missing; absence means its device could not be checked. Missing files remain in this list |
| `GET /v1/runs/:id/artifacts/:artifactId` | Authenticated download for one regular file emitted from the run output directory, including after live diagnostics expire. Returns `ARTIFACT_NOT_FOUND` for a missing file or unknown artifact ID |
| `GET /v1/runs/:id/artifacts/:artifactId/preview` | Authenticated, source-generated WebP thumbnail for PNG/JPEG/WebP outputs, up to 480 pixels on the long edge and 80,000 bytes; `?variant=viewer` returns a larger WebP capped at 1,000,000 bytes; rejects oversized or unsupported inputs |
| `POST /v1/runs/:id/artifacts/:artifactId/access` `{ "purpose": "download" }` | Authenticated creation of a five-minute single-file URL. Returns `{ ok, path, expiresAt }`; `purpose: "image"` serves the compressed viewer variant, never the original |
| `GET /v1/downloads/:ticket` | Streams one file with Content-Length and the issued attachment/inline disposition. Ticket replaces bearer authentication for this URL only; network, Host, and Origin restrictions still apply |
| `POST /v1/runs/:id/inputs/:requestId` | Submit every answer for one clarification checkpoint (below) |
| `POST /v1/runs/:id/approvals/:requestId` | Answer an approval (below) |
| `POST /v1/runs/:id/steer` `{ "text": "..." }` → 202 `{ queued, id }` | Queue mid-run guidance; applied before the next model turn, echoed as a `steering` event |
| `DELETE /v1/runs/:id/steer/:steeringId` → `{ withdrawn }` | Take back queued guidance the run has not read; `withdrawn: false` once it has, or after the run ended |
| `POST /v1/runs/:id/cancel` → 202 | Idempotent; returns current `status`. Unblocks a pending clarification or approval immediately; the run finishes `cancelled` |

Web clients treat the `artifact` event as authoritative. A model-authored `sandbox:` Markdown target is only a presentation hint: it may resolve to an exact filename in the same run's artifact list, then download by opaque ID. Clients must never fetch or navigate directly to the host path in that target.

The Web UI renders file cards after the final answer. Transcript images use half the message-content width, preserve aspect ratio, and open a compressed viewer. Web previews use the authenticated preview endpoint and keep compressed Blobs in a browser-memory cache (16 MiB / 32 entries per API client), sharing in-flight requests. Reopening a viewer or revisiting a session reuses those bytes. Server, token, and workspace changes create a separate client/cache; reloading the page clears the cache. Run IDs, artifact IDs, sizes, media types and preview variants identify cache entries. Same-size external file edits require a page reload. Object URLs are revoked when the image consumer closes.

Work details do not contain download controls. Clicking Download creates an access URL with authenticated POST, then navigates to it so the browser owns download progress, cancellation, and the save location. No full-file Blob is buffered by the page. Tickets are bounded in memory, expire five minutes after issuance, and are cleared on service restart; expiration does not delete the file or its transcript card. Clicking again requests a fresh ticket. Transfers already started can finish after ticket expiry. Range resumption is not currently provided. Ticket responses and file bytes are marked `no-store`; URLs contain no service token.

For a paired workspace, POST to the workspace-prefixed artifact access route on the connected guest service. The returned `path` is relative to that service root, not its workspace API prefix. The guest issues the ticket locally and streams bounded reads from the source device through the bridge, rechecking membership. Both image variants are generated lazily on the output device before transport. The viewer starts at a maximum 2048-pixel long edge, reducing quality and then resolution as necessary to meet its 1,000,000-byte ceiling. Originals are fetched only for downloads. Source caches are bounded to 32 MiB / 256 variants, keyed by file identity and modification metadata, with at most four concurrent encodes. Old sources that ignore the variant field return their existing thumbnail.

An optional [experimental WebRTC download transport](workspaces.md#experimental-direct-file-downloads) can replace bridge file bytes while retaining authenticated bridge signaling. Remote download responses expose `X-Marifold-Transfer: webrtc` or `bridge`; bridge responses also expose `X-Marifold-Direct-Fallback: disabled` or `unavailable`. Local disk downloads and image variants do not use this experiment.

#### The AgentEvent stream

One example of every variant is checked in as [`docs/api/agent-events.json`](api/agent-events.json); clients in other languages should decode it in their tests (see [Compatibility](#compatibility)).

Each SSE frame's `event:` name equals `data.type`. The union (verbatim from core — the same contract the TUI renders):

```jsonc
{ "type": "status",  "taskId": "task_x", "status": "running" }            // first event; also on terminal transitions
{ "type": "plan",    "taskId": "task_x", "plan": [{ "id": "s1", "text": "...", "status": "pending", ... }] }
{ "type": "step",    "taskId": "task_x", "stepId": "s1", "text": "...", "status": "completed" }
{ "type": "reasoning", "summary": "safe provider reasoning summary" }
{ "type": "text",    "text": "checking the referenced files", "phase": "progress" }
{ "type": "text",    "text": "the completed answer", "phase": "final" }
{ "type": "steering","taskId": "task_x", "text": "user guidance just applied" }
{ "type": "tool_request",  "call": { "id": "call_0", "tool": "write_file", "kind": "write",
                                      "input": { "path": "...", "content": "..." },
                                      "summary": "write 12B to /tmp/x" } }
{ "type": "approval_request", "request": { "id": "call_0", "tool": "write_file", "kind": "write",
                                            "summary": "write 12B to /tmp/x", "input": { },
                                            "escalated": true, "escalationReason": "outside the working directory",
                                            "escalatedPath": "/tmp/x", "persistable": false } }
{ "type": "approval_decision", "requestId": "call_0", "approved": true, "source": "user", "reason": "..." }
{ "type": "user_input_request", "request": { "id": "call_1", "questions": [
  { "id": "style", "header": "Visual style", "question": "What style do you prefer?",
    "multiple": true,
    "options": [{ "id": "apple", "label": "Apple", "description": "Quiet and restrained" },
                { "id": "material", "label": "Material" }] }] } }
{ "type": "user_input_response", "response": { "requestId": "call_1",
  "answers": [{ "questionId": "style", "optionIds": ["apple", "material"],
                "value": "Apple, Material" }] } }
{ "type": "tool_progress", "callId": "call_0", "text": "Preparing the agent computer image…" }  // why a running tool has not started
{ "type": "tool_result", "callId": "call_0", "tool": "write_file", "summary": "wrote 12B to /tmp/x", "isError": false }
{ "type": "artifact", "artifact": { "id": "8d1f...", "name": "report.xlsx",
  "mediaType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "size": 18432 } }
{ "type": "artifact_saved", "artifact": { "id": "k3m7q2x9ab", "title": "AI News",
  "kind": "html", "version": 2 } }                                       // a save into the artifact library (`artifact` is a run output)
{ "type": "error", "code": "...", "message": "..." }
{ "type": "compaction", "status": "completed", "summarizedTurns": 6 }   // after the turn is saved, before done; also running | skipped | failed (+ message)
{ "type": "handoff", "runId": "run_2", "profile": "painter" }            // project turns: the next speaker's run, just before done
{ "type": "done",  "taskId": "task_x", "status": "completed", "summary": "...",
  "usage": { "inputTokens": 900, "contextTokens": 600, "outputTokens": 120, "totalTokens": 1020,
             "cachedInputTokens": 0, "reasoningTokens": 80,
             "estimatedCostUSD": 0.001 } }                               // always the last event
```

`usage.inputTokens` sums every model call in the run (what is billed); `contextTokens` is the largest single call's input, i.e. how full the context got. Clients show `contextTokens` against the profile's context budget.

Tool `kind` is `read | write | shell | network | delegate | interaction`; the last value identifies `ask_user` and is not approval-controlled. Render unknown event types as no-ops — the union may grow within v1. A `text.phase` of `progress` identifies model commentary emitted before a tool call; `final` identifies the completed answer. Treat an omitted phase as `final` for compatibility with older streams. `reasoning.summary` is provider-designated safe summary text. Clients may show it as secondary progress, but must not expect or request a provider's opaque reasoning continuation payload; that remains inside the model transport.

#### The clarification sequence

`ask_user` is optional model behavior, not a mandatory stage of every run. The agent instructions reserve it for essential missing information that could materially change the result; otherwise the model should proceed with a reasonable assumption. A request contains one to three questions, each with two to four suggested options. Clients should also offer a free-text custom answer. Questions are single-select by default; `multiple: true` means the choices may be combined and clients should render checkboxes.

1. The stream emits `user_input_request`; the run blocks and the same request appears in `RunRecord.pendingUserInputs`.
2. The client collects one complete answer object for every question, then sends one request:

   ```json
   { "answers": [
     { "questionId": "style", "optionIds": ["apple", "material"] },
     { "questionId": "notes", "customText": "Use a warm gray background" }
   ] }
   ```

   to `POST /v1/runs/:id/inputs/:requestId`. Single-select questions use `optionId`; multi-select questions use `optionIds` and may also include `customText`. Option ids and question ids are checked against the pending request; missing, duplicate, or forged answers return `400 AGENT_TOOL_INVALID` without clearing the prompt. A valid answer returns `{ ok, requestId, accepted: true }`. Unknown, expired, or already answered requests return `404 USER_INPUT_NOT_FOUND`.
3. The stream emits `user_input_response`, followed by the successful `ask_user` `tool_result`, and the model continues the same run. The response event contains normalized display values so all attached clients converge.

The default live-run wait is 30 minutes. Cancellation resolves it immediately. Unattended runs and clients without a `UserInputHandler` do not wait: the tool returns an unavailable result to the model so it can make a reasonable assumption or report that the missing detail is required. Clarification answers never grant permissions; effectful calls still pass through the approval policy.

#### The approval sequence

1. The stream emits `approval_request`; the run **blocks**. The request also appears in the RunRecord's `pendingApprovals` (for polling clients).
2. The client answers within 5 minutes. Otherwise the run stops (status `failed`, an `error` event saying which approval went unanswered) instead of letting the model look for another route:

   `POST /v1/runs/:id/approvals/:requestId` with `{ "action": "..." }`
   - `once` — approve this call only.
   - `run` — only when the request carries `runGrant` (`{ folder, access }`): approve and allow file calls under that folder for the rest of this run, without persisting anything. A `write` grant also covers reads; a `read` grant never covers writes. The tool offers `runGrant` only for in-home folders other than home itself, never for sensitive or Marifold state, shell, or sudo, and it works for guest-device calls that cannot be trusted persistently. A grant answered for a delegated child stays with the child. Otherwise `400 AGENT_RUN_INVALID`.
   - `always` — when `request.persistable !== false`, approve and persist "always allow `<kind>`" to the profile (future runs inherit it); later same-kind calls in this run stop asking.
   - `trust` — only when the request is persistable and either carries `sensitiveGrant` (a read of a credential store or other sensitive root, e.g. `"~/.ssh"`: approve and persist that root in the profile's `agent.sensitive_read_grants`; later reads of it in this run and future runs stop asking) or has an `escalatedPath` with a trustable folder (approve and persist that folder as trusted). Otherwise `400 AGENT_RUN_INVALID`.
   - `deny` — reject; the model sees an error tool result and continues.

   Returns `{ ok, requestId, approved }`. Unknown/expired/already answered → `404 APPROVAL_NOT_FOUND`.
3. The stream emits `approval_decision` (`source: "user"`), so every attached client converges — then `tool_result`.

UX note for approval dialogs: mirror the TUI/Telegram wording — **Allow once** (safe default) / **Allow folder for this run** (when `runGrant` is present; show its folder) / **Always allow \<kind\>**, **Always allow reading \<sensitiveGrant\>**, or **Trust folder** (when `escalatedPath` is present and `persistable !== false`) / **Deny**. Ordinary file-tool work inside home never reaches this dialog (it is approved by policy unless writes are denied).

### Tasks (durable layer)

Task state is the persistent record of agent work (and generic task tracking): objective, status, plan, events, summary, next action, tags. Agent runs tag their tasks `agent` (+ `service` via runs, `scheduled` via schedules).

| Route | Notes |
|---|---|
| `POST /v1/tasks` → 201 | `{ objective, title?, profile?, sessionId?, status?, summary?, nextAction?, tags?, plan? }` |
| `GET /v1/tasks?status=&limit=` | Summaries, newest first |
| `GET /v1/tasks/:id` | Full task (plan + events) |
| `PATCH /v1/tasks/:id` | Update status/summary/nextAction/plan/... |
| `POST /v1/tasks/:id/events` | Append `{ kind: progress\|decision\|observation\|blocker\|verification\|note, message, stepId?, metadata? }` |
| `DELETE /v1/tasks/:id` | `{ deleted: true }` |

The generic task-event kind `verification` is reserved for explicit evidence attached by task or future Workflow producers. Current `AgentRunner` executions perform checks through ordinary tools and do not emit a separate model self-grade.

### Schedules (read-only)

| Route | Notes |
|---|---|
| `GET /v1/schedules` | Cron schedules for unattended agent runs |
| `GET /v1/schedules/:id` | One schedule; 404 `SCHEDULE_NOT_FOUND` |

Managed via `marifold schedule ...`; schedules fire only while the service runs.

### Agent computer (device-local)

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/agent-computer` | Docker detection, settings (`proxy`, `baseImage`, and the `upstream` the containers use), image, egress, and the computer state (`running`, `stopped`, `missing`, `creating`, `failed` with `error`) |
| PUT | `/v1/agent-computer/settings` | `{proxy?, baseImage?}`; a field left out keeps its value and an empty string clears it. A proxy must be `http://host:port`; changing it recreates the egress container |
| POST | `/v1/agent-computer/computer` | `{rebuildImage?}`; returns 202 and creates or rebuilds in the background (poll `GET`). Home folders are kept |
| DELETE | `/v1/agent-computer/computer` | Removes the computer with its accounts, `/home` volume, egress, and network |
| PUT | `/v1/agent-computer/profiles/:profile` | `{access}`; `true` creates the profile's account when missing, `false` keeps the account. Not for `default` |
| DELETE | `/v1/agent-computer/profiles/:profile` | Removes the profile's account and home folder. Not for `default` |
| DELETE | `/v1/agent-computer` | Removes every container, network, and image this configuration created |

Never forwarded through a workspace bridge. See `docs/agent-computer.md`.

### Telegram channel (device-local)

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/channels/telegram` | `{telegram: {configured, enabled, profile, allowlist, proxy?, token, state, bridge?}}`. `token` says only where the bot token comes from: `{source: "config"}`, `{source: "env", env, set}`, or `{source: "missing"}`. `state` is `polling`, `restarting` (waiting for the reply in progress), `off`, `no-token`, or `not-configured`. `bridge` (while running) has `polling`, `busy`, `botUsername?`, `lastPollAt?`, `pollError? {message, since}`, and `ignoredSenders` (the last 10 non-allowlisted senders: `id`, `name?`, `username?`, `at`) |
| PATCH | `/v1/channels/telegram` | `{enabled?, profile?, allowlist?, proxy?, botToken?}`; creates `[channel.telegram]` when missing. `botToken` is write-only and replaces `bot_token_env`; `proxy: ""` clears it (http/https URLs only); the profile must exist. Profile, allowlist and proxy apply to the running bot at once; a new token or `enabled` change restarts it, after the reply in progress. Unknown fields are refused with 400 |
| POST | `/v1/channels/telegram/test` | `{userId?}` (an allowlisted id, default the first); sends a fixed test message. 400 when the user is not allowlisted or the bot is not running; 502 `CHANNEL_ERROR` with Telegram's reason when it refuses ("chat not found" means that user has not sent `/start`) |

Responses and errors never contain the bot token. Never forwarded through a workspace bridge.

## Client recipes

Follow a run with fetch-based SSE (header auth, manual resume):

```js
const res = await fetch(`${base}/v1/runs/${id}/events`, {
  headers: { authorization: `Bearer ${token}`, 'last-event-id': String(lastSeq) },
});
for await (const frame of parseSse(res.body)) {
  lastSeq = frame.id ?? lastSeq;
  render(frame.data);            // frame.data.type discriminates
}
```

Or with native `EventSource` (query-param auth, auto-resume):

```js
const es = new EventSource(`${base}/v1/runs/${id}/events?access_token=${token}`);
es.addEventListener('approval_request', e => showDialog(JSON.parse(e.data).request));
es.addEventListener('done', () => es.close());   // the server also ends the stream
```

## Device-hosted workspace API

Workspace management is local to the service receiving the request. The service's normal bearer/private-network rules apply. Pairing and relay messages are separate from the local HTTP API; see [workspaces](workspaces.md) for identity and recovery.

| Method | Path | Body / result |
| --- | --- | --- |
| GET | `/v1/workspaces` | Public summaries and `defaultId`; no private keys; `proxy` without credentials |
| POST | `/v1/workspaces` | `{name, bridgeUrl, registrationToken?, proxy?}` → workspace + invitation; the token may be omitted for the bridge this device deployed (`savedBridgeUrl` in the list response, never the token) |
| POST | `/v1/workspaces/join` | `{bridgeUrl, invitation, executor?, proxy?}` → paired workspace; re-pairing keeps the saved proxy when `proxy` is omitted |
| PUT | `/v1/workspaces/default` | `{id}`; `local` or saved workspace ID/name |
| PUT | `/v1/workspaces/:id/executor` | `{enabled}`; local guest opt-in/out |
| PUT | `/v1/workspaces/:id/proxy` | `{proxy}`: an `http(s)://` proxy URL for this device's bridge connection, or `null` for direct; reconnects at once |
| DELETE | `/v1/workspaces/:id` | Stop sharing/disconnect; preserve local application data |
| POST | `/v1/workspaces/:id/manage/:operation` | `rename` (`{name}`), `invite` (`{access?: "executor"}` for an executor-only device), `devices`, `revoke` (`{deviceId}`) |
| * | `/v1/workspaces/:id/api/v1/...` | Allowlisted host application operations |
| GET | `/v1/changes` | Process generation + change revision for refreshing shared views |

Workspace application requests use `Idempotency-Key` for mutations. They expose the existing application contract under the workspace prefix, including run SSE and chunked artifacts. The relay cannot select another workspace through that facade. Host-local service/path settings, raw credentials and nested workspace management are unavailable there. `WORKSPACE_OFFLINE` is HTTP 503. Event following reconnects from `Last-Event-ID`; it never starts a replacement run.

`POST /v1/runs` additionally accepts `workspaceId`, `executionDeviceId` (ID or `host`) and `toolMode`. Workspace provenance supplies the actual origin and overrides client workspace claims. Returned run records contain `execution` with `workspaceId`, `originDeviceId`, `executionDeviceId`; child runs also have `parentRunId`. These internal fields cannot be supplied in public run JSON. Skills default to the host. An incompatible explicit target is rejected.

Child approvals/clarifications are answerable from the parent run. Remote execution accepts only per-call approval. Input cards can be explicitly dismissed with `{skipped: true}`; ordinary submissions still require every question's answer. Artifacts forwarded from children include a server-authored `source`; clients use the parent's artifact URL, whose origin is independently verified by the server.

Schedule writes are shared: `POST /v1/schedules` creates from `{name, objective, cron, profile?, enabled?}`; `PATCH /v1/schedules/:id` updates those fields; `DELETE /v1/schedules/:id` removes; `POST /v1/schedules/:id/run` runs once under the existing unattended policy on the host. Shared terminal clients also use explicit `POST /v1/terminal/:operation` methods for profile, Skill and memory operations; there is no arbitrary runtime-method invocation endpoint.


### Secure sudo approvals

A `sudo_exec` approval includes `request.sudo` with `{ id, publicKey, expiresAt, device, account }`. The public key is base64 DER SPKI for RSA-2048. A capable requesting client collects the target account password in a dedicated private field, encrypts its UTF-8 bytes with RSA-OAEP/SHA-256 and the UTF-8 challenge ID as OAEP label, and POSTs `{ action: "once", sudoResponse: { id, ciphertext } }` to the existing run approval endpoint. Ciphertext is base64; plaintext is never an API field. Responses contain only request ID and approval status.

The encrypted credential travels in the private execution context, outside tool arguments and `AgentEvent`. It is never replayed in SSE or stored in task/model context. The target checks local mode, command binding, expiration, and one-time grant consumption before decrypting. Missing, stale, mismatched, persistent, or malformed authorization fails closed. `deny` takes no credential. Ordinary approval requests reject unsolicited credential responses. See [device execution](device-execution.md#password-authorization-from-the-requesting-device) for capability, memory, and OS-permission limits.


### Execution-device mentions

`GET /v1/device-execution` returns `{device, profiles}`: this device's host name and each profile's execution mode (`[{name, mode}]`, `scoped` or `full`). `PUT /v1/device-execution` with `{"profile": "<name>", "mode": "scoped"}` turns that profile's full access off; a missing or unknown profile, or any other mode, is refused with 400, because only `marifold execution mode full --profile <name>` on the device turns one on. Neither route is forwarded through the workspace bridge.

`GET /v1/execution-devices` lists devices for the active workspace, including online/executor status, and `deviceId`, the device that asked (absent without a workspace). It is read-only and available through the workspace bridge; a local service without a hosted workspace returns an empty list. An `@name`, `@"name with spaces"`, or `@device-id` at the start of a run objective or after whitespace selects that device before execution, overriding the default `executionDeviceId`. Matching is case-insensitive and must be unique; a mention may end in punctuation, a possessive, or CJK text (`@office,`, `@office's`, `@office给我`), and mentions inside code or e-mail addresses are ignored. Multiple device mentions in one objective are rejected. Missing or unavailable targets fail rather than falling back to local execution.
