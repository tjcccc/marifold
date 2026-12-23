# marifold

marifold is a local-first personal AI workspace for profiles, chats, skills, mini apps, workflows, and external agents.

**v0.80.0 workspace status: in testing.** A session open on one of your devices can now be taken over on another (**Open here** in the Web UI, `marifold --resume <id> --takeover` in the TUI), and messages show their upload progress before a remote task starts. v0.79.2–v0.80.0 also hardened security and workspace boundaries: guests no longer stop accepting delegations after 50 runs a day, running tasks keep their session reserved, file tools and trusted folders resolve symlinks to their real destinations, and paired devices can no longer change the host's provider endpoints. Connected workspace sessions preserve client ownership, and revoked guests can rejoin with a fresh invitation without deleting their saved workspace. Device-hosted workspaces and the Linux bridge installer are available for trials. Local conversations on a hosting device can discover and delegate to its guests through the bridge. An Aliyun ECS bridge over public HTTPS and paired Mac profile/avatar/session reads have been verified. A disposable Linux test confirmed bridge file execution during a Tailscale outage and failed restart; scoped Linux shell execution remains unsupported. Explicit [device-local full access](docs/device-execution.md) now enables approved account-level shell operations and durable jobs on macOS/Linux; the user confirmed Home-to-MacBook Pro sudo execution, Tailscale restart, and closing WeChat on the guest. The Web composer supports inline `/`, `$`, and `@` completion and `@device` selection, and `sudo_exec` collects a fresh target-account password on the requesting Web/TUI/CLI client through an encrypted one-use channel. Update both devices before testing. Reboot recovery and broader host–guest acceptance remain pending. Original-file downloads have an opt-in [WebRTC experiment](docs/workspaces.md#experimental-direct-file-downloads) with bridge fallback. See [workspace setup](docs/workspaces.md) and [bridge hosting](apps/bridge/HOSTING.md).

The primary surface is the **TUI** — an Ink/React terminal app launched by bare `marifold`. Every ordinary message runs through one approval-aware Agent path: the model answers directly when no action is needed and chooses tools when work is required. The TUI renders `/` commands, `$skill` invocation, approval prompts, `/btw` mid-run steering, a skills manager, a profile-aware header, and session resume (`--resume`). Skills (`marifold.skill.v0`, run via `$name`) execute as agentic tools: the skill body is authoritative instructions and the model can read the skill's own bundled files (e.g. a `vars.toml`) when needed. `marifold init` and `marifold provider add` walk you through choosing a provider/model interactively.

Underneath sits an approval-aware agent loop with native provider tool calling, provider-hosted search, and Responses reasoning continuity (through `@priest-ai/core` 3.x) plus control-block and Marifold web-search fallbacks, narrow built-in tools (file read/write, isolated shell, per-run Python packages, web search, profile delegation), capability-scoped run workspaces, config-driven approval policy, a `marifold agent` command, conversation file/image attachments, ChatGPT/Copilot OAuth, the model-driven `marifold.skillapp.v1`/`.v2` template contracts (with legacy App v0 compatibility), and cron-scheduled unattended runs hosted inside `marifold service` — alongside lightweight profile conversations, structured per-profile memory, model/provider management, config backup/import, the default-loopback Fastify service API with private LAN/Tailscale access for the owner's devices, and ephemeral task-state storage.

For product direction and future scope, see [docs/vision.md](docs/vision.md) and [docs/roadmap.md](docs/roadmap.md). For the terminal app, see [docs/tui.md](docs/tui.md). For what changed in each release, see [CHANGELOG.md](CHANGELOG.md).

## What marifold Supports

- Onboarding: `marifold init` writes config and interactively picks a provider/model (so a first run never points at a model you don't have); `marifold provider add` configures a provider (including pointing Ollama at a remote/Tailscale server); running `marifold` before `init` prints a clear hint instead of failing.
- Session resume: `marifold --resume` (most recent) or `--resume <id>` replays the conversation, and `marifold --sessions` opens a picker of recent sessions first (Esc exits); the in-TUI `/resume` picker resumes too (`/session` remains an alias). A session is open in one page or terminal at a time; add `--takeover` to move one that is open on another of your devices here (the Web UI offers **Open here**). A task running there keeps going and saves its turn. Agent/skill runs persist one clean turn (your invocation → the final answer, or a clear failed/cancelled outcome when no final answer was produced); the invocation is saved as soon as you send it, so a new session exists right away.
- Skills as agentic tools: `$name [args]` resolves the selected profile/global skill or a protected built-in directly, expands its variables, and runs its authoritative instructions without leaking earlier skill-turn history. The original `$name …` invocation remains in durable history. Bundled files (e.g. `vars.toml` for `#name` fragments) are available through `read_file`; Skills default to Agent execution, while an explicit legacy `mode: chat` declaration still uses the retained compatibility transport.
- Protected skill management: `$skill-installer install|update|remove|uninstall|help` manages local skill sources and `$skill-creator` gathers requirements and creates a validated skill. Both default to the shared user scope so new profiles see installed Skills immediately; `--profile <name>` creates or changes a profile-only copy. The older `--global`/`-g` spelling remains accepted as a redundant compatibility alias. Their names are compiled into core, cannot be shadowed or removed, and ordinary skill-related prompts receive the same validated management guidance lazily.
- The TUI: launch with bare `marifold` (or `marifold --profile <name>`); ordinary messages always use the Agent path. Full-screen mode includes transcript scrolling, mouse caret placement, and drag-to-copy by default; `--no-fullscreen` or `[tui] fullscreen = false` uses native terminal scrollback.
- Input grammar: plain text → agent, `/command` → app-executed action, `$skill [args]` → model-backed skill.
- `/` commands: `/help` `/exit` `/new` `/model` `/profile` `/resume` `/takeover` `/archive` `/unarchive` `/deep` `/clear` `/stop` `/btw` `/permissions` `/trust-folder` `/add-dir` `/skills` `/install-skill` `/doctor [--fix]`, plus `/read` `/image` `/attach-original` `/remember` `/forget` `/delete-memory`.
- Approval modal that previews the tool's input (file content / shell command), with allow-once / session-grant / persist-to-config / deny; escalated (out-of-cwd) calls always prompt; `/permissions` shows modes and grants.
- Typing while a task runs steers it (queued for its next model turn); `/btw <question>` asks a quick side question about the conversation in a panel (↑/↓ scroll, c copy, Esc close) without interrupting the task or saving anything; Esc / Ctrl+C cancels a run, and a second Ctrl+C when idle exits.
- Input editing: history (Up/Down), multi-line via trailing `\`, readline keys (Ctrl+A/E/U/W), and Tab completion for `/commands` and `$skills`.
- `marifold.skill.v0` skills run via `$name [args]` (inline prompting for missing variables), managed globally with `/skills` (Enter run, Del remove) and `/install-skill <path|url>`; add `--profile <name>` for a profile-only copy. Bundled examples live in `examples/skills/`.
- A launch-time profile picker when no default profile resolves.
- The Web UI presents profiles as a compact contact list: 40 px avatars, the latest response preview and relative activity time, recent-activity sorting, persistent pinning, and a row menu that opens profile Config. Stored profiles can be removed from Config after changing the default profile and typing the profile name in a second confirmation dialog; their conversation history is retained.
- The launch directory is the workspace; `~/.marifold` stays config/state; profiles are identities, not workspaces.
- Non-TTY invocation falls back with a hint instead of starting Ink.

## Core capabilities (pre-TUI foundation)

- Scheduled agent runs: `marifold schedule add --cron "0 9 * * 1-5" "<objective>"` plus `list`/`show`/`enable`/`disable`/`rm`/`run`.
- A scheduler hosted inside `marifold service` (minute resolution); schedules fire only while the service runs, and a firing missed during downtime fires once on the next tick.
- Unattended approval policy for scheduled runs: `ask` degrades to deny, with explicit `[agent.unattended]` overrides (e.g. `write = "allow"`).
- Read-only `/v1/schedules` service routes, `scheduled` task tags, and a `lastResultSeen` flag for future unread-result surfacing.
- Model-driven SkillApps ([docs/app.md](docs/app.md)): restricted, statically compiled `~/.marifold/apps/<name>/skillapp.ts` templates, app-local or profile-installed Skills, explicit or profile-inherited models, semantic form, attachment, Markdown-preview, and text-download components, static fail-closed read permissions plus Skill-declared `reads:` files, service-owned state, cancellable runs, debounced latest triggers, structured results with inline run errors, a catalog that flags Apps that fail to load, and bookmarkable `/apps/<name>` views with an Activity drawer. A protected built-in `skillapp-builder` turns rough ideas into validated bundles through resumable questions, approve-once atomic installation, and live catalog refresh without a service restart.
- Autonomous fallback web search through a provider-pluggable model tool, with experimental built-in direct search as the keyless default.
- Native-first web search: OpenAI API, ChatGPT subscription, xAI/Grok, and verified Bailian/Alibaba Cloud model families use provider-hosted search first when web search is enabled. Bailian selects either its Responses tool or Chat Completions `enable_search` contract per model; unknown models use Marifold's fallback unless `[providers.<name>].native_web_search` overrides the transport. If a native route rejects search before producing output, Marifold retries once through the configured fallback. Runs with neither capability tell the model that search is unavailable. `read_file` remains a caller-executed chat tool when the fallback section is enabled.
- File attachment through TUI `/read <path>` (100k-char truncation), image attachment through `/image <path>` / `/image clear`, and one-shot `ask --image <path>`. Local/base64 images are validated, MIME-corrected, metadata-stripped, and optimized before provider requests (1600 px maximum long edge; lossless WebP for PNG/transparent inputs; conservative high-quality encoding for JPEG and oversized static WebP inputs; animated images preserved). The candidate is used only when smaller. TUI and Web UI support one-turn `/attach-original <prompt>` to preserve original encoded bytes. Embedded/URL images are retained as display-only session attachments so the Web UI can restore transcript thumbnails without adding them to later model context. The Web composer extracts a bounded readable view from modern Word (`.docx`), Excel (`.xlsx`), and PowerPoint (`.pptx`) files and accepts PDFs, ebooks, archives, and other bounded binaries for agent runs. Every Agent upload is staged as an immutable local resource: `inspect_attachment` returns metadata, a read-only path, and at most an 8k-character preview; `read_attachment` and `search_attachment` expose bounded selections. Complete joins, conversions, edits, and extraction run locally against the original file, keeping the full document out of model context.
- Base64/URL image payloads on the service `/v1/ask` route.
- ChatGPT OAuth token refresh before provider requests, mirroring the GitHub Copilot refresh flow.
- OAuth credentials saved by `marifold provider reauth xai` (or `chatgpt` / `github_copilot`) are picked up before the next request in a running service or TUI. Run reauthentication on the device hosting the provider, using the same config file as the service. Refreshes sharing a config are serialized within one process; separate processes or devices should not share rotating refresh tokens.
- Approval-aware basic agent loop through `marifold agent "<objective>"`.
- Agent execution: optional model-generated plan, approval-aware tool loop, focused checks through normal tools, and a task summary persisted as ephemeral task state. User messages reach the model unchanged; runtime and planning guidance stays in separate instruction context. Per-turn environment context identifies the provider and requested model selected by Marifold, so the assistant can report its configured model without guessing; it is not a verification of provider-side aliases. There is no separate model self-grading pass.
- Native provider tool calling via `@priest-ai/core` 3.x for Ollama, OpenAI-compatible Responses (including the GitHub Copilot path), and Anthropic providers, plus provider-executed web search on OpenAI API, ChatGPT subscription, xAI, and verified Bailian/Alibaba routes. Neutral reasoning configuration, safe provider summaries, opaque multi-turn reasoning continuity, and cached/reasoning token usage are preserved across chat and agent tool loops.
- Automatic control-block tool fallback (`<tool_call>` prompt blocks) for models without native tool support, plus `--tool-mode auto|native|control-block`.
- Built-in agent tools: attachment-scoped `inspect_attachment`, `read_attachment`, and `search_attachment`; `read_file`, `write_file`, isolated `shell_exec`, per-run `python_package_install`, `ask_profile` (one-shot delegation to another profile/model), and optional `ask_user` clarification checkpoints with single- or multi-select choices. The agent is instructed to ask only when essential information is missing; otherwise it proceeds with reasonable assumptions. Individual model-visible tool results are capped at 24k characters and accumulated tool context at 64k characters.
- Per-profile approval policy per tool kind (`allow`/`ask`/`deny`), overriding a global `[agent]` default, with an Allow-once / Trust / Deny prompt, `--yes`, and unattended ask-degrades-to-deny behavior.
- Capability-scoped run workspace: each run receives private `~/.marifold/runs/<run-id>/` runtime-state, input, work, output, temp, cache, and `.venv` directories; user-facing `~` and `$HOME` still mean the account home. Scoped shell processes (including Python scripts) run without a prompt: they read the account home except credential stores, browser profiles and marifold state, have no network, and write only the selected working folder, trusted folders, and the private run directories. A command that must write one more existing folder in home names it in `write_folder`; the user approves that folder once, for the run, or as a trusted folder, and the command stays sandboxed. The active profile and configured global skill directories are exposed as narrow read-only roots so skills can inspect their own bundled files without exposing other marifold state. There is no unrestricted fallback when a platform sandbox is unavailable.
- Agent runs bypass profile memory: hidden memory control blocks are stripped and discarded, and task state is never promoted into profile memory.
- Provider-backed agent eval through `pnpm agent-eval -- --provider ollama --model qwen3.5:9b`.
- marifold-branded CLI.
- One-shot request-response.
- Interactive chat.
- Chat session resume with `--resume` or `--resume last`.
- Workspace initialization.
- Unified per-profile instructions with read-compatible legacy profile loading.
- Basic profile creation and default-profile selection.
- Profile inspection.
- Basic provider/model configuration.
- Saved provider/model options through `[models].options`.
- Adding provider/model options from the CLI.
- Removing saved provider/model options from marifold config without deleting provider-owned model files.
- Interactive provider/model selection with OAuth setup for GitHub Copilot and ChatGPT-style providers.
- GitHub Copilot chat through `/chat/completions` and Responses API routing for models such as `gpt-5.4-mini`.
- Live model listing for Ollama and OpenAI-compatible providers where the endpoint is reachable.
- Model validation against configured providers and live model lists where available.
- Full model validation over saved models plus global/profile defaults.
- Profile-scoped structured memory files in `memories/user.jsonl`, `memories/preferences.jsonl`, and `memories/auto_short.jsonl`.
- Rich memory metadata: priority, confidence, stability, source, source type, scope, timestamps, evidence, reason, conflict keys, and supersession status.
- Model-driven memory saves and forgets through hidden `<memory_save>` and `<memory_forget>` blocks.
- Conservative prompt fallback for explicit names, favorite/preferred facts, response-style preferences, meeting times, and prompt-driven forget requests.
- Priority/relevance recall with simple-prompt gating, expiry handling, and `[memory].context_limit`.
- Conflict-key canonicalization and open-slot updates such as `user.name`, `user.favorite_color`, `user.favorite_editor`, `preferences.reply_style`, and `auto_short.project_meeting_time`.
- Automatic low-priority short-term trimming through `[memory].size_limit`.
- Explicit conversation memory commands for remember, soft-forget, and permanent delete.
- Profile memory inspection through `profile memory`.
- Memory injection through the `@priest-ai/core` request `memory` lane.
- Memory recall controls through `[memory].context_limit`, `profile.toml` `memories = false`, and `--no-memories`.
- One global Deep switch, `[default].deep`, for deeper reasoning: set by TUI `/deep on|off`, and Telegram `/deep`; `ask --deep [true|false]` overrides it for one run. (Called Think before v0.94; `marifold doctor --fix` renames old settings.)
- Basic config, model, provider, and session inspection commands.
- Config backup and restore for config, profiles, memories, and optional sessions.
- Profile rename and delete commands for stored profiles.
- Profile-filtered session listing.
- Bulk session clearing with profile/date/keep-last filters.
- Recovery of a damaged session database: `marifold session repair` copies it to a `sessions-backup-…` folder, rebuilds it with `sqlite3 .recover` (or row by row without it), and replaces it only when the new file passes SQLite's integrity check and you confirm. Stop the service and close open sessions first. `--reset` starts empty instead.
- Default-loopback HTTP service through `marifold service`, with permanently source-filtered LAN/Tailscale access for the owner's devices, optional bearer authentication, and a CORS origin allowlist (`[service]`).
- Single-instance service lifecycle through foreground `marifold service` / `marifold service start`, background `marifold service start --daemon`, `marifold service restart`, `marifold status [--logs]`, and `marifold service stop`.
- Service routes for health/status, sanitized config, providers, models, profiles, memories, sessions, ask, streaming chat, and live agent runs (SSE `AgentEvent` stream + clarification/approval/steer/cancel) — see [docs/service-api.md](docs/service-api.md).
- Server-sent event streaming for safe reasoning summaries and answer chunks through `/v1/chat/stream`.
- Ephemeral task-state storage under `[paths].tasks_dir`, defaulting to `~/.marifold/tasks`.
- Task API routes for objective, status, plan, events, summary, next action, and profile/session references.
- Automated CLI command smoke checks through `pnpm command-test`.
- Provider-backed memory eval script through `pnpm memory-eval -- --provider ollama --model gemma4:e4b`.
- SQLite session continuity through `@priest-ai/core`, with marifold-owned durable response timing, model, token, reasoning, cache, and estimated-cost metadata for chat and agent exchanges.
- A thin marifold runtime wrapper around `@priest-ai/core`.

## Non-goals

marifold does not yet include semantic/vector retrieval, memory encryption, general effectful App actions beyond the protected SkillApp builder, advanced App components, Workflow, Apple apps, external-agent aliases, or provider-owned model deletion.

Marifold enables web search by default: supported provider/model connections use native search first; otherwise the experimental built-in backend fetches DuckDuckGo HTML, with Brave HTML as a bounded fallback. No search-service account or API key is required, but queries still leave the device for public search engines. Explicit DuckDuckGo, Firecrawl, and Ollama Cloud configurations remain supported. Set `[web_search].enabled = false` to disable both native and fallback search. See [built-in search and evaluation](docs/web-search.md) for limits and benchmark instructions.

## Setup

marifold requires Node.js 24 LTS or Node.js 26. Install the published CLI globally; this one package brings the TUI, service, and bundled Web UI:

```bash
npm install -g marifold
marifold init
```

Update an npm-installed copy to the package on npm's `latest` dist-tag:

```bash
marifold update
```

This is equivalent to `npm install --global marifold@latest`. Restart a running service afterward so its background process uses the newly installed version.

Run `marifold` for the TUI, or start the service and open the Web UI at `http://127.0.0.1:32140`:

```bash
marifold service start --daemon
```

For source development, the repository's `.nvmrc` pins the current LTS patch, and the root `packageManager` pins pnpm 12.9.1 for all workspace packages. Use Corepack so commands from the root or any package directory select that version.

Install and build:

```bash
nvm use
corepack enable
pnpm install
pnpm build
```

All workspace packages, including private apps, share the root `package.json` release version. Update them together with the CLI version in `packages/cli/src/index.ts`; run `pnpm check:versions` before publishing. Publishing requires `pnpm gate` (lint, typecheck, build, and tests on a clean, committed tree) to have passed on the current commit; each public package's `prepublishOnly` refuses otherwise. `pnpm typecheck` also checks version consistency.

After building or linking the source workspace, create local configuration:

```bash
marifold init
```

This writes `~/.marifold/config.toml`, creates `~/.marifold/profiles/default`, and keeps existing profile files if you re-run with `--force`. On a terminal it then **interactively picks your provider and model** (web search works by default without a provider setup step), so the default model is one you actually have. Pass `--model <name>` (or run non-interactively) to skip the picker.

Edit `~/.marifold/config.toml` if you want a provider other than the default Ollama setup.

For Ollama, make sure the configured model is available locally:

```bash
ollama pull gemma4:e4b
```

For OpenAI-compatible providers, set the configured environment variable:

```bash
export OPENAI_API_KEY="..."
```

For Anthropic:

```bash
export ANTHROPIC_API_KEY="..."
```

Do not put real API keys in tracked files.

## Development Checks

```bash
pnpm lint
pnpm build
pnpm typecheck
pnpm test
```

Enable the project pre-commit hook once per clone so `pnpm lint` runs before every commit:

```bash
git config core.hooksPath .githooks
```

For CLI smoke checks that avoid live model calls, see [docs/smoke.md](docs/smoke.md). For provider-backed checks after `pnpm build`, run:

```bash
pnpm memory-eval -- --provider ollama --model gemma4:e4b --suite professional
pnpm agent-eval -- --provider ollama --model qwen3.5:9b
```

The agent eval runs scripted objectives in sandboxed temp directories and reports which provider/model/tool-mode combinations converge — useful for deciding which saved models are agent-capable.

## Personal workspaces across devices

Host your existing local workspace and pair your other Macs through an encrypted bridge. Profiles, sessions, models, Skills, Apps and schedules stay on the host; approved agent tools can run on a paired Mac. The Web **Workspace** control and TUI `/workspace` switch between Local and paired workspaces. Existing direct private connections remain available. Deploy the bridge with `marifold workspace bridge deploy cloudflare` (free Cloudflare plan) or on your own Linux server. See [setup, permissions and recovery](docs/workspaces.md) and the [bridge guide](apps/bridge/README.md).

## Commands

Use the installed CLI directly. `pnpm` is reserved for source-workspace build and test commands:

```bash
marifold agent "Read package.json and summarize the scripts."
marifold agent --profile coder --max-iterations 10 "Count the .md files in this directory."
marifold agent --tool-mode control-block --yes "Write a haiku into haiku.txt"

marifold ask "Hello"
marifold ask --profile default "Explain marifold in one sentence."
marifold ask --no-memories "Format this JSON"
marifold ask --deep true "Solve step by step."
marifold ask --image ./photo.jpg "What is in this image?"

marifold init
marifold init --provider openai --model gpt-4o-mini

marifold config show
marifold config set default.model gemma4:e4b
marifold config set service.web_dir ./apps/web/dist
marifold config get service.web_dir
marifold config export ./marifold-backup.json --include-sessions
marifold config import ./marifold-backup.json --force

marifold model
marifold model list
marifold model add
marifold model add ollama qwen3:8b
marifold model add openai gpt-4o-mini --base-url https://api.openai.com --api-key-env OPENAI_API_KEY --default
marifold model validate
marifold model validate --all
marifold model validate ollama/gemma4:e4b
marifold model validate gemma4:e4b --provider ollama
marifold model rm openai/gpt-4o-mini
marifold model default
marifold model default --profile coder
marifold model default gemma4:e4b
marifold model default qwen3:8b --provider ollama --profile coder
marifold model default --profile coder --clear

marifold provider
marifold provider list
marifold provider ollama list
marifold provider reauth xai
marifold provider status

marifold profile list
marifold profile show default
marifold profile memory default
marifold profile memory default --all --limit 100
marifold profile init coder
marifold profile rename coder writer
marifold profile delete writer --yes
marifold profile default coder
marifold doctor
marifold doctor --fix
marifold doctor --fix --profile writer

marifold session list --profile default
marifold session show test-session
marifold session rename test-session renamed-session
marifold session delete renamed-session
marifold session clear --profile default --keep-last 10 --yes
marifold session repair          # when marifold doctor reports the session database is corrupt

marifold schedule add --cron "0 9 * * 1-5" --name digest "Summarize my notes folder."
marifold schedule list
marifold schedule show sched_xxxx
marifold schedule disable sched_xxxx
marifold schedule run sched_xxxx
marifold schedule rm sched_xxxx

marifold service
marifold service start
marifold service start --daemon
marifold service start --daemon --verbose
marifold service restart
marifold status
marifold status --logs
marifold service stop
marifold service --host 127.0.0.1 --port 32140
marifold service --host 0.0.0.0

marifold update
```

Profile names are stable filesystem- and URL-safe identifiers: use ASCII letters, numbers, underscores, and hyphens only (`[A-Za-z0-9_-]+`). Spaces and other characters are rejected. Use the optional profile display name for a human-readable label with spaces or Unicode.

The packaged binary name is `marifold`.

Related commands available inside the TUI:

```text
/deep on              Deeper reasoning for all profiles (saves [default].deep).
/deep off             Normal reasoning for all profiles.
/read <path>           Attach a local file's content to your next message.
/image <path>          Attach an image to your next message. Repeatable.
/image clear           Drop pending image attachments.
/attach-original <q>   Send attached images unchanged for this message only (TUI/Web UI).
/remember <text>       Save short-term memory.
/remember user <text>  Save durable user memory.
/remember pref <text>  Save durable preference memory.
/forget <query>        Soft-forget active memory by text, id, or conflict key.
/delete-memory <query> Permanently delete matching JSONL memory records.
```

## Config

Default config path:

```text
~/.marifold/config.toml
```

You can override it with:

```bash
marifold --config ./config.example.toml profile list
```

Config shape:

```toml
[default]
provider = "ollama"
model = "gemma4:e4b"
profile = "default"
timeout_seconds = 300
deep = false
# max_context_tokens = "auto"   # "auto" (default) | 0 (off) | a token count, e.g. 64000
# compact_at_percent = 90       # 10–100; 0 = only on /compact
# session_context_turns = "all"   # "all" | 0 | 5 | 10 — recent turns the model sees per turn

[models]
options = [
  "ollama/gemma4:e4b",
]

[memory]
size_limit = 50000
context_limit = 2400

[agent]
max_iterations = 20
tool_output_limit = 100000
tool_mode = "auto"

[agent.approval]
read = "allow"
write = "ask"
shell = "ask"
network = "ask"
delegate = "allow"

[web_search]
enabled = true
provider = "builtin" # experimental, no API key
max_results = 5

[paths]
profiles_dir = "~/.marifold/profiles"
sessions_db = "~/.marifold/sessions.db"
tasks_dir = "~/.marifold/tasks"
schedules_dir = "~/.marifold/schedules"
skills_dir = "~/.marifold/skills"
apps_dir = "~/.marifold/apps"

[providers.ollama]
type = "ollama"
base_url = "http://localhost:11434"
```

Supported provider adapter types:

- `ollama`
- `openai-compatible`
- `anthropic`

The `model add` picker is seeded from the priests provider registry: Ollama, llama.cpp, LM Studio, Rapid-MLX, OpenAI, Anthropic, Gemini, DeepSeek, Mistral, Groq, Perplexity, Cohere, Together AI, Alibaba Bailian, Alibaba Cloud, MiniMax, Kimi, OpenRouter, GitHub Copilot OAuth, ChatGPT OpenAI OAuth, and custom OpenAI-compatible endpoints.

For `openai-compatible`, `base_url` may be the API root such as `https://api.openai.com`, or a versioned compatibility root such as `https://generativelanguage.googleapis.com/v1beta/openai`. marifold builds the final `/chat/completions`, `/responses`, and `/models` URLs from it.

`marifold init` accepts `--provider`, `--provider-type`, `--model`, `--base-url`, `--api-key-env`, `--profiles-dir`, `--sessions-db`, `--tasks-dir`, and `--force`. Non-Ollama providers require `--model`; custom OpenAI-compatible providers also require `--base-url`.

`marifold service` and `marifold service start` start the same foreground Fastify HTTP service, bound to `127.0.0.1:32140` by default. The npm package serves its bundled Web UI at that address automatically; `[service].web_dir` or `--web-dir` can replace it with another built directory. Startup prints the URL to open; a `--host 0.0.0.0` wildcard bind prints the current concrete IPv4 loopback, private-LAN, link-local, and Tailscale URLs instead of the unusable wildcard address. Technical details such as the raw bind address, Web UI directory, CORS allowlist, config path, and HTTP request-logging state are hidden unless `--verbose` is supplied. `marifold service start --daemon` runs it in the background and prints the same entry URLs and confirmed integration state before returning; `marifold service restart` gracefully replaces the running process in the same foreground or daemon mode and reuses its config path, host, port, working directory, logging, CORS origins, Web directory, and token source. `marifold status` reports the managed process, usable entry URLs, and its loopback/private access mode, `marifold status --logs` includes its latest 100 log lines, and `marifold service stop` performs a graceful stop. State and the daemon log live under `~/.marifold/service/`, and stale state is cleaned automatically. Only one managed service instance can run at a time, including foreground starts. Restart metadata never contains the bearer token: a configured token or token-environment name is resolved again, while a service originally started with raw `--token` requires `marifold service restart --token <token>`. A service already running from a version without restart metadata must be stopped and started once before it can be restarted. `--host 0.0.0.0` listens on every interface, but marifold always accepts only direct loopback, private LAN, link-local, IPv6 ULA, and Tailscale/CGNAT (`100.64.0.0/10`) peers; bearer authentication is optional and never widens that network boundary. A specific LAN or Tailscale bind address further narrows the interfaces exposed. Launch state from an older public-mode service is marked `legacy-public`; restarting it drops that obsolete mode and enforces private-network filtering. Ctrl+C/SIGTERM performs graceful cleanup and exits; shutdown is forced after five seconds or immediately on a second signal. A bind failure also closes the newly created runtime instead of leaving a background process alive. `--log` independently enables Fastify request logging: it prints in the foreground or is captured in the daemon log. The API surface is `/health` and `/v1/*` routes for app clients: sanitized config/provider/model views, profiles, memories, sessions, ask/chat, SSE streaming chat, task state, read-only schedules, live agent runs (`POST /v1/runs`, a resumable SSE `AgentEvent` stream, and clarification/approval/steer/cancel routes), and config-editing writes (`PATCH /v1/config` with CLI `config set` parity, per-profile settings/files/trusted-folders/memory-forget routes). The full wire contract is documented in [docs/service-api.md](docs/service-api.md).

The optional `[service]` section configures API access for browser clients:

```toml
[service]
token_env = "MARIFOLD_SERVICE_TOKEN"     # bearer token clients must send (preferred over inline `token`)
cors_origins = ["http://127.0.0.1:5173"] # exact-match browser origins allowed to call the API
```

With no token resolved, auth is off; loopback and private-network access remain available. With no `cors_origins`, cross-origin browser requests are rejected; a hosted Web UI reached through the same loopback, LAN, or Tailscale address is same-origin and needs no allowlist entry. `marifold service --token/--token-env/--cors-origin` override the config per start. When enabled, auth covers `/v1/*`; `/health` and hosted static files stay reachable. Authentication protects the API but never admits public source addresses.

ChatGPT models use `low` reasoning effort with Deep off and `medium` with Deep on; Deep on also requests reasoning summaries. marifold never asks for `high`.

ChatGPT model discovery queries the signed-in Codex catalog. Its required client version uses `MARIFOLD_CHATGPT_CATALOG_CLIENT_VERSION` when set to a numeric `major.minor.patch` version; otherwise it uses the newer of the bundled baseline (`0.154.0`) and the `client_version` in `$CODEX_HOME/models_cache.json` (default `~/.codex/models_cache.json`). Codex is optional: missing or invalid metadata uses the baseline. Local cached models and Codex credentials are never imported. Restart a running service after changing the environment override.

### Service token workflow

The bearer token is an optional, user-chosen shared secret for marifold's `/v1/*` API. It is not a model-provider token, marifold does not issue one, and the API intentionally never reveals its value.

On the machine that runs the service, generate a strong token and keep it in the environment used to start marifold:

```sh
openssl rand -hex 32
export MARIFOLD_SERVICE_TOKEN='paste-the-generated-value'
marifold config set service.token_env MARIFOLD_SERVICE_TOKEN
marifold service
```

The `export` above lasts only for that shell. A daemon started from that shell inherits the variable, and `marifold service restart` reuses the configured environment-variable name. A raw `--token` is never persisted and must be supplied again to the restart command. For automatic restart after login or reboot, define the variable in the external service manager or another appropriate local secret store.

In the Web UI, open **Connection** from the sidebar, select **This server**, and enter the same value in **Bearer token**. The token is stored for that named server in the browser's local storage and sent as the `Authorization: Bearer …` header.

For direct access over a trusted LAN or tailnet, start the service in private mode; a token is optional:

```sh
marifold service --host 0.0.0.0
```

Then open `http://<service-host-ip>:32140`. The hosted Web UI and API are already same-origin. If a token is configured, enter it in the Web UI Connection sheet. Binding `0.0.0.0` opens the port on every active interface, but marifold rejects source addresses outside its private ranges. Pass the host's specific Tailscale or LAN address when narrower interface exposure is desired.

Private mode uses the direct socket peer and deliberately ignores forwarded-IP headers. Public reverse proxies and internet tunnels are unsupported because they can hide the original peer from this boundary. Use a private LAN or an encrypted private overlay such as Tailscale; add bearer authentication as defense in depth. See [Service API authentication](docs/service-api.md#authentication) for the full security behavior.

Alternatively, keep using a locally hosted Web UI and point it at another marifold service: open **Connection**, choose **Add server**, name it, and enter the remote root URL (for example `http://<mac-mini-tailscale-ip>:32140`) plus that server's bearer token. Switching entries remounts the workspace against the selected service; profiles, sessions, routes, and drafts do not leak across servers. Because this route is cross-origin, the remote service must include the local Web UI's exact origin in `[service].cors_origins`, for example:

```toml
[service]
cors_origins = ["http://127.0.0.1:32140"]
```

Native macOS/iOS/iPadOS clients are not subject to browser CORS, but still use the same service root and bearer token.

## Web UI

`apps/web` is the responsive browser client (Vite + React, see [apps/web/README.md](apps/web/README.md)): the Agent screen renders chat and live agent runs — plan, tool activity, the approval sheet (Allow once / Always allow / Trust folder / Deny), mid-run steering, cancel, catch-up replay, generated-file downloads, durable response time/token/cost footers, response/code copying, lazily loaded authenticated image galleries, local Office-file text extraction, scalable profile search, durable session rename/pin/archive/delete actions, server-backed session search, per-session drafts, and history-aware prompt editing that regenerates the selected exchange in place without deleting later turns. Model requests include a compact time/timezone/interface/origin context, separate from user messages; terminal replies use execution-device file paths. Generated files appear beneath the final answer, outside collapsible working details. PNG, JPEG, and WebP outputs have lazy thumbnails and a full-resolution viewer with download controls. Downloads stream through short-lived file URLs into the browser's download manager, including from paired workspaces; Web never navigates directly to a model-supplied host path. Config edits profiles, providers, models, global agent defaults, web search, appearance, and the local service. Settings → Models groups Daily and Work preferences with saved models and connection setup. The browser accepts API-key environment-variable names only. Phone-sized browsers use full-width drill-down navigation for profiles, sessions, conversations, Apps, and Config while preserving the multi-pane desktop workspace at wider widths.

```sh
marifold service   # serves the bundled app at http://127.0.0.1:32140
```

For development: `marifold service --cors-origin http://127.0.0.1:5173` + `pnpm --filter @marifold/web dev`. Build with `pnpm --filter @marifold/web build`; `[service].web_dir` or `--web-dir` overrides the bundled production app.

`marifold config export <file>` writes config, profile files, memory files, and optional sessions into a local JSON backup. Treat backups as sensitive if your config contains saved `api_key` or `oauth_token` values.

`marifold model add` stores provider/model choices in `[models].options`. With no arguments it starts an interactive provider picker, prompts for OAuth/manual credentials for OAuth providers such as GitHub Copilot and ChatGPT when no usable credential exists, then shows live provider models when marifold can list them. The ChatGPT picker queries the signed-in account's Codex model catalog and offers its current list-visible, API-supported models; if that catalog cannot be reached, marifold falls back to its small known-model list and still permits a custom id. An expired saved access credential is not treated as usable, so setup can start a fresh sign-in when refresh fails. Saved credentials use local `[providers.<name>]` fields such as `api_key`, `oauth_token`, and `api_key_expires_at`; existing `api_key_env` configs still work and environment variables take precedence at runtime. The positional `marifold model add <provider> <model>` form remains available for scripts. `marifold provider <name> list` asks the provider for live model names when marifold knows how to query that provider type.

`marifold provider reauth <provider>` explicitly replaces saved credentials for the marifold-managed OAuth providers `github_copilot`, `chatgpt`, and `xai`. It preserves the provider's proxy and other transport configuration plus every saved model choice. Run it on the machine hosting marifold so browser/device callbacks return to the correct host.

The service refreshes expiring OAuth credentials before live provider model listing, including xAI. Model-list requests use the provider's configured proxy. An HTTP 403 response means the request received a refusal; check credential access or reauthenticate if it persists after refresh.

For GitHub Copilot, marifold offers models compatible with the current chat adapters. Models such as `gpt-5.4` use `/chat/completions`; responses-only models such as `gpt-5.4-mini` use `/responses`.

For GitHub Copilot OAuth, marifold refreshes the short-lived Copilot IDE token from the saved `oauth_token` before provider requests when the saved token is expired or close to expiry. Pasted Copilot IDE tokens without an `oauth_token` cannot be refreshed automatically.

`marifold model rm <provider/model>` removes a saved model option from marifold config. It does not delete provider-owned model files, pull caches, or remote model access.

Web Config can remove a non-default provider after typed confirmation. Removal deletes that provider's local configuration, saved credentials, and marifold model options; it does not revoke a remote account or delete provider-owned models. Clear any profile model overrides that reference the provider first. OAuth provider pages expose **Re-authenticate…** with the exact host-local `marifold provider reauth <provider>` command.

`marifold model validate` validates the default or profile-resolved provider/model. It checks configured provider access and uses live model lists for Ollama and OpenAI-compatible providers when reachable. `marifold model validate --all` validates every saved model option plus global and profile-specific defaults.

`marifold model default` starts an interactive selector over added models and includes `Add new model...`, which runs the same provider/model setup flow as `marifold model add` before setting the global default. `marifold model default --profile <name>` starts a profile selector with `Use default (<global provider/model>)`, saved models, and `Add new model...`; choosing `Use default` clears the profile override so new sessions for that profile use the global default.

`[memory].context_limit` caps the combined memory text injected into one provider request. Set it to `0` for unlimited memory injection. `[memory].size_limit` caps `memories/auto_short.jsonl`; low-priority short-term entries are trimmed first while priority `0` entries are preserved where possible.

In Web Settings → Models, Daily uses the global default model. Work follows Daily unless you choose a saved `provider/model` in `[models].work_model`. The optional `daily_deep` and `work_deep` booleans default to false and true. Models with effort levels show Light and Medium. Switch-only models show Off and On. `start_in_work` chooses the starting mode and falls back to `[default].deep` for existing configurations. Use Default mode to choose Daily or Work for new sessions. These preferences are shared across the workspace.

In the Web composer, select Daily or Work to apply the preset and clear manual overrides. Pinned profiles and project speakers keep their own model unless you select one manually. The browser remembers your mode, model overrides and effort overrides per conversation. Web `/deep` changes effort for that conversation only.

`[default].deep` is the global Deep switch; there is no per-profile setting. SkillApps may override it per model or profile reference with `deep`. Most current models reason either way, so Deep sets how hard: on asks for `medium` effort and off for `low`, sent explicitly so a provider's higher default never applies:

- ChatGPT and Responses-only GitHub Copilot models: `reasoning.effort`.
- xAI: `reasoning_effort` (Grok defaults to `high` and cannot turn reasoning off).
- Bailian and Alibaba Cloud: `enable_thinking` on or off.
- Ollama: `think` on or off; `gpt-oss` models get the `low`/`medium` level instead.
- Anthropic: adaptive thinking at `medium` effort when on; nothing when off.

Other providers get no reasoning setting. If a model rejects the setting with an HTTP 400, marifold retries the call once without it and stops sending it to that model until the service restarts, and the Web composer hides reasoning controls for models without known support. When a provider returns a safe reasoning summary, marifold renders it separately from the answer; opaque provider continuation data is replayed to the provider but never exposed as text.

`[default]` also holds the conversation-context controls. `max_context_tokens` (the budget compaction is measured against: `"auto"`, the default, uses the model's own context window as reported by xAI, ChatGPT, GitHub Copilot or OpenRouter, and 128K for providers that don't report one; a number fixes the budget, and a smaller one keeps per-turn cost down; `0` disables compaction), `compact_at_percent` (once a turn's context passes this share of the budget, older turns fold into a running summary in both chat and agent mode; default `90`, `10`–`100`, `0` = only on `/compact`; agent mode measures the run's fullest model call) and `session_context_turns` (hard cap on recent turns the model sees each turn — `"all"`/absent means no cap) are inherited by profiles and overridable per-profile in `profile.toml`. `compaction_keep_turns` (recent turns kept verbatim when compacting; defaults to 6) is global-only. See the `profile.toml` properties table below for the per-profile form.

The `[web_search]` section is optional: `enabled` defaults to true and controls both native and fallback search. Its fallback `provider` defaults to `builtin` (experimental), with `duckduckgo`, `firecrawl`, and `ollama` as explicit alternatives; Ollama Cloud requires `api_key_env = "OLLAMA_API_KEY"` (or an inline key) and sends search queries to ollama.com. OpenAI API, ChatGPT subscription, xAI/Grok, and verified Bailian/Alibaba model families try provider-hosted search first when `enabled = true`. Bailian auto mode uses Responses for documented newer Qwen/DeepSeek/GLM families, Chat Completions `enable_search` for documented Qwen chat families, and fallback for unknown model ids. Set `native_web_search = "responses"`, `"chat"`, or `"off"` under `[providers.bailian]` or `[providers.alibaba_cloud]` to override auto detection. If a native request rejects hosted search before emitting answer, reasoning, or tool output, Marifold retries that turn once with its fallback. It does not retry after partial provider output, which avoids duplicate answers. The fallback exposes Marifold's `web_search` tool (and `read_file`, when read policy is `allow`) through a bounded tool loop. When neither hosted nor fallback search is available, the model is explicitly instructed to say it cannot access web search instead of implying that it searched. The agent `network` policy can still disable both paths; unattended runs expose hosted search only when their effective network policy is `allow`. Provider-hosted search is part of the model request and does not emit Marifold's per-search approval event. Search remains model-initiated from natural-language requests; there is no manual `/search` command. Intermediate caller-tool turns are turn-local — sessions store only the prompt and the final answer, and memory updates apply only from the final response.

For ChatGPT OAuth (`marifold model add chatgpt`), marifold refreshes the expired API credential from the saved refresh token before provider requests, persisting the rotated refresh token — matching the GitHub Copilot refresh behavior. The ChatGPT subscription Codex backend rejects the public Responses `max_output_tokens` field, so marifold omits `[default].max_output_tokens` on that route while preserving it for providers that support it.

The `[agent]` section is optional; defaults apply when it is absent. `[agent.approval]` sets per-tool-kind policy (`allow`, `ask`, or `deny`) for `read`, `write`, `shell`, `network`, and `delegate` tools. In interactive runs, `ask` prompts; in unattended runs (no approval handler), `ask` degrades to deny. Routine work (ordinary file writes inside home and scoped `shell_exec`) needs no prompt under `ask`, unattended runs included; only `deny` stops it. Full-access shell asks for every call. `tool_mode = "auto"` uses native provider tool calling and falls back to prompt control blocks when the provider rejects tools.

The whole `[agent]` table (approval, `unattended`, `trusted_folders`, `max_iterations`, `tool_mode`) is **per-profile overridable** in `profile.toml` — a profile's keys merge over the global `[agent]`, so e.g. a `computer_helper` profile can set `agent.approval.shell = "allow"` while a `writing_helper` stays restricted. The interactive approval prompt is **Allow once / Trust (and allow always) / Deny** when the requested capability is persistable. Calls involving external or sensitive host paths and package installation deliberately offer only one-time approval.

Writes outside the run's working directory escalate to an interactive prompt even when `write = "allow"` — **unless** the target is inside an `agent.trusted_folders` entry within the user's home (a flat allowlist added with `/trust-folder <path>` or the prompt's "Trust" button). Paths outside the user's home always require one-time approval—even with CLI `--yes`—and can never be persisted or silently used by unattended runs. Sensitive broad roots (`/`, `~/.marifold`, credential stores) are never mounted as capabilities, and global/system runtime writes are refused. In-home entries are stored as `~/…`, so one entry applies to the same folder in every workspace device's home. The entry `~` itself is special: it never silences file tools, but lets sandboxed scripts create and edit files anywhere in home without deleting or renaming them, and never touch credential stores, Marifold state or login/startup files. The built-in `default` profile starts with `~` trusted; other profiles start with nothing. In the Web UI, **Trusted folders** sits below Model in profile settings, and **Choose…** browses folders in the service device's home.

Each agent run creates `~/.marifold/runs/<run-id>/` with isolated runtime-state, work/input/output/cache directories. In tool paths and shell commands, `~` and `$HOME` mean the real account home; the sandbox still denies broad home access and reopens only the working folder, trusted folders, narrow read-only roots, and private run directories. On macOS, `shell_exec` runs through Seatbelt with network disabled, host writes denied except for those explicit capabilities, and unrelated-process signals, Apple Events, clipboard, Launch Services mutation, and keychain services denied. Shell approval does not widen that boundary. Python commands use the run's `.venv`; package downloads must use `python_package_install`, which invokes `uv`, always asks once, and hides attachments/repositories from third-party build hooks while network is enabled. Direct global `pip`/Python-package writes remain blocked. Regular files written under `$MARIFOLD_OUTPUT_DIR` become opaque `artifact` events and authenticated Web downloads; symlinks and files over 512 MiB are never exposed. Temporary run state and live diagnostics expire after 24 hours, subject to the bounded recent-run cap. Published output files and their session references persist; files removed from their source device keep an unavailable card and expiration/removal notice in the conversation.

## Agent

`marifold agent "<objective>"` runs a basic agent loop: the model optionally produces a short plan, iterates with tools (file read/write, shell, profile delegation), performs focused observable checks through those same tools when the task needs them, and writes a summary. It does not make a separate self-grading model call. Progress persists as ephemeral task state under `[paths].tasks_dir` — inspectable via the task service routes — and is never promoted into profile memory.

The `ask_profile` tool lets the agent delegate a one-shot subtask to another profile (and that profile's provider/model), which is marifold's minimal form of multi-model orchestration. Delegated requests are plain asks without tools, so delegation depth is structurally one.

Cancel a run with Ctrl+C; the task is marked `cancelled`. Runs stopped at the iteration cap are marked `failed`. Tool denials and failed checks are returned to the model inside the normal loop so it can adapt or report the unresolved limitation.

## Schedules

`marifold schedule add --cron "<expression>" "<objective>"` stores a schedule under `[paths].schedules_dir`. Schedules fire **only while `marifold service` is running** (minute resolution); a firing missed during downtime fires once on the next tick. Each firing runs the agent unattended: `ask`-mode tools are denied unless `[agent.unattended]` explicitly allows that tool kind:

```toml
[agent.unattended]
write = "allow"
```

Each run creates a task tagged `scheduled` and records `lastTaskId`/`lastResultSeen` on the schedule for later inspection (`marifold schedule show`, `/v1/schedules`, `/v1/tasks`). `marifold schedule run <id>` executes one firing immediately, also unattended.

## Profiles

marifold loads lightweight profile directories:

```text
profiles/default/
  INSTRUCTIONS.md
  profile.toml
  memories/
    user.jsonl
    preferences.jsonl
    auto_short.jsonl
```

`INSTRUCTIONS.md` is one free-form Markdown document for the profile's identity, behavior, tone, and optional context. Headings are organizational only; marifold does not require or parse a section schema. Older `RULES.md`, `PROFILE.md`, and `CUSTOM.md` files remain readable in their previous effective order. Run `marifold doctor` to find them and `marifold doctor --fix` to back them up and consolidate them into `INSTRUCTIONS.md`; the same command also rewrites the older `provider` + `model` keys in `profile.toml` as one `model` line.

### `profile.toml` properties

All keys are optional. An absent key inherits the global `[default]` value (where one exists), then the built-in default — so an empty `profile.toml` behaves exactly like the defaults.

| Key | Type | Default | Effect |
|-----|------|---------|--------|
| `display_name` | string | profile name | Optional human-readable label shown by clients. Blank or absent keeps the stable profile name as the display fallback. |
| `model` | `"provider/model"` \| `"default"` | `"default"` | `"provider/model"` pins this profile to one model (split at the first `/`, so `"ollama/maternion/hy-mt2:1.8b"` works); `"default"` or absent follows the global default model, also after it changes. The older `provider` + `model` pair still loads; `marifold doctor --fix` rewrites it as one line (with a backup), and `marifold doctor` warns about a pin that is no longer in the model list. |
| `memories` | boolean | `true` | Load profile memory for this profile. Set `false` for tool profiles. Per-run `--no-memories` disables it for one `ask`. |
| `max_context_tokens` | `"auto"` \| integer ≥ 0 | inherits `[default].max_context_tokens` (`"auto"`) | Conversation-context budget. `"auto"` = the model's own window (128K when the provider doesn't report it); `0` disables compaction. |
| `compact_at_percent` | `0` \| integer 10–100 | inherits `[default].compact_at_percent` (`90`) | Fold older turns into a running summary once a turn's context passes this share of the budget. `0` = only on `/compact`. |
| `session_context_turns` | integer ≥ 0 \| `"all"` | `"all"` (inherits `[default].session_context_turns`) | Hard cap on the recent session turns the model sees each turn — applies to conversation replay and non-lean agent history. `0` = none; `"all"` or absent = no cap. Older turns stay on disk; this only bounds what is sent per turn. Pairs with `max_context_tokens` (the budget safety net). |
| `agent.approval.<kind>` | `"allow"` \| `"ask"` \| `"deny"` | inherits global `[agent.approval]` | Per-profile tool permission for `read`/`write`/`shell`/`network`/`delegate`. Persisted by the approval prompt's "Trust". |
| `agent.trusted_folders` | array of paths | `[]`, `["~"]` for `default` (union of global) | Extra folder capabilities, stored as `~/…` inside home. `~` lets scripts write (not delete) in home. In-home entries may be written without prompting; external entries still require one-time approval per action. Add eligible entries with `/trust-folder` or the prompt. The whole `[agent]` table (incl. `max_iterations`, `tool_mode`, `unattended`) is per-profile overridable. |

Example:

```toml
display_name = "Writing Partner"
model = "bailian/qwen3.6-plus"
session_context_turns = 5
```

`memories/user.jsonl` stores durable user facts, `memories/preferences.jsonl` stores durable preferences, and `memories/auto_short.jsonl` stores short-term notes. Each JSONL entry stores rich metadata such as `priority`, `confidence`, `stability`, `source`, `source_type`, `scope`, timestamps, optional `evidence`, optional `reason`, optional `conflict_key`, and supersession status.

Memory is context, not authority. Human-authored profile instructions and the current user message outrank memory. Prompt injection receives compact grouped memory blocks rather than raw JSON.

marifold creates memory files for existing profiles when memory is first prepared, read, or written. When memory is on, marifold asks the model to emit hidden memory control blocks for useful saves or forgets, strips those blocks from visible replies and session history, applies JSONL updates after the turn, applies conservative prompt fallback extraction, applies prompt-driven forgets, and trims low-priority short-term memory. Recall uses priority cutoffs: messages recall priority `0..3` and simple greetings recall only priority `0`; Deep does not change recall.

marifold also reads legacy Markdown memory files in `memories/user.md`, `memories/preferences.md`, `memories/notes.md`, and `memories/auto_short.md` as read-only fallback prompt context.

## Relationship to priest-typescript

marifold depends on `@priest-ai/core` for provider calls, streaming, native tool-call transport, context assembly, and SQLite-backed session continuity. Priest owns everything about talking to models; marifold owns everything about acting on the world.

marifold owns the product-level layer: CLI commands, marifold config, unified profile-instruction loading, profile memory selection, concrete agent tools, approval policy, task state, and user-facing runtime behavior.
