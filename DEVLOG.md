# DEVLOG

Cross-session development log. Newest first. Keep entries short: what shipped, what was verified, what's open.

## 2026-12-25 — v0.111.1 — Workspace journal recovery

- The 100,000-operation limit now covers the last 24 hours. Older session lease renewals no longer block new sessions, and stored request IDs still prevent duplicate execution.
- Verified the capacity boundary and replay protection across restart, plus session takeover through a loopback bridge with 100,000 expired entries. The OrbStack guest was stopped and the local harness was unavailable.

## 2026-12-23 — v0.111.0 — Daily and Work model presets

- Web Settings → Models brings model setup, saved models and the default mode together. Daily and Work have separate reasoning preferences. The composer remembers manual overrides per conversation in the browser and respects profile pins.
- Hosted and paired workspaces can save all four preset preferences while provider endpoints and credentials stay host-only. The user confirmed saving works from their laptop.
- Validation included lint, workspace typechecks and builds, targeted core, Web and service tests, and an isolated host and guest using a loopback bridge. First-launch onboarding remains open.

## 2026-12-22 — v0.110.1 — Shared development guidance

- Updated `AGENTS.md` with checkpoint conventions, CLI wording, architecture maintenance, and instructions for keeping local and cross-device tests isolated from personal data.

## 2026-12-22 — v0.110.1 — Unknown computer state when Docker is unreachable

- **Core**: with Docker not answering, a recorded computer was reported `missing` ("Not created"), also to workspace guests. It is now `unknown`.
- Validation: build, lint, `AgentComputer.test.ts` 12/12.

## 2026-12-22 — v0.110.0 — `marifold session repair`

- **CLI**: backs up `sessions.db` (with its `-wal`/`-shm`) before anything opens it, rebuilds it with `sqlite3 .recover`, or row by row when that fails, and swaps it in only after `PRAGMA integrity_check` passes and the user confirms. `--reset` starts empty. It refuses while the service runs or a session is held. `doctor` now points to it.
- Validation: typecheck, build, lint; all package tests (core 717, web 316, service 117, TUI 150, CLI 36, client 14, bridge 7). The built command in a temporary `HOME` on a deliberately damaged database: refused while the service ran, changed nothing when declined, recovered 60 sessions and 2367 of 2400 turns, and `doctor` then passed.

## 2026-12-22 — v0.110.0 — Artifact zip, mention highlighting, end-to-end fixture

- **Web** artifacts: a version of several files downloads as a zip, built in the browser (`fflate`) from its view ticket, so it works for a guest too. `POST /v1/artifacts/:id/view` now returns `files`.
- **Web** highlighting: message bubbles mark every `@` mention, not only a leading one; a name no longer takes the punctuation after it, in the composer either.
- **Tests**: the Playwright fixture runs with a temporary `HOME` and no longer writes under `~/.marifold/runs`. The "Connection switches" test takes over the session an earlier test's guest still holds.
- Validation: lint, typecheck, build; all package tests (core 711, web 316, service 117, TUI 150, CLI 36, client 14, bridge 7); Playwright 10/10. In Chromium against a temporary service: a two-file artifact downloaded as a zip with both files, and the previous batch's profile rename worked.

## 2026-12-22 — v0.110.0 — Small fixes: queued artifacts, busy error, profile rename

- **Web**: a prompt typed during a reply keeps the artifacts picked with `@[`; during an agent run such a message waits for the next turn (it was refused with the `@device` warning, since `@[` matched as a mention).
- **Core** (`RunRegistry`): a run that cannot start reports its `MarifoldError` code and message (`SESSION_BUSY`) instead of `RUN_PUMP_FAILED: MarifoldError: …`.
- **Web**: Settings › Profiles renames a profile (the existing service route); not offered for `default`.
- Validation: lint, typecheck, build; all package tests (core 711, web 313, service 117, TUI 150, CLI 36, client 14, bridge 7). Rename and the queued-artifact path were not tried in a browser.

## 2026-12-22 — v0.110.0 — A restart no longer locks the session

- **Fix** (`SessionLeases.close`): a stopping process released client leases but kept its run claims, so the restarted service answered `SESSION_BUSY` in a session that had a run for up to a minute.
- Validation: lint, typecheck, build; all package tests. Reproduced before the fix and gone after it with a real background service in a temp `HOME` (mock model that never replies, `service restart` during the run).
- Open: a killed or crashed process, or a shutdown forced after its grace period, still holds the claim until it expires.

## 2026-12-22 — v0.109.0 — Agent computer: moves, image reuse, preparation

- **Why**: the user moved to a new Mac with a different user name. The containers and `~/.marifold` came over, but Settings showed the agent computer as not created (its ID was a hash of the config path); once found, the first command sat for minutes on a silent image build, which then failed on one `502` among 495 packages.
- **Core** (`computer/`): the ID is stored as `instance` in `agent-computer.json` (on create, or for older computers once the container under that ID has answered) and wins over the path hash; Remove keeps it. A computer moved before that needs it added by hand (`docs/agent-computer.md`, Moving to another Mac). The service builds a missing image at startup (`prepareImage`, from `onReady`); the build and the egress replacement are shared by concurrent callers. New `tool_progress` event while a `computer_*` call waits on a build. Built images carry a recipe label (base image, Dockerfile, egress files) and a missing version tag goes to an image with the same recipe. The package install is tried three times.
- **Web / TUI / CLI**: show the progress text on the running tool row or status line. Text remove buttons in Settings are the size of the other actions.
- Validation: lint, typecheck, build; all package tests (core 709, service 117, web 310, TUI 150, CLI 36, client 14, bridge 7). The new `RUN` line in an offline container with a fake `apt-get`: two failures pass, three fail; no full image build was run with it. Live on the user's Mac: the computer was found again, the progress text showed, and a command ran in it.
- The changed `RUN` line misses the old build cache and older images have no label: the first upgrade to this version downloads once more (the user's image was labelled by hand).
- Open: a service stopped during a run leaves the session locked for up to a minute (`SESSION_BUSY`).

## 2026-11-23 — v0.108.1 — Node.js 26 support

- `engines` is now `>=24.0.0 <27` in every manifest that had it, and `.nvmrc` is 26.13.0 (the user's Node). README and AGENTS.md say Node.js 24 or 26.
- **Fix**: `marifold workspace bridge prepare` failed on Node 26: its `fs.cpSync(…, { errorOnExist: true })` into the freshly created target folder now refuses the existing destination root. It copies the template entry by entry instead; still never overwrites an existing folder.
- Web tests: Node 25+ defines its own global `localStorage` (undefined without `--localstorage-file`), which hid jsdom's and broke 48 tests (`reading 'clear'`). `apps/web/vitest.config.ts` passes `--no-experimental-webstorage` to its workers (Node 24 accepts the flag too).
- Validation: lint, typecheck, build; all package tests pass on both Node 26.13.0 and 24.18.0.

## 2026-11-23 — v0.108.0 — Full access per profile

- **Why**: from the office, the user asked Home's `default` profile (in Home's workspace, through the bridge) to check and restart Home's Tailscale. Home was device-wide `scoped`, so `shell_exec` could not see processes or reach the Tailscale service, no approval prompt appeared, and `shell_job_status` returned only `{"mode":"scoped"}`; the agent mistook Home for a remote device, then guessed at Web settings for several turns.
- **Core** (`agent/DeviceExecution`): `policy.json` is now `{ profiles: { <name>: scoped|full } }`. `mode(profile)`: explicit entry, else `full` for `default` (`FULL_ACCESS_DEFAULT_PROFILE`) and `scoped` for others; no profile (a request delegated from another workspace device) is always scoped; a damaged policy scopes every profile, and replacing it keeps `default` scoped. The old device-wide `{ mode }` is ignored. `start` takes `{ profile, password }`; the job request records the profile and the worker rechecks it (`modeFromPolicy`). `ShellExecTool`, `SudoExecTool` and `ShellJobStatusTool` take the run's profile (`MarifoldRuntime.createDefaultToolRegistry`); `WorkspaceExecutor` passes none. `fullAccessOffMessage` names `marifold execution mode full --profile <name>`, and `shell_job_status` returns it as `enable` when scoped. `FilePolicy` blocks agent writes inside any `workspaces/device-execution` folder and moving or trashing the default one or a folder above it, even with approval. The delegation prompt says delegated work is always scoped.
- **CLI**: `marifold execution mode` lists every profile's mode; setting one requires `--profile <existing profile>` (no all-profiles switch). `execution tailscale restart` no longer checks the mode (the CLI cannot know a profile; agents reach it only through a full-access job).
- **Service / Web**: `GET /v1/device-execution` returns `{ device, profiles: [{ name, mode }] }`; `PUT` needs `{ profile, mode: "scoped" }`. Settings › This device lists profiles with **Turn off** or the enable command.
- **Removed**: delegated full access and `sudo_exec` on another device (Home → MacBook Pro restarts, closing apps on a guest). Use the device's own profile through a workspace it hosts. The git-ignored OrbStack harness `run-full-access.cjs` relies on delegated full access and needs rework.
- Validation: lint, typecheck; tests core `DeviceExecution`/`FilePolicy`/`SudoCredentials`/`AgentTools`, service `MarifoldWorkspaces` (guest using the host's workspace gets full access and sudo on the host; host→guest and guest→guest delegation are refused before any prompt) and `MarifoldServiceSecurity`, Web `config`. The user restarted Home's real service and confirmed the flow works. Not run live on the OrbStack guest.
- Deferred: asking another device's own profile to act (agent-to-agent through the bridge) — rejected as too complex for now, since approval on the requesting side would recreate delegated full access. Reaching a device's own profile means opening a workspace it hosts.

## 2026-10-28 — v0.107.0 — Artifacts: library, viewer, projects and workspaces

- **Library** (`core/src/artifacts`): `ArtifactLibrary` in `artifacts/` beside `sessions.db` (own `artifacts.db`; `items/<id>/v<n>/` immutable versions staged and renamed before their rows commit; ids are 10 base32 characters). Versions, restore (copied as newest), folders (category rows; deleting one makes its artifacts Unfiled), unread, Recently deleted for 30 days (purged hourly by the service). Limits are constants: 25 MB and 500 files per version, 1 GB per library. Deleting a project detaches its artifacts.
- **Profiles**: `list_artifacts`, `read_artifact`, `save_artifact` in top-level Web and remote TUI runs (`WorkspaceRuns.artifacts`), scoped to the session's, the project's, and referenced artifacts: `@[Title]` mentions (new `artifactMentions` in `agent/Mentions` and its client copy) and picked composer chips (`POST /v1/runs` `artifactIds`). Profiles create an artifact only when the user's message asks for one: `asksForArtifact` (the text says "artifact", or names or picks one) sets the run's `mayCreate`, and without it `save_artifact` refuses a new artifact (new versions of artifacts in scope stay allowed). In the user's test, prompt wording alone ("a report, page, or document to keep", then an explicit "only when the user asks") still let the profile save unrequested three.js pages, following earlier saves in the session. `save_artifact` takes `dir` or listed `files` from the output folder, on the host or a guest (new `executor.artifact` `{ list: true }` lists a guest's stored output folder without ending the run), needs no approval, keeps the user's title and folder on a new version, skips hidden files, and emits the new `artifact_saved` event (`artifact` stays the run-output event).
- **Service**: `/v1/artifacts…` and `/v1/artifact-folders…` (`ArtifactRoutes`), **Save as artifact** from a run output (credited to its profile, session, project); view tickets (`ArtifactViews`) at `/v1/artifact-views/<ticket>/` with a sliding 1 h expiry (12 h max), the only paths that pass the Security hook with `Origin: null` and no token, served with a sandbox CSP (scripts and popups, never same-origin) limiting every source to the ticket prefix. New codes `ARTIFACT_INVALID` (400), `ARTIFACT_LIMIT` (413), `VIEW_EXPIRED` (410).
- **Workspaces**: the artifact routes and view-ticket GETs are forwarded; a guest re-issues `POST …/view` as its own ticket (`issueRemote`), serving each file fetched from the host's ticket over the bridge under the CSP for its own origin, with its own media types.
- **Web**: an **Artifacts** tab (folders sidebar, list, viewer; phones show list or viewer) and `ArtifactViewer` (sandboxed iframe for HTML; Markdown through the app's renderer with bundle-only images, the only place Markdown images load; versions and restore, folder, rename, open in a new tab, download, open session, delete and Put back). Run cards show saved-artifact chips that open the viewer in a resizable right column (phone: a sheet); HTML/Markdown outputs get **Save as artifact**, once per output: each artifact records the output it came from (`source_output`: the file Save as artifact read, or the entry of a profile's save), the route returns that artifact instead of a copy (also one of the run's older artifacts with an identical entry file, which it then records), and the row shows a disabled **Saved as artifact** (its chip opens it), so the button is live only for outputs the profile did not save; `@[` opens a library picker in the composer. A project's Assets column gains an **Artifacts** card. The Artifacts tab sits between Projects and Apps. Fixed on the way: the phone tab bar's grid had three fixed columns, so a fourth tab wrapped. From the user's test: repeated Save as artifact clicks made copies, chips listed newest first, and the viewer's folder select showed a tiled, oversized chevron in the dark theme (its `background` shorthand reset the base chevron's size and repeat).
- Validation: lint, typecheck, build; tests core 702, service 117 (CRUD and folders, the view serving `Origin: null` under the ticket CSP with `..`/`%2e%2e` refused, everything else still refusing `Origin: null`, sliding expiry, an end-to-end `save_artifact` run, Save as artifact, a paired guest listing the host's library and serving a re-issued view), Web 309 (viewer sandbox attributes, bundle-only Markdown images, the `@[` picker, the `artifact_saved` fold, the project Artifacts card), TUI 150, CLI 36, client 14, bridge 7. Real Chromium against a temp service: origin `null`, storage and the parent blocked, module script, `fetch('data.json')` and `@font-face` work, `/v1/sessions` and remote images blocked by CSP. Live on the OrbStack guest (`run-artifacts.cjs`, temp `HOME`, mock model): a project made from the guest; painter executing on the guest saved a bundle with `dir` (hidden file skipped) and one with listed `files` into a new folder; Save as artifact read a guest run's output; rename, delete and Put back through the guest; the guest's re-issued view served without a token to `Origin: null` with its own origin in the CSP (a file name with a space, 404 for the hidden file); Chromium ran the page from the guest (origin `null`, storage blocked, `fetch` within the bundle, the SVG loaded, `/v1/sessions` blocked); deleting the project kept its three artifacts, detached.
- Open: a large file through a throttled bridge was not tried (each view file is one bridge request, up to the 25 MB version limit); a later run's new-version chip shows only live, not after a reload; queued prompts drop picked `@[` chip ids (the text mention still resolves by title); Telegram delivery and zip download are the polish step; scheduled delivery is step 3 with the Schedules module (`docs/schedules.md` first).

## 2026-10-28 — v0.106.0 — Artifacts design agreed

- **`docs/artifacts.md`** (design, not built): one artifact library at `~/.marifold/artifacts/` (own `artifacts.db`; each artifact a folder bundle named by a short id, a full copy per version; folders are category rows, never directories) for profiles in any session, project, or schedule. Profiles save with `save_artifact` from their output folder (no approval; versions keep old content) and see only their session's, their project's, or `@[title]`-mentioned artifacts (`@[` is a new token beside `@name`; the user's own Skills use `#`). Viewer: CSP sandbox without `allow-same-origin`, every source limited to the version's bundle (no CDNs or remote images), `/v1/artifact-views/<ticket>/` with a sliding expiry, the only route answering `Origin: null`; Markdown rendered by the app. Schedules can deliver into a folder (code files it, `Keep latest N` prunes only untouched delivered ones into Recently deleted). Plan: library and viewer → projects and workspaces → scheduled delivery → polish.
- `docs/projects.md` and `docs/roadmap.md` no longer describe artifacts as project assets.

## 2026-10-28 — v0.106.0 — Settings › Channels (Telegram)

- **Web** (`screens/config/TelegramPage.tsx` at `config/channels/telegram`, local client like This device): one page per channel, so its cards (**Bot**, **Allowed users**) are Telegram's own; a channel list like Providers comes with a second channel. Status (Connected as @bot, Connecting…, "Can't reach Telegram since … : fetch failed (ETIMEDOUT)", Restarting after the current reply, Off, Needs a bot token), on/off, profile, a write-only bot token field (placeholder says where the current one comes from), proxy, allowed user ids (add, remove, **Send test message**), and recently ignored senders with **Allow**, so finding your id is "message the bot, press Allow". Refreshes every 5 s while open. `Toggle`/`EditableText` moved from `WebSearchPage` into `SettingsFields.tsx` to be shared.
- **Core**: `TelegramChannel` (`channels/TelegramChannel.ts`) now owns the bridge (`MarifoldRuntime.createTelegramBridge` removed): validates and saves edits (profile must exist, positive ids, http/https proxy, BotFather-shaped token; a pasted token replaces `bot_token_env`), edits `[channel.telegram]` in place so profile, allowlist and proxy reach the running bridge at once, and restarts it only for a token or on/off change, waiting for a reply in progress (`whenIdle`). `TelegramBridge.status()` reports polling, busy, `botUsername` (getMe after the first good poll), `lastPollAt`, the current poll error and its start, and the last 10 ignored senders; its log and errors redact the token. `sendTest(chatId)`; new `CHANNEL_ERROR` (502).
- **Service**: `GET`/`PATCH /v1/channels/telegram`, `POST /v1/channels/telegram/test` (`ChannelRoutes.ts`); not in `workspaceApiPath`, so never forwarded. Telegram settings stay out of `/v1/config`.
- Open: switching the profile keeps the chat's `tg-<chatId>` session, which stays listed under the profile that started it (as with `channel telegram setup`); `service status` / `state.json` still report the bot profile from startup.
- Validation: lint, build, typecheck; tests core 684 (a token change waits for the reply in progress, then restarts), service 111 (token never in a response or error; allowlist and proxy edits keep the same poll, a new token aborts it and polls with the new one; test message to an allowlisted id, 400 for others, 502 with the /start hint for "chat not found"; channel routes not forwarded), Web 304 (`TelegramPage`: status with the poll error, Allow on an ignored sender, token field saved and cleared, test message), TUI 150, CLI 36, client 13, bridge 7. Smoke with a temp `HOME` and the built CLI: GET before setup, a first PATCH creating `[channel.telegram]` with allowlist and proxy, a malformed token refused without echoing it. Not covered: the page was not opened in a browser (visual acceptance is the user's), and a real bot was not driven through it (the user's real service was left alone).

## 2026-10-28 — v0.106.0 — Telegram proxy setting and visible bridge errors

- **Fix**: the Telegram bridge reached Telegram only through `HTTPS_PROXY`/`HTTP_PROXY` in the service's environment, so a service started from a shell without them (here, without the user's `fq` alias) polled directly, timed out on every request where Telegram is blocked, and answered nothing, while `service.log` still said "Telegram bridge active". `[channel.telegram].proxy` now sets the proxy (the env remains the fallback); the loader, the `ConfigManager` rewrite and `channel telegram setup` keep it.
- **Logging**: bridge and scheduler messages went to the Fastify logger, which is off unless `--log`. `MarifoldServiceOptions.backgroundLog` now takes them, and the CLI writes them with a timestamp to stdout, which is `service.log` for the daemon. A poll error is logged once until it changes, then "Telegram polling recovered."; errors include fetch's `cause` code (e.g. `fetch failed (ETIMEDOUT)`), and a poll error without a configured proxy suggests setting one.
- Validation: lint, typecheck, build; tests core 683 (proxy parse and rewrite round trip; bridge calls use a `ProxyAgent` from the configured proxy with the env cleared, which fails without the change), service 108, CLI 36. Live: with the proxy env cleared, a direct Node fetch to `api.telegram.org` fails with `ETIMEDOUT` (DNS answers a blocked address) and `getMe` through `proxyDispatcher("http://127.0.0.1:7890")` succeeds.
- Open: no Channels section in Web settings yet (token, allowlist, profile, proxy are `config.toml` / `marifold channel telegram setup` only).

## 2026-10-27 — v0.105.0 — Queued prompts in the Web composer

- **Queue** (`screens/agent/usePromptQueue.ts`, `state/promptQueue.ts`): while a reply is in progress the composer keeps **Send** beside **Stop**, so guidance can be sent from a phone too (Enter adds a line there). What is sent is listed above the composer as **Queued**, oldest first (the usual term in Claude Code and Codex; one label, since whether a run takes another step is not known ahead). On a running agent it is steering: it leaves the list when the run reads it (the run card shows it, as before) and **×** withdraws it until then. During a chat reply, or left unread when a run ends (Stop included, and the final answer, which never reads queued guidance), the queued prompts go out as one message joined in the order typed once the session is idle, so nothing typed is dropped. Attachments wait until the reply is done.
- **Service**: `POST /v1/runs/:id/steer` returns the note's `id`; `DELETE /v1/runs/:id/steer/:steeringId` withdraws it (`withdrawn: false` once read or after the run ended). `RunRegistry.withdrawSteering`.
- Validation: lint, typecheck; tests core 682, service 108, Web 303 (queue settling and joining, Send beside Stop with the list and its remove button). Preview (headless, host page, the mock now pauses on a question for "ask me"): Send and Stop both shown, two notes queued, one withdrawn, the run read only the other ("guidance read: GUIDE-one"), the list emptied; then two notes queued on a paused run and Stop sent them as one "GUIDE-three / GUIDE-four" message.
- Not covered: a page reload loses its list (guidance already queued on the service still reaches the run, but unread leftovers are not sent); a run executing on another workspace device was not tried.

## 2026-10-27 — v0.105.0 — Editing a reply in a reopened session

- **Fix** (Web, all sessions): editing a message in a session reopened from the list or a reload showed "While you were away" for the answers the edit replaced. A saved reply matched to its finished run on load now keeps the run's id (`matchedRunId`, `state/thread.ts`) even when the run made no files and so gets no card, and an edit or a discard marks those runs seen with the ones whose cards it removes.
- `TODO.md` now lists the Projects follow-ups after v1: the deferred group chat, Teams, TUI projects and asset search, plus the smaller gaps (no ETag through the workspace proxy, only a leading `@` highlighted, "In assets" as a guess, turning full access on from a native app).
- Validation: lint, typecheck; Web tests 300 (the reload test now also edits the message and checks the matched run is discarded).

## 2026-10-27 — v0.104.0 — Projects slice 6c: assets in the Web UI

- **Assets column** (`screens/agent/ProjectAssets.tsx`, `ProjectAssetsPanel.tsx`, `useProjectAssets.ts`, `lib/projectAssets.ts`): in a project session an **Assets** toggle beside the Agent/Apps switch shows a 316px column of collapsible cards beside the conversation (remembered); below 1100px it opens over the conversation only when asked and closes on a press there, since it would cover the composer. **Assets** shows the count and storage used of the limit (warning color and a note on what fits at 90%), stored rows (version, size, who saved it; download, versions with their downloads, rename, describe, upload a new version, delete with all versions) and linked rows (`@device/path` and why it cannot be read now; rename, describe, remove link). Its **+** uploads files (18 MB each, checked before encoding) or opens the link sheet. **Outputs** lists the session's run outputs from `GET /v1/runs?sessionId=`, each **In assets** or **+ Add to assets**. Files dropped on the column upload; dropped on the conversation they still attach.
- **Link sheet** (`LinkAssetSheet.tsx`): device (this device first; offline or execution off marked), path on it, name (the path's last part by default), description; Browse lists the host's folders and switches the device to the host. `/v1/execution-devices` now also returns `deviceId`, the device that asked.
- **Phones**: a folder button in the session's navigation bar opens the cards in a bottom sheet (44px targets); the project's session list shows the Assets card. **Project settings** gain the storage limit (MB or GB, Use default sends `null`) with a usage bar.
- **Service and core**: assets list `runIds` (runs whose outputs became any version); Add to assets credits the run's profile as `savedBy`; listed links carry `unavailable` (`offline`, `execution-off`, `removed`).
- **From the user's test**: the card headers lost their hover background (they read as bars, not buttons; keyboard focus still shows). Speakers dismissed since show in monochrome on project session rows (`ProfileStack` `inactive`) and above their replies (`ProfileLabel` `inactive`), titled "no longer in this project". **Fix** (all sessions, since v0.101.0): a model that fills every schema field sent `shell_exec` with `write_folder: ""`, which was refused as an invalid folder before any approval prompt, so the reply said execution was blocked. `""` and `null` for `write_folder` and `access` now mean left out. **Fix**: a scoped `osascript` to Keynote failed with "Application isn't running" (`-600`, how macOS reports the sandbox's Apple Event denial), so the profile retried it five ways and blamed Keynote. `shell_exec` now says scoped commands cannot control applications and that this needs full access, and such a failure's result says so, telling the profile to ask the user to run `marifold execution mode full` when full access is off. **Settings › This device** (new, `DevicePage`) shows the serving device's full-access mode with the command to copy, and turns it off (`GET`/`PUT /v1/device-execution`, off only, not forwarded by the bridge); turning it on stays local. The Assets column is resizable by its left edge like the sidebar (280px at least, width kept), with padding on its left so the thread's scrollbar no longer touches the cards (`ResizableSidebar` `side="right"`, `minWidth`).
- Deviations (`docs/projects-plan.md`): upload progress is indeterminate (fetch reports none); downloads load whole before saving, with "Downloading…" on the row; Browse lists only the host's folders; "In assets" is a name-and-run guess.
- Validation: lint, typecheck, build; tests core 682, service 108 (`deviceId` for a guest and the host, `savedBy` and `runIds` after Add to assets, `/v1/device-execution` off only and not bridged), Web 300 (helpers: sizes, link targets, the In assets guess, outputs of top-level runs only, limit parsing, the upload cap; the panel adds an output from its run and links a typed path on another device by id), TUI 150, CLI 36, client 13, bridge 7. Two-device preview from the guest page (headless Chromium): upload and download of 3 MB through the 2000 kbps bridge (about 40 s each way), a link on the guest, Browse tagging the host, Add to assets on a run output and after a reload, versions and rename, the overlay at 1000px, the near-limit note and Use default, the phone sheet and session-list card, and a file dropped on the column uploading without attaching; at 1000px the column starts closed, opens from the toggle, and closes on a press in the conversation. The preview's write approval is now `ask` and its mock writes a file for "make a file".

## 2026-10-27 — v0.104.0 — Projects slice 6b: linked assets

- **Links** (`ProjectAssets.link`, `projects/ProjectLinks.ts`): a file or folder on a workspace device, kept as an asset row with `kind`, `device_id` (absent for the host) and `path` (`~/…` or absolute, without `..`). Tables from 6a gain the columns on first use. Names are shared with stored assets; one device path is linked once. Links have no versions or content, count nothing, and refuse uploads or saves under their name.
- **Where a run reads them**: the manifest and `list_assets` list links under their own heading with `@device/path` and a note: the run's own file tools when it executes on that device, `delegate_device` to an online device with execution enabled, or why the device cannot be reached. `read_asset` on a link answers with the same note. The links on the execution device become `linkedFolders` for `createRunWorkspace`, through the runtime option on the host and `executor.prepare` on a guest. The device checks them again and drops roots, home, app state, denied roots, and anything holding or inside a sensitive or startup root; what remains is read-only. Runs that `delegate_device` starts now carry the parent's `projectId`.
- **Routes**: `POST /v1/projects/:id/links` with `target` as `@device/~/path`, `@device/` and an absolute path, or a bare path on the sending device; asset lists give links `deviceName` and `available`.
- Validation: lint, typecheck, build; tests core 681 (target parsing, links beside stored assets, the 6a table migration, where each run is told to read a link, the grant filter in `createRunWorkspace`, on a guest's `executor.prepare`, and in a host project run's workspace), service 107 (a guest links its own folder and a host path, a guest-executed project run is told to read it with its own tools and does), Web 291, TUI 150, CLI 36, client 13, bridge 7. Live on the OrbStack guest: `run-projects.cjs` now has the guest link `~/linked-notes` (stored with the guest's id), refuses the same path again, and runs a host turn that delegates to the guest; the child run carried the project, its manifest said "on this run's device", and it read the file. Not checked live: the macOS sandbox effect of the grant (the guest is Linux, where scoped shells are not sandboxed).

## 2026-10-27 — v0.104.0 — Projects slice 6a: stored assets

- **Store** (`projects/ProjectAssets.ts`, `ProjectStore.assets`): assets by name (unique ignoring case) with versions, content written once per project as `projects/<id>/assets/<sha256>` (staged, renamed into place after the rows commit), a per-project limit (`marifold_projects.asset_limit_bytes`, 100 MB default, 1 MB to 1 TB) counting distinct content once, and a 25 MB cap per version (the bridge's 40 MiB message limit). Deleting an asset removes content nothing uses; deleting a project now removes its whole folder.
- **Agent tools** (`projects/ProjectAssetTools.ts`) for each speaker's run (`RunStartInput.projectId`, internal), in all three `WorkspaceRuns.createRunner` branches: `list_assets`, `read_asset` (text inline, images shown to the model, other binaries copied into the work folder on the host, refused on a guest), `save_asset` (a file in the run's output folder, read locally or over the bridge by artifact id, or text; routine, so no prompt unless writes are denied). The manifest (names, types, sizes, versions, descriptions) is read as each speaker's runner is created, so a later speaker sees an earlier one's save.
- **Routes** (`service/ProjectAssetRoutes.ts`): list with usage, upload, `from-run` (Add to assets, from any device), versions, content as a download, rename/describe, delete; `assetLimitBytes` on project get/patch; errors `PROJECT_ASSET_NOT_FOUND` (404) and `PROJECT_ASSET_LIMIT` (413). Uploads are base64 JSON, so about 18 MB of file under the 25 MB request limit. A profile rename relabels the asset versions it saved.
- Validation: lint, typecheck, build; tests core 674 (versions, dedupe, limit, cleanup, project delete, output-folder containment incl. a symlink, host copy vs guest refusal of binaries, chunked guest reads, a later speaker's manifest through `WorkspaceRuns`), service 106 (a guest uploads, a guest-executed project run reads one asset and saves its output over the bridge, Add to assets, download headers, delete); Web, TUI, CLI, client and bridge unchanged. Live on the OrbStack guest: `run-projects.cjs` adds a guest upload, the guest-executed turn reading `brief.md` and saving `project-proof.txt` over the bridge, a host turn saving `notes.md` with the guest's save already in its manifest, the download and Add to assets through the guest.

## 2026-10-27 — v0.103.0 — Projects slice 5: Web UI

- **Projects tab** (desktop tabs and the mobile tab bar, `/projects/:id/:session`): the Agent screen with a project as the session owner (`AgentScreen` keyed by view). The sidebar drills from projects (`ProjectSidebar`) to a project's sessions, whose rows show the speakers' avatars (`ProfileStack`; project session lists now carry `speakers`). Each reply shows its speaker (`ProfileLabel`). Last routes are remembered per view, and a startup that opens the default workspace keeps Projects selected.
- **Composer**: `@` completes from the roster, then devices; "→ default, painter" previews the host's routing (`lib/projectRouting.ts` over `@marifold/client`'s `mentions.ts`, a byte-identical copy of core's parser with a test that fails when they differ). Mentioning an off-roster profile shows "isn't in this project" with **Invite** instead of sending. `/invite @profile` and `/dismiss @profile` change the roster; `/status` names the project and who answers next. Sends carry `projectId` with the first speaker as `profile`; the floor updates locally.
- **Several speakers**: the follower takes each `handoff` to the next run, whose card goes after the previous speaker's; an edited message reloads once its last speaker is done.
- **Project settings** (`ProjectSheet`): name, icon (cropped like an avatar; folder by default), instructions, roster with Make Lead and remove, and Delete. **Move to project…** in a profile session's row menu, with **New project** first, which creates the project and then moves the session.
- **Icon** (`images/AvatarFiles.ts`, shared with profile avatars): `GET/PUT/DELETE /v1/projects/:id/icon`, PNG/JPEG/WebP up to 2 MB, stored as `projects/<id>/icon.<ext>` beside `sessions.db` and removed with the project. The Web shares avatar and icon blobs per client for 60 s, so lists over the bridge do not refetch them.
- **Fix**: editing and resending a message in the page that sent it no longer shows "While you were away" for the answers it replaced (all sessions; two banners in a two-speaker project). In a session reopened from the list or a reload, the replaced answers are still bannered: their runs were matched to saved replies, never shown as cards, so the edit cannot name them.
- **From the user's test**: the invite select repeated its chevron in dark mode (a `background` shorthand reset `no-repeat` while the dark-theme `select` rule re-added the image); Make Lead sat above the row's center; the icon reset is now **Remove icon** beside Delete project; a speaker's header sits above its "Thinking…" line and run card instead of inline; Deep was hidden for a profile pinned to a model outside the model list (now unknown, so shown, as the hook documented); link text may contain matched brackets as in CommonMark (`[[1]](url)` is a link reading "[1]"); `/invite @dev_test` showed "isn't in this project" and could not be sent, because the routing preview read commands as messages (commands now get none), and `@` after `/invite` offers only profiles off the roster, after `/dismiss` only members but the Lead (`commandProfiles`).
- The controller moved project loading, execution-device polling, and message payload building into `useProject`, `useExecutionDevices`, and `messagePayload` (file-size baselines lowered: useAgentController 1116, SessionResolver 856).
- Validation: lint, typecheck, build; tests core 668, service 105, Web 289 (routing preview, handoff placement and following, project commands), TUI 150, CLI 36, client 13, bridge 7. Live on the OrbStack guest: `run-projects.cjs` now also sets, fetches (256px WebP thumbnail) and removes the icon through the guest and reads `speakers`; the workspace proxy forwards no ETag (avatars alike), so revalidation was checked on the host. In the two-device preview (`deploy-preview.sh`, new), a headless pass on the guest's page covered the project list and icon, two speakers with headers, edit and resend, reload, Invite, **Move to project…**, and Project settings, with no console errors. Not covered: the mobile layout live, **New project** from the move menu, and the banner case above; bubbles and the composer still highlight only a leading `@` token.

## 2026-10-27 — v0.103.0 — Projects slice 4: project runs

- **Who answers** (`projects/ProjectTurns.ts`), decided on the host when `POST /v1/runs` targets a project session: roster profiles mentioned by name, in order, else the floor, else the Lead. One mention takes the floor, several hand it back to the Lead, and regenerating leaves it alone. An existing profile off the roster fails with `PROJECT_MEMBER_REQUIRED` (409, `details.profile`); other mentions go to device routing, which reads the text without the profile mentions (`@painter on @office …`). `projectId` starts a new session in a project; an existing ordinary session must be moved first. A skill must route to the profile it was resolved for. Each speaker gets a project block (who it is, the roster with the Lead, the project instructions) before the request's own instructions.
- **Project turns** (`runs/ProjectTurn.ts`, `RunRegistry`): one run per speaker on the session. The next is registered when the previous reports `done` (a new `handoff` event with its run id comes just before `done`) and starts once the previous runner released the session; later speakers reply to the saved message by ordinal. Every speaker's RunRecord has `projectTurn: { id, projectId, speakers, index }`. A failed speaker does not stop the others; a cancel does, and so does a regenerated message whose first answer did not complete. The request's provider, model, Deep and instructions apply only to the speaker it named; images, files and the execution device are shared. A new session is linked to its project before its first run saves, and its Priest `profile_name` is the first speaker. The turn holds the session lease from the first speaker to the last (each speaker's hold joins it): a client's release waits for the last speaker, and after a takeover the remaining speakers run for the new owner instead of failing `SESSION_BUSY`. A nested `SessionLeases.hold` no longer re-acquires, which had cancelled a release the client asked for meanwhile.
- **Routes** (`service/ProjectRoutes.ts`): `/v1/projects` list/create (Lead defaults to `default.profile`)/get/patch/delete, members invite/dismiss, a project's sessions, and `POST /v1/sessions/:id/project` (move in or out). Reachable from guests (`workspaceApiPath`). `GET /v1/sessions/:id` reports `floor`.
- **Fix found by the new tests:** creating a project in a fresh state made `sessions.db` without Priest's tables, so reading any session then failed (`no such table: sessions`). `ProjectStore` now creates the session tables first.
- Validation: lint, typecheck, build; tests core 667 (routing and floor, plan boundaries, two speakers through the real runtime with handoff order, labelled history and per-speaker memory, cancel, a failed speaker, a takeover and a client release during speaker 1), service 105 (a guest-started project message answered by two profiles executing on the guest, `PROJECT_MEMBER_REQUIRED` through the bridge), TUI 150, Web 282, CLI 36, client 11, bridge 7. Live on the OrbStack guest (`output/bridge-review-orbstack/run-projects.cjs`, temp HOME, mock model): profiles and the project made from the guest; `@default @painter` started from the guest ran both speakers on the host and saved both replies; the guest's client released its lease during speaker 1, another client still got 409, speaker 2 saved, and the lease was free afterwards; the host's terminal took the session over during speaker 1 of the next turn, speaker 2 still completed and saved, and the guest tab stayed displaced; `@painter on @marifold-recovery-test` wrote its file in the guest's output folder and took the floor; a follow-up with no mention went to painter; the session listed under its project only. Not covered: the Web UI (slice 5), chat-mode requests to project sessions (clients send agent runs).

## 2026-10-26 — v0.103.0 — Projects slice 3: several replies to one message

- **Consecutive assistant turns.** A reply is addressed by (user-turn ordinal, reply ordinal) (`sessions/SessionReplies.ts`). The first reply's metrics stay in `marifold_response_metrics`, unchanged so older versions sharing the database keep working; later replies' metrics go to the new `marifold_reply_metrics`; `marifold_reply_speakers` records who replied, written for every reply in a project session. `GET /v1/sessions/:id` turns gain `speaker` (absent = the session's profile) and per-reply `responseMetrics`. Truncate, rename, clear, delete, and profile rename maintain the new rows.
- **Runs.** `AgentRunOptions.replyToUserTurnIndex` answers a saved prompt without saving it again; its failure is saved as that profile's reply. The runner's `persistTurn`/`loadRecentTurns` take a `SessionTurnTarget` (`replace` or `reply`) instead of a bare edit index; the runtime side moved to `runtime/AgentSessionTurns.ts`. Regenerating an exchange replaces its first reply (and speaker) and removes the later ones; `SessionResolver.addReply` inserts a reply after a message's last one, re-inserting later turn rows when the message is not the newest (and dropping the running summary).
- **History and compaction.** Another profile's answers are labelled with its name (`default: …`), the run's own stay `Assistant:`, with a one-line note when names appear; a reply run also gets an always-kept "Replies already given to the current message" block. Agent compaction never cuts inside an exchange (the kept tail starts at a prompt) and labels speakers in the summary input, while the stale check still compares raw turns.
- Validation: lint (file-size baselines lowered: AgentRunner 1216, runtime 987, SessionResolver 862), typecheck, build; tests core 662 (three profiles answering one project message through the real runtime: earlier replies in each prompt, compaction skipped mid-exchange then labelled, speakers and per-reply metrics; a mid-session regenerate with replies re-added in place, later attachments and metrics intact, profile rename, truncate, and the original metrics table holding only first replies), service 104, TUI 150, Web 282, CLI 36. Not exercised: Web and TUI display of named replies (slice 5), live runs (slice 4 orchestrates them).

## 2026-10-26 — v0.103.0 — Projects slices 1–2: mentions and the project store

- **One `@` parser** (`agent/Mentions.ts`): `@name` / `@"name"` at the start or after whitespace, ignored inside code and e-mail addresses. `matchMention` matches a whole token exactly, else the longest known name it starts with when a non-name character follows, so `@dev_test,`, `@office's` (the old possessive rule), `@painter给我…`, and later `@device/path` name their target; several matches stay "ambiguous". `WorkspaceRuns` uses it with unchanged rules for non-project runs (one device per task, no `@device $skill`).
- **No ambiguous names.** A profile cannot be created or renamed to a workspace device's name or id (`MarifoldRuntimeOptions.deviceNames`, supplied by the service), and the host refuses a device joining under a profile's name (`WorkspaceManager.reservedNames`). Existing collisions are left alone. Not checked: profiles made by a CLI or local TUI without a running service.
- **`ProjectStore`** (`core/src/projects`, `runtime.projects`): projects (name unique case-insensitively, description, instructions, Lead), rosters, and session links with a floor, in `sessions.db`. The Lead is always on the roster and cannot be dismissed; dismissing returns that profile's floors to the Lead; setting a new Lead invites it. **Move to project** links a session, invites its profile and gives it the floor; moving out (or deleting the project) leaves ordinary sessions of the starting profile. Project sessions are skipped by any session listing without a `projectId` (no caller resolves ids through a listing), `latest`, per-profile `clear`, and the contact-list preview (`ProfileActivityQuery`, moved out of `SessionResolver`); session rename and delete carry or remove the link. A deleted profile's session moved into a project goes to the Lead and is not invited. `getSession` reports `projectId`. Profile rename moves rosters, Leads and floors in the session transaction; deleting a Lead is refused, deleting another member removes it from rosters. New error codes `PROJECT_INVALID` (400) and `PROJECT_NOT_FOUND` (404). No routes yet (slice 4).
- Validation: lint (file-size baseline lowered: SessionResolver 916, runtime 1006), typecheck, build; tests core 660 (mention parsing; device mentions with punctuation and code; store rules, listing exclusion, move/dismiss/floor, orphaned sessions, session rename/delete, profile rename/delete cascades, device-name refusal), TUI 150, service 104, Web 282, CLI 36. The join refusal has no automated test (needs a paired bridge).

## 2026-10-26 — Projects and Assets design

- Drafted `docs/projects.md` from discussion with the user: Projects (instructions layered over each profile's own, a roster managed with `/invite @profile` and `/dismiss @profile`, a Lead that answers by default, a folder icon by default), `@` routing (roster profiles before devices, no name collisions, the last addressed profile keeps answering, several mentions answer one after another with no chain reactions), project-only Assets (stored with versions under a configurable 100 MB default, or linked as `@device/path` by device id, never counted), a short manifest instead of content in model context, the Web layout, and **Move to project…** (ChatGPT-style menu) for ordinary sessions. Group chat and Teams stay deferred.
- Roadmap: Projects and Assets now come before Artifacts, which become HTML assets rendered in a sandbox.
- Docs only; version unchanged.

## 2026-10-26 — v0.102.0 — Roadmap reset, API contract groundwork

- **Direction.** The native macOS/iOS app is postponed: the Web UI stays the primary client until Artifacts, SkillApps, and Workflows are complete there, so product surface is built for one platform at a time. `docs/roadmap.md` now orders Next as Artifacts → SkillApp expansion → Workflows, with the Web backlog, bridge setup, the API contract, and alias profiles; Apple clients moved to Deferred with their prerequisites (`/v1/events` push, one-step phone pairing, generated Swift models).
- **API contract groundwork.** `docs/service-api.md` gains a Compatibility section: additive within `v1`, unknown fields and event types ignored, breaking changes bump `apiVersion`. `packages/core/src/contract/AgentEventExamples.ts` holds one example per `AgentEvent` variant under a mapped type, so a new variant without an example fails to compile; `tests/ApiContract.test.ts` keeps `docs/api/agent-events.json` equal to it (`UPDATE_API_CONTRACT=1` regenerates). `GET /v1/status` reports `version` (the marifold release; `MARIFOLD_VERSION` is now exported from core). AGENTS.md and the projnavi AgentEvent flow carry the rule.
- Not done yet: a machine-readable schema for request/response bodies (a JSON-schema generator would need its own TypeScript 5 compiler API, since the repo builds with TypeScript 7); left until a non-TypeScript client starts.
- Validation: lint, typecheck, build; tests core 649, service 104 (status reports the version), TUI 150, Web 282, CLI 36.

## 2026-10-26 — v0.101.0 — `compact_at_percent`, agent-mode summaries, honest context gauge

- **`compact_at_percent`** (`[default]` and per profile; default 90, 10–100, `0` = only `/compact`, 1–9 refused so a typo cannot disable it). Chat: priest's trigger is a fixed 80% of its budget, so `priestCompactionBudget` hands it `budget × percent / 80`. Priest is unchanged.
- **Agent-mode summaries.** Agent runs had no compaction: older pairs were dropped once the history block passed `max_context_tokens` *characters*. Now `AgentCompaction.afterTurn` (from `persistTurn`) folds every pair before the kept tail (`compaction_keep_turns`) into the same `__compaction` summary chat uses, in the background, once the run's fullest model call passed the percentage. It writes only the metadata column (`SessionCompaction.ts`): priest's own `compact()` deletes and reinserts every turn row, which could lose a turn saved during summarization. `/compact` (`runtime.compactSession`) uses the same path. `loadRecentTurns` replays the summary then the later pairs (`sessionHistory`; a summary covering more turns than exist is ignored); `windowTurns` and `buildHistoryContext` keep it under `session_context_turns` and the char budget, which is now `historyBudgetChars` (≈ 3 chars/token × budget × percent) so a summary, not truncation, bounds the block.
- **Gauge.** `AgentUsage.inputTokens` sums every model call in a run (billing); the TUI showed that sum as context fill, part of the `ctx 210%`. New `contextTokens` = the largest single call; the TUI gauge and the agent trigger use it. `/context-window` shows the configured percentage.
- **First office test found it never fired:** a TUI `/context-window set N` budget only reached chat requests, so agent runs compacted against the model's 272K window. `AgentRunOptions.maxContextTokens` (and `POST /v1/runs` / `RunStartInput`) now carry the session budget; the TUI sends it once set (`sessionContextBudget` state), and compaction is triggered from the runner's new `afterTurn` hook with that run's settings. `GET` session detail reports `summarizedTurns`, which `/context-window` shows. Chat mode is no longer a client mode; the priest budget mapping stays only for the legacy chat API.
- **Second test: compaction worked but showed late and the gauge stayed full.** The summary ran in the background, so the notice came one task later and the gauge kept the pre-compaction number. Now the runner compacts inline after saving the turn and before `done` (`compactAfterTurn` dep → `AgentCompaction.afterTurn` generator), emitting a new `compaction` AgentEvent (`running` / `completed` with `summarizedTurns` / `skipped` / `failed` with `message`). The TUI shows "compacting conversation" in the status line, prints "Compacted: the first N turns…" right away, and restarts the gauge at 0 like Claude Code until the next call measures it; the CLI prints it too, Web ignores it for now. A failed or cancelled summary only reports: the turn is already saved and the run still completes.
- A summary is dropped if the folded turns changed while it was generated (edit, truncation) or another summary landed. Failures also log through the new `MarifoldRuntimeOptions.log` (the service passes `server.log.warn`, visible with `--log`). A workspace TUI renews its settings snapshot after each task so the gauge picks up the fetched window.
- Risk: local Ollama (and other local servers) still run at their own `num_ctx` (priest sends none), while `auto` assumes 128K and the history block may grow to ~345K characters; a local model would silently drop the front of a long prompt. Pin `max_context_tokens` for local models.
- **TUI prompt band.** Submitted prompts sit on a background band instead of two rule lines. The color follows the terminal: an OSC 11 background query (with a DA1 sentinel, 500 ms cap) before Ink starts, then 6% lighter on dark backgrounds and 6% darker on light ones (`core/terminalBackground.ts`); without a reply `COLORFGBG` picks `#0F0F0F`/`#EFEFEF`, and `MARIFOLD_THEME=light|dark` skips the probe.
- Verified by the user (office Mac TUI, chatgpt/gpt-6.1-sol): auto compaction with the inline notice and gauge reset; the `write_folder` approval checklist on `dev_test`.
- Validation: lint, typecheck, build; tests core 648, TUI 150 (inline compaction events; notice and gauge reset; band color) on top of the earlier core 647 (agent compaction end to end with turn row ids unchanged and the summary replayed; below-threshold and `0` leave sessions alone; percent parsing and priest mapping; summary history), service 104, Web 282, TUI 144, CLI 36. Not verified live with a real model.

## 2026-10-26 — v0.101.0 — Scoped `write_folder` approval, context budget follows the model

- **Problem 1.** A profile without Home trust (`dev_test`) asked to write `~/Documents` with Python: the scoped sandbox refused, and grok-4.7 switched to `access: full` (despite the tool text), so the user got a **full device access** prompt for a one-file write.
- **`shell_exec.write_folder`.** A scoped call may name one existing folder in home. When it isn't already writable, the call escalates with `targetPath`/`runGrantFolder` like a file write outside trusted folders: allow once, for the run, or trust the folder (TUI `[r]`/`[t]`, Web, service `run`/`trust` all reuse the existing paths). `execute` re-derives the folder (`runGrantFolder`, `coversProtectedRoot`, must exist) and adds it to that call's `writeRoots` on a workspace copy, so Home trust stays and deletes work inside it. Home itself, folders outside home, and folders covering sensitive or startup roots are blocked. A sandbox denial (`EPERM`, "Operation not permitted", …) now tells the model to retry with `write_folder`, not full access. Run grants from non-read tools are `write` grants (was: only the `write` kind).
- **Problem 2.** The status bar showed `ctx 210% · 34K/16K`: the 16000-token budget written by `marifold init` compacted long threads far below the model's window. This reverses the earlier "budget is a deliberate small number" decision at the user's request.
- **`max_context_tokens = "auto"`** (and unset) budgets by the model's own window. `ProviderInspector` now reads `context_length` (xAI, OpenRouter), `context_window` (ChatGPT), and `capabilities.limits.max_context_window_tokens` (GitHub Copilot), with xAI aliases. `ModelWindows` keeps them in memory, fetched in the background only for those providers (24h refresh, 10 min retry); the first turn and non-reporting providers (DashScope, Ollama, custom) use 128K. `resolveSettings` returns the resolved number (the global default is now applied there), so priest, agent history, and the TUI gauge stay numeric. `0` = off: the profile line is now written as `0` (before, "off default" removed it and the global 16000 applied), and a session `set off` sends 0. `/context-window set auto` saves `"auto"` to the profile; the service and workspace terminal accept `"auto"` and 0. `init` writes the setting commented out.
- Measured from this Mac: grok-4.7 reports 500K, ChatGPT gpt-5.6 models 272K, Bailian none.
- Upgrading (CHANGELOG): configs created by `init` still carry `max_context_tokens = 16000`; run `marifold config set default.max_context_tokens auto` (or delete the line) to use the model's window. On providers without prompt caching (DashScope) a larger budget costs more per turn; `session_context_turns` remains the cheap cap.
- Validation: lint, typecheck, build; tests core 641 (scoped `write_folder`: prompt, already-writable, blocked roots, write and delete inside, nothing outside; budget parsing/resolution; window fetch gating and retry), service 104, Web 282, TUI 144, CLI 36. Not verified live: a TUI/Web approval round-trip with a real model, or a workspace guest (Linux scoped shell fails closed).

## 2026-10-26 — v0.101.0 — No delegation to the run's own device

- **Problem.** Office Mac TUI in Home with `/device use taojiachunstudio`: "run pwd with Python" made the model call `list_devices` then `delegate_device` to taojiachunstudio, the device the run already executed on. That started a second run behind a non-persistable approval, and the child would not inherit the launch folder.
- **Fix.** Workspace run instructions now name the execution device and say to use its own tools, never `delegate_device` to it. `DeviceDelegateTool` takes a `currentDevice` resolver (same name/ID/host matching as delegation) and blocks such a call without a prompt, telling the model to use `shell_exec` and the file tools directly.
- Validation: lint; core 637 (new blocked case in `AgentComputer.test.ts`); guest redeployed, `run-capacity.cjs 5` passed. Not reproduced live with a real model (harness model is mocked).

## 2026-10-26 — v0.100.0 — TUI `/add-dir`, workspace working folder, folder completion

- **`/add-dir <path>`**: trusts a folder for this TUI session's runs only (`useApprovals.sessionDirsRef`, sent as `trustedFolders` on every run, stored `~/…` inside home). Refuses non-folders, home itself (points to `/trust-folder ~`), folders covering protected roots, and, in a workspace TUI, folders outside home. `/permissions` lists them.
- **Runs API**: `POST /v1/runs` accepts `trustedFolders`, filtered to validated `~/…` entries (`acceptedRemoteTrustedFolders`, `~` dropped: home writes stay a profile setting); they reach guests through the existing portable entries. `cwd` may be `~/…`; `createRunWorkspace` resolves it in the device's home and falls back to the work folder when it is missing or covers a protected root (absolute cwds that do not exist now fall back too).
- **Workspace TUI working folder**: a remote TUI sends its launch folder as `cwd` when it is inside home (`~/…`), so a run on the office Mac launched in `~/tempfiles` works there. A local TUI is unchanged (runs use `process.cwd()`).
- **Folder completion**: `/trust-folder` and `/add-dir` complete folders from this device with Tab (`core/folderCompletion.ts`; `~`, `~/…`, relative; hidden folders after a `.`). Enter always submits the typed path.
- Validation: lint, typecheck; tests core 637, service 104, TUI 144 (folder completion; `/add-dir` reaches the run without a cwd for local runs). Live: guest redeployed, `run-tui-workspace.cjs` 14/14 and `run-capacity.cjs 5` passed (regression only; the harness TUI does not launch inside its temp home, so the `~/…` cwd path and `/add-dir` were not exercised live).

## 2026-10-26 — v0.99.0 — Trusted folders on every device, home writes for default

- **Stored home-relative.** In-home trusted folders are saved as `~/…` (`trustedFolderEntry`; profile add/remove, `config set agent.trusted_folders`), so one entry covers the same folder in every device's home; removal matches either form. `marifold doctor --fix` rewrites older absolute in-home entries (backup `profile.toml.bak-trusted-folders`). Folders outside home stay absolute and device-local.
- **Across the bridge.** `executor.prepare` carries `portableTrustedFolders` (home-relative only). The guest accepts them through `acceptedRemoteTrustedFolders` against its own home (no `..`, no links out of home, nothing covering sensitive roots, `~/.marifold` or startup configuration) and adds its own global folders. Its own `~` never applies to delegated runs; home writes follow the requesting profile.
- **`~` = scripts write, never delete.** `~` is not a folder capability: file tools and approval caches never treat it as trusted (`ToolExecutionContext.trustedFolders` now holds the workspace's resolved `trustedRoots`; the TUI does not cache `~`). It sets `RunWorkspace.homeScriptWrites`, which the Seatbelt profile renders as home `file-write*`, `file-write-unlink` denied in home (blocks rm, rmdir, rename and atomic replace), writes denied on sensitive and startup roots, then run roots re-allowed with `file-write* file-write-unlink` (a narrower deny beats a later broad allow; probed with `sandbox-exec`). Hard links into protected files are refused by Seatbelt. In-place overwrite and truncate stay possible and get no Trash copy. The built-in `default` profile trusts `~` while its `trusted_folders` is unset; removing it writes an explicit `[]`. Other profiles start empty. Run instructions mention the home-write limits when they apply.
- **Web.** Trusted folders moved out of Advanced to their own group below Model; **Choose…** opens a folder picker backed by `GET /v1/folders` (names only, hidden and sensitive folders left out, refuses paths outside home; allowed through workspaces, where it lists the host's home). The text field stays for folders that exist only on another device. `Home (~)` shows "scripts can't delete".
- Folders inside or above a protected root (`~/Library`, `~/.config`, `~/.aws`…) are refused when added (profile, `config set`) and dropped in `createRunWorkspace` (`coversProtectedRoot`), since a trusted parent would reopen what the sandbox denies.
- Validation: lint, typecheck, build; tests core 636 (Seatbelt home-writes: create, edit, mkdir and delete in trusted/output pass; rm, rmdir, mv, `.zshrc` direct and through a link, LaunchAgents, `~/.ssh`, `~/.marifold` refused; bridge validation; picker listing; default `~`, removal, doctor migration; guest ignores its own `~`), service 104, Web 282, TUI 142, CLI 36. Live: on this Mac from the built dist with the real home and `trustedFolders: ['~']`, Python wrote `~/tempfiles/…`, delete and rename were refused, `~/.zshrc` unchanged; `GET /v1/folders` logic listed home and refused `~/.ssh`. OrbStack guest redeployed (0.98.0 bundle): `run-file-policy.cjs` all checks passed, `run-capacity.cjs 5` passed.
- Upgrading (for the CHANGELOG at the next npm release): existing `default` profiles without `trusted_folders` gain script home writes; set `agent.trusted_folders = []` in `profiles/default/profile.toml`, or remove Home in settings, to opt out. Not verified: a live macOS guest (the OrbStack guest is Linux, where scoped shell fails closed); the TUI `/trust-folder` has no folder completion yet.

## 2026-10-26 — v0.98.0 — Scoped Python without prompts

- **Problem.** On the office Mac mini every Python script asked for approval, and scoped Python could not work at all: the sandbox denied the home (`uv venv` failed with "failed to read directory ~/.local/share/uv/python: Operation not permitted"), so the agent escalated routine data processing to full access, which asks per call.
- **Sandbox reads** (`ScopedProcess.macSandboxProfile`): when the caller does not narrow reads, the home is readable except `sensitiveHostRoots` (credential stores, browser profiles, `~/.marifold`), denied at both the given and the real path; later rules reopen the run directories and trusted folders. Writes are unchanged (cwd, trusted folders, run dirs) because sandbox writes get no Trash copy. `pythonInstallRoots` adds uv's managed Python (`UV_PYTHON_INSTALL_DIR` / XDG data / the venv's `pyvenv.cfg` home) to the package tool's narrow read set.
- **Approval:** scoped `shell_exec` returns `routine: true`, so it runs without a prompt (unattended too) unless the profile's shell mode is `deny`. External cwd roots and full access still ask per call. Python commands only create the uv venv when `uv` exists; system `python3` still runs without it.
- Run instructions and the tool description: scoped shell reads home except sensitive roots, has no network, and a failed scoped command is reported instead of retried with `access=full`.
- Validation: typecheck; core tests for AgentTools, RunWorkspace, FilePolicy, DeviceExecution (69). The new scoped test covers a home CSV read, denied `~/.ssh`/`~/.marifold`, a symlink into `~/.ssh`, a child `sh -c`, a local HTTP request, a home write, and the `ask`/`deny` pre-approval. Live from the built dist with the real home on this Mac: Python in the run's uv venv listed `~/Documents` and `~/Downloads`, `~/.ssh`, `~/.marifold/config.toml` and `~/Library/Keychains` were denied, a write to `~` was refused, and writing the output folder worked.
- Limits: Linux still has no scoped sandbox (fails closed). Not verified on the office Mac mini or through a workspace guest.

## 2026-10-26 — v0.97.0 — File permissions for one owner

- **Problem.** A run on the office Mac mini (a guest of the Home workspace) asked for every file call: `WorkspaceExecutor` forced `escalate`/`persistable: false` on all guest calls, host profile settings could not apply to guests, and with no folder/rename tools the agent fell back to full-access shell (per-call by design). Turning on the profile's write permission changed nothing, and the agent wrongly reported that no prompt appeared.
- **Policy** (`agent/FilePolicy.ts`, same on every device): reads follow the read mode anywhere; ordinary writes inside home are *routine* (`ToolRiskAssessment.routine`, approved by `preApproved` unless the kind is `deny`, also unattended); overwrites by `write_file`/`copy_file` first put the previous version in the Trash (not for the run's own scratch files); sensitive roots (`SENSITIVE_HOME_ENTRIES`, now including browser profiles and `~/.password-store`) ask for reads and offer **Always allow reading `<root>`**, persisted home-relative as `agent.sensitive_read_grants` (never for `~/.marifold`); writes outside home, to sensitive roots, or to login/startup configuration (shell rc files, LaunchAgents, systemd user units, autostart) ask every call; removing home or a folder above it is blocked.
- **Tools:** `make_directory`, `move_path` (never replaces; case-only renames work; creates missing parents; EXDEV refused) and `trash_path` (macOS `/usr/bin/trash` for the real home, else `~/.Trash`; Linux XDG `files/` + `.trashinfo`; never unlinks). Registered on the host and in `executionTools()`; run instructions prefer them over shell.
- **Guests** return their real assessment; the requesting profile decides. The guest's own `deny` and hard blocks still win, `trusted` stays attachment-only, and trusted folders still never cross the bridge.
- **Honest reporting:** a tool result the user approved in a prompt ends with "[The user approved this call in a prompt.]"; grants held by a handler (run grants, trusted folders, session/sensitive grants, CLI `--yes`) answer with `source: 'policy'` in RunRegistry, Telegram, the TUI and the CLI, and the run instructions state the rule (marker = a prompt was answered; none = no prompt). The CLI prompt offers only y/N, so sensitive reads there are once-only.
- Clients: Web approval sheet, TUI `[t]` and Telegram offer the sensitive-read grant through the `trust` action; Web profile settings list grants with Revoke (`DELETE /v1/profiles/:name/sensitive-read-grants`); TUI remote terminal op `profile.sensitive-read`. `read_file` directory listings mark folders with `/`. `computer_put` still asks before handing a device file to the agent computer.
- Validation: lint, typecheck, build; tests core 631 (new `FilePolicy` suite, sensitive-grant RunRegistry case, copy Trash case; intended expectation updates for reads, routine writes and guest assessments), service 104, TUI 142, Web 281, CLI 36. Live on the OrbStack guest (`run-file-policy.cjs`, default `write = "ask"`): create, rename (spaces → underscores), write, overwrite and trash in the guest home with zero prompts; exactly three prompts (first `~/.ssh` read, a `/tmp` write, a `~/.profile` write, all non-persistable except the read); "trust" stored `agent.sensitive_read_grants = ["~/.ssh"]` on the host and silenced the second read; Trash held the folder and the previous version; after revoke the read asked again. `run-capacity.cjs 5` passed. `run-run-grants.cjs` now expects prompts that no longer happen (reads are free) and needs updating before reuse.
- macOS Trash checked on this Mac from the built dist with a CJK name containing spaces: `/usr/bin/trash` moved a folder and the previous-version copy into `~/.Trash`, with no copy left beside the file. It works without Full Disk Access (only listing `~/.Trash` needs it). If trashing fails, the overwrite is refused with "could not keep the previous version in the Trash (…); nothing was changed".
- Not verified: macOS guest (the live guest is Linux), Finder "Put Back" for `/usr/bin/trash` items, the office Mac mini itself (both devices need this build).

## 2026-10-25 — docs — CHANGELOG and release notes

- New user-facing `CHANGELOG.md`: one entry per npm-published version (0.60.0–0.96.0, unpublished versions folded into the next published one) plus a summary of 0.1.0–0.59.0; linked from the README. `docs/releases/` keeps the GitHub release notes for v0.60.0 and v0.96.0. `AGENTS.md` versioning rule: add the CHANGELOG entry with each release checkpoint. No version change (npm 0.96.0 is unchanged).

## 2026-10-24 — v0.96.0 — Bridge on Cloudflare, SQLite only, device proxies

- **One relay, SQLite state.** `apps/bridge` is now a platform-neutral, synchronous relay (`src/relay`) with thin adapters: Node (`http` + `ws` + `node:sqlite`, `createBridge({ registrationToken, database })`) and Cloudflare (Worker + one Durable Object with hibernating WebSockets, bundled by esbuild into `dist/cloudflare/worker.js`). Redis, `RedisRelayStore`, `MemoryRelayStore` and the Vercel adapter (`api/bridge.ts`, `vercel.json`, the `/api/bridge` aliases) are gone. Wire protocol unchanged (`/health` version 1, `deliveryReplay: on-reconnect`), so devices need no change to talk to it.
- Delivery: a frame for an online device waits in memory up to five seconds for its ack and is stored only if the ack is late or the device drops; frames for an offline device are stored at once; replay on reconnect until acknowledged. Replacement and revocation now close the old connection at once. A full inbox closes the sender with 1013 instead of 1008, which guests read as a revoked membership.
- **`marifold workspace bridge deploy cloudflare`**: runs pinned `wrangler@4.151.3` via npx (browser sign-in on first use), uploads the prebuilt Worker with a generated registration token in the same upload (`--secrets-file`), saves token and URL in `~/.marifold/bridge/cloudflare/` (0700/0600), and prints the URL; `workspace create` (URL and token) and the Web UI's host form (URL prefilled, token optional) on that device use the saved deployment; the service reads the token itself and lists only `savedBridgeUrl`. Rerun to update.
- **Device proxies** (the design already in `docs/workspaces.md`): optional `http(s)://` proxy per workspace connection, Direct by default, no `HTTPS_PROXY` fallback. Covers registration (undici dispatcher), pairing and the WebSocket (CONNECT tunnel with TLS inside, `BridgeProxy.ts`). CLI `--proxy` on `create`/`add` and `workspace proxy <name> <url|direct>`; `PUT /v1/workspaces/:id/proxy`; Web create/join field and **Bridge proxy on this device** in workspace settings. Stored only on the device; summaries omit credentials; re-pairing keeps the saved proxy.
- Linux installer: no Redis prompt or container; SQLite on the `bridge-data` volume; installation schema 2. Schema 1 (Redis) installs are refused by `--update` with a reinstall hint. `bridge prepare` writes a Node package (deps: `ws` + vendored protocol). Docs rewritten: bridge README, `HOSTING.md` (Cloudflare, Linux, manual Node, proxies, moving to another bridge), `docs/workspaces.md`, architecture decision, service API.
- Validation: lint, typecheck, build, size ratchet; tests bridge 7 (+1 live, env-gated), core 622 (new `BridgeProxy`: credentials, tunnel targets, TLS inside the tunnel, switch to direct), service 103, Web 281, TUI 142, CLI 36, installer 8. Cloudflare Worker under local `wrangler dev` (workerd): real paired devices, 1 MB chunked transfer, mid-request reconnect with exactly one effect, revocation and re-pair; the whole flow wrote 9 SQLite rows (stored-every-frame design measured 3 rows per frame). Prepared Node package run with `node dist/serve.js`: same flow. OrbStack TLS bridge: `run-rejoin.cjs` 6/6, `run-capacity.cjs` 55/55. Real deploy (`marifold-bridge.tjcccc.workers.dev`, user's account): `LiveBridge` with `MARIFOLD_TEST_BRIDGE_PROXY` passed through the user's Clash (both devices on the device proxy setting, connections cut mid-request); workers.dev times out without the proxy from this Mac. Not verified: the installer's Docker build (Docker Hub unreachable here).
- Open: user deploys to Cloudflare and pairs the Macs through it; then remove the Aliyun ECS bridge over SSH and re-host the workspace. Deferred: Deploy-to-Cloudflare button, published container image, Vercel.

## 2026-10-22 — v0.95.1 — TUI images reach a remote workspace

- **TUI image attach in a workspace.** Attaching an image while connected to another device's workspace failed with "Expected images[0] to set exactly one of data or url." Small images (and `/attach-original`) were kept as a local file path, which the remote service rejects and could not read anyway. `prepareImageInputs` gains `inline`, and `RemoteRuntime` uses it so images always cross as bytes; it also honors `/attach-original` instead of optimizing on the client. Local runs, CLI and chat still pass paths. The Web UI was unaffected (the browser always sends bytes).
- Validation: lint, core and TUI typecheck, `ImageOptimizer` (new inline assertion) and `RemoteRuntime` tests. Not verified live on OrbStack.

## 2026-10-16 — v0.95.0 — Profile rename keeps sessions, copy_file, TUI @device, instant proxy save

- **Profile rename keeps its sessions.** Sessions are filed under the profile name (`sessions.profile_name`), and rename only moved the folder, so a renamed profile looked empty while `/agent/<old>` still listed them. `profiles/ProfileRename` moves the sessions and the profile pin in one transaction (the folder is moved back if that fails), plus task records, schedules, `default.profile`, the Telegram channel profile (the bridge reads it live) and the agent computer account. New `POST /v1/profiles/:name/rename`, which `marifold profile rename` uses while the service runs (in process otherwise); active runs must be cancelled first. Running it again on an already-renamed profile moves leftover records; `marifold doctor` lists sessions whose profile is gone with that command.
- Web: `/agent/<name>` for a profile that doesn't exist shows "Profile … doesn't exist" with Back to profiles, instead of an empty profile page and an error toast.
- **`copy_file`** (text or binary), checked like a read of the source plus a write of the destination, so approvals, run grants and trust apply. `cp` in `shell_exec` could not copy an earlier run's output: the macOS sandbox only reaches the run's own folders, and approving or trusting a shell call never widens it (trust saved `shell = allow`). The shell description and run instructions now point to `copy_file`.
- **Trust offers only a safe folder.** Trust uses the folder a run grant would cover (`approvalTrustFolder`), so the TUI no longer offers `[t]rust (/Users)` for a read of home (pressing it allowed once and failed to save). An escalated path with no such folder offers no `[t]`/Trust/Always. When the target is a folder, the grant covers that folder rather than its parent. Same rule in the TUI, Web, Telegram and the run registry.
- **TUI @device.** Local mode runs in process, so an `@device` mention never reached the workspace and the task ran (and was refused) on this Mac. In Local the TUI now refuses it, naming the workspace and `/workspace join`. In a workspace, `@` offers its online executors (same naming as the Web), and `/device use` accepts a device name.
- **"Your computer".** A request that mentions the agent computer and an `@device` treats the device as the source and runs on the host (it was sent to the device, which has no computer tools, and the copy landed on the host Mac). The computer tools and the guest instruction now say "your computer" means the agent computer, and "my computer", "this device" and @device mean the user's devices.
- **Proxy Save is instant.** The egress container reads the upstream from `~/.marifold/agent-computer-egress/upstream` (folder mounted read-only) on every connection, instead of being recreated on each save (~10 s). Settings → Agent computer explains that Remove account appears after Remove access, on the host.
- Validation: lint, typecheck, build, size ratchet, core (619; new rename, copy_file, run-grant, egress reload and routing tests), service (103), Web (281), TUI (142), CLI (36). OrbStack live: executor-only pairing 7/7; TUI workspace 14/14 incl. new @ completion and Local refusal; agent computer 28/28 on OrbStack (new: failed Create gives a one-line error with Docker's output as details; proxy save took 4 ms with the same egress container; rebuild, rename, Remove account, cleanup). Rename moving sessions checked live on an in-process service: two real sessions moved from `abc` to `computer_helper`, none left under `abc`. Residual: an executor-only guest's refused requests return status 500 (message is clear).

## 2026-10-14 — v0.94.0 — Think renamed Deep

- Low and medium both reason, so the switch sets depth, not whether the model thinks: Think is now **Deep**, with no alias. Web pill **Deep**, `/deep` (TUI, Telegram, Web), `marifold ask --deep`, `[default].deep`, SkillApp `{ deep }`, API request fields, `responseMetrics.deep`, and `GET /v1/models` `deepOptions`. The sessions database keeps its `think` column; Ollama's wire field stays `think`.
- Safety net: `marifold doctor` gains **Deep setting**, warning about `[default].think` (otherwise silently ignored, leaving Deep off) and installed SkillApps using `think:` (which no longer compile); `--fix` renames both after backups (`.legacy-config/`, `apps/.legacy-skillapp/`), touching only `think: true|false`. `/think` answers that it was renamed, the SkillApp compiler says "`think` was renamed to `deep`", and `ask --think` is an unknown option. The bundled translator example uses `deep`.
- Validation: lint, build, size ratchet, core (612, new `DeepMigration` test), service (103), Web (281), TUI (141), CLI (36). Built CLI under a temp HOME: `doctor` flagged the config key and a `think:` app, `--fix` renamed both with backups, a second run was clean, `ask --think` was rejected. The user's own config and two apps still need `marifold doctor --fix`.

## 2026-10-13 — v0.93.0 — Global Think, medium/low effort per provider

- Think is one global switch, `[default].think`: the Web Think pill, TUI `/think on|off` and Telegram `/think` all save it (Telegram's was per chat); `ask --think` still overrides one run. The per-profile Thinking setting is gone (Web row, template line, `PATCH /v1/profiles` `think` now ignored); a leftover `think` in `profile.toml` is ignored, `marifold doctor` warns, and `doctor --fix` removes it in the same pass and backup as the model rewrite (section renamed **Profile settings**). SkillApp models and profile references that set `think` override it; one that omits it now follows the global switch (before, omitted meant off).
- Think on asks for medium effort and off for low, sent explicitly, never high (`config/ThinkReasoning`): ChatGPT and Copilot Responses models `reasoning.effort` (6.1 Sol used to get high on and its medium default off); xAI `reasoning_effort` (was not sent, so Grok always ran at high); Bailian/Alibaba Cloud `enable_thinking` (was a raw `think` key DashScope likely ignored), on both Chat Completions and the Responses API that agent runs and native search use; Ollama `true`/`false` (was `"high"`, which gemma4 treats as no thinking), with levels for gpt-oss; Anthropic adaptive at medium when on. `config/ReasoningRetry` wraps every adapter: a 400 naming the effort/thinking field retries once without it and, after that retry works, stops sending it to that model until restart.
- Memory recall no longer depends on Think: priorities 0..3 (simple greetings 0); 4..10 are kept but not recalled automatically. The Web pill is hidden for models Think cannot change (`GET /v1/models` adds `thinkOptions`). Web profile settings: the remove section is titled Danger zone.
- TODO: curated model-first selection design (after the weekly reset); paid checks that xAI and DashScope honor the new fields.
- Validation: lint, build, size ratchet, core (610, new wire-level `ThinkReasoning` tests for both wire APIs and the retry), service (103), Web (281), TUI (141), CLI (36). Live and free: local Ollama gemma4 thinks with `true` and not with `false` (the old `"high"` gave none); the retry wrapper recovered `hy-mt2`'s "does not support thinking"; built CLI under a temp HOME: `doctor` warned and `--fix` removed `think` with a backup. xAI and Bailian are from the docs only. Pre-existing: a plain `ask` on `hy-mt2` fails with "does not support tools".

## 2026-10-13 — v0.92.0 — One-line profile model, ChatGPT refresh through the proxy

- `profile.toml` states the model in one line: `model = "provider/model"` (split at the first `/`, so `ollama/maternion/hy-mt2:1.8b` works) pins it; `model = "default"` or no line follows the global default model. A value without a provider is rejected with a clear error. The older `provider` + `model` pair still loads; saving a model from the Web UI or `marifold model default --profile` writes the new line (Default writes `model = "default"`), and new profiles start with `model = "default"`. `--clear` help now says what it does.
- `marifold doctor` gains **Profile models**: each profile's model, the older form, a missing line, and a pin no longer in the model list (the reason a profile seemed not to follow a changed default: x-runner was pinned to `chatgpt/gpt-5.6-sol`). `doctor --fix` backs up `profile.toml` to `profiles/.legacy-profile-toml/` and rewrites the model in place, keeping comments and tables; pins stay pins. The TUI `/doctor --fix` still migrates instructions only.
- Web profile settings: a pinned model missing from the model list is shown as "(not in model list)" instead of falsely displaying Default, so choosing Default clears it.
- ChatGPT token refresh and the CLI ChatGPT sign-in now use the provider's `proxy` (as xAI already did), falling back to `HTTPS_PROXY`. A service without the shell's proxy environment refreshed directly and got OpenAI's "unsupported country" 403.
- Validation: lint, typecheck, core (605, new `ProfileModel` and `ChatGptTokenRefresh` tests, each failing without its fix), CLI (36), service (103), Web (281, new dropdown test). Built CLI under a temp HOME: `doctor` reported legacy, missing, and unlisted pins; `--fix` rewrote with backups; a second run was clean. OpenAI's token endpoint answered a dummy token through the user's proxy (401, not region-blocked). The user confirmed ChatGPT works after the proxy fix; their x-runner pin is unchanged until they set it to Default.

## 2026-10-13 — v0.91.0 — Marifold state and the agent computer across a workspace

- Marifold state follows who sent the request. A device's own local request has no hard block on `~/.marifold` (the `workspaces/` block is gone; each access still asks, never persistent). A request from another workspace device gets default deny with a readable allowlist (`RemoteStateAccess`): `profiles`, `skills`, `apps`, `schedules`, `tasks`, `prompts`, `runs` and their configured paths are readable with approval each time and never writable; `config.toml`, `workspaces/`, `service/`, `bridge/`, the sessions database, and anything added later stay blocked even with approval. Applies to host runs requested by a guest and to runs a guest executes for the host (executor-only devices keep everything blocked), in the file tools and the macOS shell sandbox.
- A request that names `~/.marifold` runs on the host under Automatic, where the profiles and skills live. Before, "show me `~/.marifold/profiles/painter/...`" from the office ran on the office Mac and was refused.
- The agent computer is visible from other workspace devices: Settings → **Agent computer** shows the host's computer with **Give access** / **Remove access** only (settings read-only, lifecycle and account deletion hidden). `AgentComputerRoutes` refuses everything else from another device with 403 `HOST_ONLY_SETTING`, judged by the bridge-authenticated sender, so the host's own Web UI keeps full control through its hosted workspace.
- Validation: lint, typecheck, build, core (599 + new state tests including a real Seatbelt run), service (103). Live harness `run-state-access.cjs` on OrbStack: 12/12 (the user's prompt from the guest runs on the host and reads the painter skill's `.vars-path.toml` after one approval; host `config.toml` and writes refused; host-local read of `workspaces/` approved; guest-executed run reads its configured profiles, not its config; guest computer status `managedHere: false`, lifecycle routes 403, profile access reaches the host). Web page not checked visually.

## 2026-10-13 — v0.90.1 — Agent computer: pinned DNS through the proxy, delegation warning

- With a proxy set, the egress no longer lets the proxy resolve names: it resolves them over DNS-over-HTTPS (`1.1.1.1`) through the proxy (local DNS may be poisoned where a proxy is needed), refuses private answers, and tunnels to the checked IP, so DNS rebinding cannot steer the proxy to the local network. If DNS-over-HTTPS is unreachable it falls back to local DNS, still pinning the address. Proxy rules that match domain names no longer apply to the computer's traffic. Without a proxy nothing changes.
- In a run that can use the agent computer, the `delegate_device` approval says so: downloaded content could try to steer the run, so approve only what matches the request.
- TODO: the default profile as the agent itself (avatars, official name, shared memory) for a design discussion.
- Validation: lint, typecheck, core (596). Live through the user's Clash: pypi, GitHub, Docker Hub and Aliyun reached by pinned IP (GitHub's from DNS-over-HTTPS, differing from local DNS); the LAN IP and a name resolving to 127.0.0.1 refused. Harness `run-agent-computer.cjs`: 22/22 functional checks; its cleanup check wrongly counted the user's own agent computer and is now scoped to the test instance (the test instance left nothing).

## 2026-10-13 — v0.90.0 — One agent computer, an account per profile

- The agent now has one computer instead of one per profile. Settings → **Agent computer** has **Create agent computer** / **Rebuild** / **Remove** for the computer and a **Profiles** list: **Give access** creates an account named after the profile (home `/home/<profile>`), **Remove access** keeps the account and files, **Remove account** deletes them. The `default` profile is the agent itself: its `marifold` account comes with the computer, is listed first, and cannot lose access.
- `/home` lives on a named Docker volume and accounts keep a fixed UID (from 2000), so **Rebuild** keeps every home folder with its owner; software installed outside home is lost. Accounts follow their profiles: `marifold profile rename` renames the account and home, deleting a profile (service or CLI) deletes its account, and changes made while the computer is unreachable apply on its next use. Sudo comes from the `marifold-agents` group.
- New profile names (CLI `init`/`rename`, Web create sheet) must be valid Linux usernames: lowercase letters, numbers, `_`, `-`, starting with a letter, at most 32 characters; system names (`root`, `ubuntu`, `marifold`, …) are reserved. Existing profiles keep loading; one whose name does not fit is told to rename itself before it can have an account.
- API: `POST`/`DELETE /v1/agent-computer/computer`, `PUT /v1/agent-computer/profiles/:profile` (`{access}`), `DELETE /v1/agent-computer/profiles/:profile`; the per-profile `/computers/:profile` routes are gone, and per-profile computers from 0.89 are removed on create.
- The proxy setting now also covers the base image: when Docker's own download fails (it uses its own network settings, which on a Mac without a system proxy go direct and get "Bad Gateway" from Docker Hub here), marifold downloads the image from the registry through the proxy (`ImageDownload`: bearer-token auth, platform from Docker, digest-checked blobs, loaded as an OCI layout with `docker load`). Failures show a short explanation, with the raw output under **Details**. Verified live: busybox through Clash in 4 s; a full Create with `ubuntu:noble` through Clash in 10.5 min (mostly apt through the proxy), then sudo and public internet as `marifold`. Page polish: closing notes and statuses in the body font with spacing.
- Validation: lint, typecheck, core (595), service (102), Web (280), CLI (36). Live harness `run-agent-computer.cjs` on OrbStack: 23/23, adding a second account with its own UID and home, cancel as that account, remove and give access again with files kept, the default account refusing removal, rebuild keeping files and owners (apt installs gone), rename via the CLI path, remove account, profile delete through the service, and an account deleted while the computer was stopped removed on next use. The workspace phase (guest → host routing) was not rerun; that routing is unchanged since v0.89.1.

## 2026-10-13 — v0.89.1 — Agent computer fixes from review

- In a workspace, Automatic now sends requests that mention the agent's computer ("use your computer…", "on your own Linux machine", "用你的电脑…") to the host, and runs executing on other devices no longer get the `computer_*` tools (they are told to delegate to the host). In v0.89.0 a guest-executed run could call `computer_get`, whose file landed on the host where the guest's run could not serve it.
- The egress proxy container is replaced whenever it is not running the current image, so an upgrade cannot leave an older proxy in front of the computers; removing everything also removes older images. `PUT /v1/agent-computer/settings` keeps fields that are left out (an empty string clears).
- Validation: core (593), service (102), Web (280). Live harness `run-agent-computer.cjs` with `WORKSPACE=1`: 18/18, adding the image build through a loopback proxy (apt traffic seen at the stand-in), settings merge, direct mode after clearing the proxy with the egress recreated on use, and a guest-sent "use your computer" request running on the host with its result downloaded on the guest.

## 2026-10-13 — v0.89.0 — The agent computer

- Settings → **Agent computer** gives each profile its own Linux computer: a Docker container (OrbStack, Docker Desktop, Colima, or Docker; Ubuntu 24.04 with Python, Node, git and build tools) where the agent works without approval prompts as `agent` with passwordless `sudo`. The page detects Docker, takes an optional proxy (`http://127.0.0.1:7890` becomes `host.docker.internal:7890` for the containers) and base image, and creates, rebuilds, or removes each profile's computer. Service routes `/v1/agent-computer/*` are device-local, never forwarded through a workspace.
- Tools for profiles that have a computer: `computer_exec` (cancelling the run kills the command inside), `computer_write_file`, `computer_put` (copies a file or folder from the user's device under its ordinary read approvals; credential stores, Marifold state, and folders containing them are refused even with approval), and `computer_get` (brings a file back as a downloadable run result). Device runs can use the host's computer, except `computer_put`.
- Isolation: no mounts, socket, privilege, or Marifold credentials inside; an internal network whose only exit is `EgressProxy`, which refuses loopback, private, link-local, CGNAT, ULA and reserved destinations in every spelling and local names. With a proxy setting it opens its own CONNECT tunnel to each checked host.
- Decision: containers driven by the host with `docker exec`, not an OrbStack machine paired as a workspace device (the spike showed an isolated OrbStack machine still reaches the Mac's LAN address). The executor-only role from v0.88.0 now serves other headless devices.
- Validation: lint, typecheck, core (592), service (102), Web (280) tests; egress filter table (IPv4 in IPv6, integer/octal forms, local names, rebinding). Live harness `output/bridge-review-orbstack/agent-computer/run-agent-computer.cjs` on OrbStack (temp `HOME`, mocked model, labels scoped to the temp config): 14/14 — image build and create (~90–210 s), sudo apt and sudo pip with no prompts, the Mac's LAN address, `host.docker.internal`, OrbStack's host address, other machines and the router unreachable as `agent` and root with and without the proxy, files in through `computer_put` and back as a downloadable artifact, `.marifold` and home refused, cancel kills the command inside, a loopback proxy chained with refused hosts never reaching it, and full cleanup. Only OrbStack was tested live.

## 2026-10-13 — v0.88.0 — Executor-only workspace devices

- `marifold workspace invite <ws> --executor-only` (or `{"access":"executor"}` on the `invite` operation) pairs a device that only runs work the host sends it, meant for the agent's own computer, where any sudo-capable process could read the device key. The access is an optional field in the host-signed membership (still version 1, so deployed bridges accept it), taken from the host's own invitation record, never the join request. The host refuses every bridge operation from that device except status and leaving, deny by default: no sessions, runs, files, starting runs, invites, renames, revokes, or device lists, even with its own key. Its executor is on from pairing; device lists show "executor only". Existing pairings stay full members.
- Isolation spike for the agent's computer (plan step 4): an OrbStack machine with `--isolated --isolate-network` still reaches the Mac's LAN address and other machines; a Docker container on an internal network behind a filtering egress proxy does not. The agent computer will be built on containers.
- Validation: lint, typecheck, core (585), service (102), CLI (36), Web (280), bridge and protocol tests. Live OrbStack harness `run-executor-access.cjs`: 7/7 (the guest's own service is refused on sessions, runs, starting a run, devices, invite and rename; the host's state is unchanged; a host run on the guest completes and its artifact downloads; the guest can still leave); `run-run-grants.cjs` 5/5 for full guests. All devices need 0.88.0.

## 2026-10-13 — v0.87.0 — Folder approvals for one run, unanswered approvals stop the run

- Approvals gain a `run` answer ("Allow folder for this run" in the Web sheet, `r` in the TUI): read and write tools propose the file's parent folder inside home (never home itself, sensitive or denied roots, or a folder containing them; the run's own folder for paths inside it), and later calls in that folder skip the prompt until the run ends. Grants live in memory on the run that answered, a write grant covers reads, and a delegated child run has its own grants, so a grant never covers another device. Guest executor calls carry the folder too. Shell, sudo, and full access still ask per command.
- An approval left unanswered until the timeout now stops the run (`failed`, nothing else attempted) instead of being silently denied while the run continued.
- Validation: lint, typecheck, core (584), service (102), TUI (141), and Web (280) tests. Live OrbStack harness `output/bridge-review-orbstack/run-run-grants.cjs` (temp `HOME`, mocked model): 5/5; four guest reads in two folders took two prompts instead of four, with the covered reads returning their content, and two guest writes took one. All devices need 0.87.0: the guest's assessment now reports the grant folder. Not done (in `TODO.md`): agent-proposed grants, the CLI prompt, remote TUI clients seeing grants made elsewhere.

## 2026-10-12 — v0.86.0 — Skill management across workspace devices

- A skill install, update, removal, or configuration sent from a guest device now runs on the workspace host, where skills live (Automatic only: a skill keyword plus a management verb, including Chinese verbs). Using a skill stays on the requesting device; an explicit device selection wins.
- Source paths default to the host. "Install abc from @office's ~/x" (`@device` after "from"/从 in an install or update request, or "my current device") still installs on the host but reads the bundle on that device: `manage_skill` `source_device` plus a new `executor.skillBundle` operation (executor opt-in, the device's own read policy, 100 regular files / 2 MB, no symlinks, never Marifold state, credential stores, or a folder containing them). Results name the device read from; runs are told which device sent the request. Possessive mentions (`@office's`) resolve. Other `@device` requests still run on that device.
- `manage_skill` gains `inspect` (lists installed skills and files, no prompt) and `configure` (writes one skill-local dotfile or `*.toml`, e.g. `.vars-path.toml`, optionally copied from another skill). A guest run asked to manage skills is told to delegate to the host.
- Cause: on 2026-10-12 an install requested from the office guest ran on the guest, which has no `manage_skill`, explored for 20 iterations, and prompted per file read.
- Validation: lint, typecheck, core (578) and service (102) tests. Live OrbStack harness `output/bridge-review-orbstack/run-skill-routing.cjs` (temp `HOME`, mocked model): 12/12, including guest-sent install + configure with two approvals, an `@guest` source installed on the host with one approval, and a 450 KB binary bundle intact across the bridge. All devices need 0.86.0: the guest executor operation is new. Plan: `jack-ai-lab/plans/marifold/2026-10-12-workspace-trust-and-agent-computer.md`.

## 2026-10-10 — v0.85.0 — Memory in agent runs, session owners, archive, earlier images, SkillApp executions

- Profile memory works in agent runs (every TUI/Web message): recalled into context with the memory policy, and updated from the final answer's hidden `memory_save`/`memory_forget` blocks plus the prompt fallback. Turns that call tools cannot write memory; task wording never triggers forgets; only a user's own session runs write (not delegated, child, or scheduled runs). `/remember` classifies recognizable facts (name, favorites, single-value preferences such as a drink, meetings) so a new value replaces the old one, keeps multi-statement text verbatim too, and stops a name at the next clause. Web Config gains "Show forgotten" with Restore (`POST /v1/profiles/:name/memories/:id/restore`).
- Session leases are owned by app per service, derived by the service: every browser/tab on a service's Web UI (local or over the network) shares one owner, its terminals share another, and a workspace device going through the bridge is its own device (bridge-authenticated, never client-supplied). A reload or second tab no longer shows "in use"; a cross-process run claim keeps two runs out of one session; a release made during a run applies when it ends, and a takeover's lease survives it.
- Archived sessions refuse new turns (409 `SESSION_ARCHIVED`); the Web shows an Unarchive banner and a visible archive filter, and the TUI adds `/archive`, `/unarchive`, and `/resume --archived`.
- Later agent turns can inspect images from earlier turns of the session (`earlier-image-N`, staged only when inspected; not offered on remote-device runs).
- SkillApps: every button operation runs as a cancellable execution with the running panel; state sync is debounced and no longer dims the button; triggers owed by a start's edits run after it; inline run errors; invalid apps listed with their error; attachment image preview; View source/Download disabled while generating; Row/Column `align` (builder centers action rows); Skill `reads:` exact-file grants (credential stores refused). Fixed a trigger race that could hang an update.
- Also: Web `/btw` hidden; offline-device downloads return a JSON error; TUI picker and archive logic split out of `App.tsx`. Refactors in separate commits.
- Validation: lint, build, typecheck, all suites in a 60-row PTY (core 567, service 102, Web 280, TUI 141, CLI 36); OrbStack rejoin/takeover 6/6, TUI remote workspace 12/12, delegation + downloads 10/10; an independent review's findings fixed with regression tests. The user re-tested the step-3 checklist items after restarting the service.

## 2026-10-10 — v0.84.0 — Sessions saved on send, `/btw` side questions, agent-only TUI

- A run saves its prompt when it starts (after reading the history it must not repeat, before it reports `running`) and its outcome when it ends, so a new session exists, and can be retried, before any answer. Switching away and back mid-run now shows the request above the live run card (it used to be missing until the session was reloaded after the run). An early failure (engine preparation, run workspace) still answers the saved prompt; a terminal run displaced by a takeover still saves its outcome; a prompt left unanswered by a stopped service gains its answer when regenerated, if it is the newest. Edits still replace their exchange only when they complete. The Web refreshes the session list when a run reports running.
- TUI `/btw <question>`: a one-off, tool-less `ask` that sees the visible conversation (including a running task's progress) and is never saved; the answer opens in a panel below the run line (↑/↓ scroll, c copy, Esc close), whether or not a task is running. Plain text typed during a run now steers it. The conversation travels in the prompt because the service's `/v1/ask` has no `userContext`. The Web `/btw` still steers (side chat deferred in `TODO.md`).
- The TUI is agent-only: the hidden chat mode, its run path, and the remote chat stream are removed; skills declaring `mode = "chat"` run as lean agent turns. `marifold ask` stays a one-shot chat call (no agent loop) and sets its answer off with blank lines in a terminal.
- `/stop` shows "Cancelling…" in the status line until the run ends, then records "Cancelled." once. Web profile settings can remove the avatar.
- TUI layout tests pin a 100×24 terminal; they failed under `pnpm gate` in tall terminals because Ink fell back to the real terminal size.
- Refactor (separate commit): agent usage tallying moved to `agent/AgentUsageTally.ts` to make room in `AgentRunner.ts`.
- Validation: lint, typecheck, build, and all suites in a 60-row PTY (core 544, service 98, TUI 139, Web 275, CLI 36). The user confirmed in the Web UI that a new session is listed on send and reopens after switching away (after restarting the service: a running service keeps its old code). Not checked live: the `/btw` panel, the cancelling status, and the avatar control.

## 2026-10-10 — v0.83.1 — `--resume` and `--sessions` against a remote default workspace

- `marifold --resume <id> --takeover` now works when the session lives in a remote workspace. The host refuses to read a session another client holds, so the TUI launch takes it over first and then reads it (it used to fail with "in use"). With a mismatched `--profile`, the takeover happens before the profile refusal.
- The in-use error for a held session in a remote workspace now carries the `--takeover` hint.
- When the default workspace is offline, `--resume` (with or without an id) and `--sessions` stop with `Workspace "<name>" is offline.` instead of opening Local; plain `marifold` still falls back to Local with a notice.
- Validation: TUI tests (138) pass. New local, git-ignored harness `output/bridge-review-orbstack/run-tui-workspace.cjs` (+ `ptydrive.py`) drives the real TUI in a PTY against a remote "Home" through the OrbStack bridge: 12/12 checks pass (missing/held ids, `--takeover`, profiles, bare `--resume`, `--sessions`, takeover mid-use with `/takeover`, four offline cases). Rejoin 6/6 and 55/55 delegations pass. `expect` proved unreliable for driving the TUI here; use the PTY driver.

## 2026-10-10 — v0.83.0 — TUI keeps a taken-over session; `--sessions`

- When another page, terminal, or app takes over the session open in a TUI, the TUI keeps its transcript and session instead of starting a fresh one. Messages (and `/retry`, `/compact`) only show a warning, and the new TUI-only `/takeover` moves the session back here; `/new` or `/resume` leave it. The warning now lists every way forward, and warn/error notices have a blank line after them.
- `marifold --sessions` opens the TUI on the recent-session picker (Esc exits); it conflicts with `--resume`/`--takeover`. Bare `--resume` is unchanged.
- The session-in-use message says "page, terminal, or app"; `marifold session` reads "Inspect Marifold sessions."
- Follow-up review: `--sessions` keeps its picker when the default workspace falls back to Local; `useSessionLease` takes the session id as a parameter instead of reading it from a ref during render.
- Validation: typecheck clean and all package tests pass (core 541, service 96, web 274, tui 138, cli 36). Not checked live: no two-client takeover run in the OrbStack guest yet.

## 2026-10-10 — v0.82.0 — Splitting the large files

Behavior-preserving splits of the files the health check left on the 800-line ratchet. Every moved declaration and CSS rule was checked verbatim by script; public exports keep their paths (moved types are re-exported), and the core declarations for `index`, `SkillAppCompiler`, `SessionResolver`, and `MemoryStore` are unchanged apart from private members.

- `SessionResolver.ts` 1,292 → 983: the attachment, response-metrics, and display tables move to `SessionAttachmentsTable`, `ResponseMetricsTable`, and `SessionDisplayTables` (SQL text byte-identical; a legacy attachment schema migrates with identical output before and after).
- `MemoryStore.ts` 1,252 → 463: helpers split by call graph into `MemoryText`, `MemoryConflicts`, `MemoryRecords`, `MemoryJsonl`, `MemoryRanking`, `MemoryMerge`, and `MemoryTypes`.
- `SkillAppCompiler.ts` 1,016 → 640: `SkillAppCompilerSupport` (compile state and checks) and `SkillAppValidation`; the evaluator stays whole.
- Web `state/thread.ts` 819 → 392: `runEvents`, `threadItems`, and `threadTypes`.
- Web `AppsScreen.tsx` 1,238 → 627 and its CSS 826 → 369: `SkillAppLayout.tsx` with `SkillAppLayout.module.css`, and `skillAppHelpers.ts`. All 120 CSS rules keep their media/container context, no class is shared between the two modules, every `styles` reference resolves, and keyframes stay with their animations.
- Web `useAgentController.ts` 1,272 → 1,147: the `/command` switch moves to `agentCommands.ts` behind the same `useCallback` dependencies, with a new controller test that fails if the command context is mis-wired.
- Not split, with reasons in `TODO.md`: `AgentRunner.ts`, the rest of `MarifoldRuntime.ts`, and Web `sendMessage`.
- Validation: full gate passes (1,099 tests, one existing skip); real terminal 44/44; live OrbStack rejoin, takeover, in-use lists, and 55 delegations pass. Web e2e: 8 of 10 pass, including the Apps screen; the other two fail identically at v0.80.0 (pre-existing, recorded in `TODO.md`), and the suite ran under a temporary `HOME` because its fixture writes into `~/.marifold/runs`.

## 2026-10-09 — v0.82.0 — Publish gate, cleanup, and UI tokens

- Publishing to npm requires `pnpm gate` (lint, typecheck, build, tests on a clean, committed tree) to have passed on the exact commit; each public package's `prepublishOnly` runs `scripts/release-check.mjs`. GitHub CI stays deferred: a solo project gets the same guarantee at publish time.
- Removed the unregistered `commands/chat.ts` (dead since v0.69.0); the TUI sudo test no longer imports core internals.
- `TODO.md` keeps only unbuilt work; the roadmap's shipped ladder runs through v0.81; the vision names the agent-first path and device-hosted workspaces.
- Web `--warning` and `--scrim` tokens replace raw colors and five backdrops (two become slightly darker, 32% → 36%); `MOBILE_QUERY` is shared; the RunCard spinner honors reduced motion; the TUI code color moved into its palette.
- Validation: the gate passed end to end and the publish guard accepted its stamp; Web (273) and TUI (137) tests, lint, and the Web build pass.

## 2026-10-09 — v0.81.0 — TUI session picker and `--resume` errors

- `/resume` shows a session's title when it has one, marks sessions another page, terminal, or device holds with `[in use]`, and keeps their rows from opening: Enter warns, Shift+Enter (or T, since many terminals send Shift+Enter as Enter) takes the session over. Picker columns now align by terminal width, so CJK titles no longer push the hints out of line.
- `marifold --resume <id>` no longer opens an empty session when the id is missing or held elsewhere: the launch ends with an error and exit code 1, the in-use message suggests `--takeover`, and a failure in the default workspace no longer falls back to Local. A resumed session opens under its own profile unless `--profile` names one; a conflicting `--profile` is an error.
- `GET /v1/sessions` summaries carry `inUse: true` for sessions a client other than the caller holds (`SessionLeases.markInUse`); the flag also crosses workspace bridges. The Web UI does not show it yet.
- Validation: TUI harness covers titles, the badge, the Enter warning, and takeover by T and by a CSI-u Shift+Enter; a service test checks the flag is relative to the caller. Real terminal (the full 39-check run plus a picker run): standalone and service-path `--resume` of a held or missing session exit 1 with their messages, and `/resume` tags, warns, and takes over a session another client holds. Live OrbStack: the host and the guest each see the session the other holds as in use through the bridge.

## 2026-10-09 — v0.81.0 — Code health: enforced rules, guards, and module splits

A repo health check compared the code with the rules in `AGENTS.md`, `CLAUDE.md`, and the owner's global harness, then installed enforcement so the same drift cannot return. No behavior change apart from the fixes listed; no version bump.

### Baseline (measured before the changes)

- Lint-measured: 0 brace violations (already enforced), 5 explicit `any`, 1 import cycle (runtime channel), 197 type-only imports without `import type`.
- Hard-wrapped Markdown prose: 2,464 lines in scope (2,470 total; `.projnavi/` and `examples/` excluded).
- Files over 800 lines: 11, 10 of them source (the generated `docs/design` bundle is excluded). Highest churn since 2026-08-01 (88 commits): `MarifoldRuntime.ts` 26, `AgentRunner.ts` 23, Web `useAgentController.ts` 19, TUI `App.tsx` 15.
- Docs: `docs/architecture.md` predated the TUI, client, Web, workspace, and bridge packages; no `spec/ui.md`; the projnavi index was six weeks stale.

### Gates added

- `.githooks/pre-commit` runs any global pre-commit hook, then `pnpm lint`; enable it per clone with `git config core.hooksPath .githooks`.
- Biome rules `noExplicitAny`, `noImportCycles`, and `useImportType` join `useBlockStatements`; a `noRestrictedImports` override keeps `@marifold/core` and `@marifold/service` out of the Web UI except the type-only `src/api/types.ts`.
- `scripts/markdown-wrap.mjs` rejects hard-wrapped Markdown prose (`--fix` joins it); `scripts/check-file-sizes.mjs` with `.file-size-baseline.json` is an 800-line ratchet: listed files may shrink but not grow.
- Mechanical conversions (type imports, Markdown unwrap) are listed in `.git-blame-ignore-revs`; use `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

### Docs

- Rewrote `docs/architecture.md` from the code (runtime pieces, package responsibilities, dependency directions with enforcement, trust boundaries, glossary, dated decisions) and `AGENTS.md` (current stack, boundaries, code style, validation).
- Added `spec/ui.md`, recording the existing Web tokens, typography, layout, and patterns, the TUI palette and conventions, and measured drift as open questions.
- Refreshed the projnavi notes, glossary, and claims for the current packages and today's splits.

### Refactors (behavior unchanged, moved code verified verbatim)

- `@marifold/client` owns the session lease routes and the renewal loop (`renewSessionLease`, busy versus transient errors); the Web UI and TUI no longer duplicate them, and Web screens no longer build lease URLs.
- `MarifoldRuntime.ts` 1,911 → 1,032 lines: `ProviderEngines` (engines, OAuth refresh, Priest config), `SkillAppOperations`, and `ChatTurns` (`ask`/`stream` with the chat tool loop) moved out behind closures, so test spies still apply. The emitted public declarations are unchanged.
- TUI `App.tsx` 1,294 → 925 lines: `useRuns`, `useApprovals`, and `useSkills` hooks, after the App harness gained skill-run and approval-modal tests.
- Web `useAgentController.ts` 1,411 → 1,272 lines: `useSessionLease`, session polling helpers in `api/sessions`, and stored-attachment conversions in `sessionAttachments.ts`; `api/` is again the only Web layer that builds service URLs.
- `AgentRunner.ts` was reviewed and not split: it has one responsibility, and its 366-line loop should be cut together with the request-assembly work in `TODO.md` (context provenance).

### Fixes found along the way

- Web: the Profile and Session search fields used the undefined `var(--brand)` for their focus border (since v0.49.0), so it fell back to the text color; they now use `--brand-fill`.
- `createAgentRunner`'s doc comment sat on `resolveAgentConfigForProfile`; `theme.ts` named a nonexistent `tokens.css`.

### Validation

- Each commit passed the pre-commit lint; each refactor ran its package tests, rebuilding dependencies first where tests resolve `dist`. Final gate (`pnpm lint && pnpm -r typecheck && pnpm -r build && pnpm -r test`) passes: 1,095 tests, one existing skip.
- Real terminal: 36 of 36 checks, including a new check that a standalone TUI renews its own lease (the expiry advances 15 s). Live OrbStack after the runtime split: rejoin and takeover through the bridge pass, and 55 of 55 delegations complete.

### Deferred

- GitHub CI (owner's call for later).
- Large files kept on the ratchet: `SessionResolver.ts` 1,292, `MemoryStore.ts` 1,252, `AgentRunner.ts` 1,232, Web `AppsScreen.tsx` 1,238 and its CSS 826, `SkillAppCompiler.ts` 1,016, Web `state/thread.ts` 819, Web `useAgentController.ts` (`sendMessage` and `runCommand`), and `MarifoldRuntime.ts` (agent runner wiring and the store facade).
- Tests that import other packages' internals; stale `TODO.md`, `docs/roadmap.md`, and `docs/vision.md`; the `spec/ui.md` open questions (type scale, radius literals, warning and scrim tokens, a shared breakpoint, the RunCard spinner's reduced motion).
- No check yet that CSS custom properties referenced by the Web UI are defined (the `--brand` slip would have been caught).
- `packages/cli/src/commands/chat.ts` (`registerChatCommand`) has not been registered since v0.69.0; remove it or wire it back.
- Standalone TUI: keys typed during its startup remount arrive while the terminal is still in cooked mode, so they echo and Enter inserts a newline instead of sending.

## 2026-10-09 — v0.80.0 — Session takeover, robustness, and code standards

Release of the work since v0.79.2: session takeover between the owner's devices, send progress for slow uploads, robustness and workspace edge-case fixes, brace enforcement, and the service route split. Paired devices must both run 0.80.0.

### Session takeover and send progress

- Move a session open on another of the owner's devices here: the Web UI shows **Open here** under the "in use" notice, and the TUI accepts `marifold --resume <id> --takeover` (and suggests it when a session is busy). The lease route takes `{ "takeover": true }`, also through a workspace bridge. The displaced client finds out at its next renewal. A service-hosted task keeps running for the new owner and still saves its turn; a task inside a displaced local terminal process is cancelled, since it cannot move.
- Show that a message is on its way before its task starts: the Web UI shows "Sending… (size)" where "Thinking…" will appear, and the TUI status reads "Sending" until the first run event, so a large image uploading through a bridge no longer looks unresponsive. No cancel while sending: an aborted upload can still have created the run on the host.
- Validation: full gate passes (1,089 tests, one existing skip); new tests fail on the previous code. Real-terminal check: plain resume is refused while another client holds the session, `--takeover` opens it with its transcript and displaces that client, and `--takeover` without `--resume` is rejected. Live OrbStack: a guest takes a host page's session over through the TLS bridge; rejoin and 55-delegation checks still pass.

### Service route modules

- Split `packages/service/src/MarifoldService.ts` (1,253 → 362 lines) into route modules beside the existing `RunRoutes`/`ProfileRoutes`/ `WorkspaceRoutes`: `ConfigRoutes` (config, providers, models), `SkillAppRoutes` (skills, apps, app instances), `SessionRoutes`, `ChatRoutes` (`/v1/ask`, `/v1/chat/stream`), `TaskRoutes`, and `ServiceErrors`; profile read routes joined `ProfileRoutes`, and shared query parsers moved to `Validation`. `MarifoldService` keeps service wiring, shared session-request accounting, health, status, change revisions, and schedules.
- Pure move: route bodies are byte-identical (checked with `git diff --color-moved`); the Fastify route table with hooks is unchanged apart from print order. Full gate passes (1,081 tests); live OrbStack rejoin and 55-delegation checks pass.

### Braces on every control-flow body

- Require braces on every `if`/`else`/loop body, including single statements, as the owner's coding standard. Biome 2.5.15 (pinned dev dependency, linter only, single rule `useBlockStatements`; formatter and import sorting off) enforces it through `pnpm lint`, now part of the `AGENTS.md` gate. Biome was chosen over typescript-eslint because TypeScript 7 has no JavaScript parser API.
- Convert all existing bodies mechanically (282 source files; the generated `docs/design/support.js` is excluded). Biome's fix kept short bodies inline (`if (done) { return; }`); spacing glitches it left on 42 multi-statement lines and 9 trailing-comment lines were normalized.
- Validation: lint reports zero violations; full gate passes (1,081 tests, one existing skip). Behavior is unchanged by construction.

### Robustness and workspace edge cases

- Service errors keep their meaning: malformed, oversized, or unsupported request bodies return their 4xx status instead of 500; host file paths in system errors are shown only to clients on the same device. Bridge policy refusals arrive as 403 (`HOST_ONLY_SETTING`, `WORKSPACE_FORBIDDEN`) and workspace join refusals as 400/409, and a vanished artifact file is a 404.
- `read_file` opens files non-blocking and refuses FIFOs, sockets, and devices, so a named pipe can no longer hang the service; files over a few hundred KB are read only for the head and tail the tool keeps.
- One unreadable schedule file or invalid cron no longer stops every schedule; invalid files are reported once and skipped, and a schedule removed during a tick no longer aborts the others.
- `config.toml` is replaced atomically (temp file plus rename, keeping its mode and any symlink), so a service re-reading it never sees a truncated file.
- An OAuth refresh that rotates tokens is kept when the same provider was edited meanwhile (for example its proxy); only a concurrent sign-in wins. The deliberate v0.53.1 transport retry of xAI refresh is unchanged.
- Workspace edge cases: removing a hosted workspace keeps downloads of runs that executed on this device; a fresh invitation replaces a saved pairing only after the bridge refused it (revoked or removed), never during an offline host, reconnect, or version mismatch; a revoked guest cancels the host's work on it at once instead of when its lease expires; forwarded bridge responses carry `nosniff` and a sandbox CSP.
- TUI: `[image #n]` numbers only the images dropped into the prompt; `/image` attachments no longer shift them or get dropped from the turn.
- Device execution: on Linux, `sudo_exec` jobs enforce the 10-minute limit as root through coreutils `timeout` (an unprivileged worker cannot stop a root command, and sudo does not relay signals here); timed-out jobs report the limit instead of hanging as running. Scoped `shell_exec` runs in its own process group: background processes it leaves are stopped two seconds after it exits (previously they ran on and the call waited for its full timeout), and a timeout or cancellation stops the whole group. Durable job records older than a week and expired session-lease rows are pruned.
- Not changed, by design: deleting a typed `[image #N]` tag in the Web composer removes that attachment (v0.79.0 behavior); generated run outputs are kept for downloads; the sudo key exchange is not target-signed, because a host that issues membership certificates could also forge a target identity.
- Fix intermittent TUI picker tests: they pressed Enter after the picker was drawn but before it subscribed to input. They now wait for the frame, yield once, then select; 12 of 12 suite runs pass under three-way concurrent load (previously 3 of 9 failed).
- Validation: full gate passes (1,081 tests, one existing skip); each new test fails on the previous code except the FIFO case, which blocks the old test worker outright. Live OrbStack: a root `sleep 120` stops at a 3-second test limit with exit 124; an offline host keeps a valid pairing and a revoked guest rejoins with a fresh invitation (~10 s); 55 delegations complete.

## 2026-10-08 — v0.79.2 — Security and workspace hardening

- Release a guest executor's capacity slot when a run finishes. Each finished run previously held one of 50 slots for 24 hours, so a guest refused every delegation after 50 runs a day ("Execution capacity reached") until restart. Reproduced live on the OrbStack guest (run 51 failed); after the fix, 55 consecutive delegations complete.
- Assess file tool paths at their real destination. A dangling symlink inside the working folder no longer passes as a new in-folder file while the write creates its target elsewhere. Approvals report the destination, so trusting a folder never applies to a link's location.
- Persist a trusted folder before trusting it for the run or Telegram bridge. The profile layer's refusal of broad folders (now compared by real path, so a symlink to home counts as home) can no longer leave home trusted in memory. A refused Web/TUI trust keeps the approval open; Telegram allows the call once.
- Keep provider endpoints and credential references on the host. Paired devices can no longer add, reconfigure, or remove providers, or set a model's server URL or key variable. A query string no longer bypasses the host-only `PATCH /v1/config` key filter (previously any key could be set this way).
- Make session reservation tolerate real networks. A running task now holds its session until it ends, so closing the starting tab no longer lets another client take the session and lose the finished turn. Web and TUI clients end a session only on `SESSION_BUSY`; a network drop or service restart retries instead of cancelling the remote run or clearing the Web thread. Web renews when a tab becomes visible again. The remote TUI now waits up to 1.5 seconds for in-flight lease releases before exiting; against a local service the release already completed in a real-terminal check, so this only guards slower connections.
- Real-terminal (pty) checks with an isolated HOME: fullscreen and inline TUI launch, resize redraw, Ctrl+C and SIGTERM exits restore terminal modes; a service-connected TUI holds its session while open (409 for another client) and frees it immediately on quit.
- Keep terminal control sequences in model, tool, and remote output inert. The CLI (`agent`, `ask`, `chat`, errors, approval prompts) strips every escape and control character except tab and newline, so output cannot move the cursor over an approval prompt, retitle the window, or write the clipboard. Ink 8 already drops cursor movement and most OSC from TUI text but keeps OSC 8 hyperlinks (visible text that opens another URL); the TUI now filters device-control strings from every frame.
- Refuse SkillApp read permissions on sensitive account data (`~/.ssh`, `~/.gnupg`, `~/Library/Keychains`) and folders containing it. SkillApp reads are auto-approved, while ordinary runs approve these paths one access at a time. An existing App declaring such a path now fails to load with that reason.
- Scope durable device jobs to the workspace that started them. A device that joined several workspaces no longer lists or returns one workspace's full-access or `sudo_exec` job output to another; its own runs still see all.
- Validation: full workspace typecheck and build; 1,067 tests pass with the one existing skip, each new regression test failing on the previous code. Live OrbStack: 55 consecutive delegations through the bridge complete on the updated guest. The full-access OrbStack harness was not rerun (its test Tailscale service is stopped); the job-scope change is covered by the built device worker in unit tests.
- Synchronize versions to 0.79.2; rebuild from clean output, and verify every packed package version and the packed CLI version. Paired devices must both run 0.79.2.

## 2026-10-06 — v0.79.1 — Connected workspace sessions and rejoining

- Preserve the client session owner through workspace API forwarding and host injection, fixing session opening failures on connected devices while keeping ownership renewal, competing-client rejection, and owner-only release intact.
- Allow a fresh invitation from the pinned host to replace an unavailable guest pairing without deleting its workspace entry or startup default. Active pairings and locally hosted workspaces remain protected from replacement.
- Add Web rejoining with the saved bridge URL and executor preference. Revoking the current device clears its active connection and opens the invitation form; revoking another device keeps the current connection.
- Verify targeted session forwarding, workspace bridge, and Web popover tests. Live OrbStack checks cover session opening, self-revoke, fresh-invitation rejoin, and transcript reads afterward. User confirmed the mock Web workspace works.
- Synchronize versions to 0.79.1; clean workspace build and typecheck pass. The full suite passes 1,049 tests with one existing skip. All six packed packages and the packed CLI version match the release.

## Unreleased — pnpm 12 workspace tooling

- Pin pnpm 12.9.1 in the root package manager field for every workspace package and document Corepack setup. Retain existing application dependency resolutions; pnpm adds its own package-manager metadata to the lockfile.
- Verify root and package-directory version selection, frozen-lockfile install, synchronized package versions, workspace typechecks, and workspace build. No application tests rerun for this tooling-only change.

## 2026-10-05 — v0.79.0 — Exclusive sessions and composer token editing

- Reserve open sessions across Web pages, local TUI processes, and remote TUI clients. Block a second client with a session-in-use message; renew ownership every 15 seconds and recover abandoned claims after 60 seconds.
- Delete complete `$skill`, `/command`, and `[image #N]` tokens with Backspace at their end in both composers, preserving ordinary text and IME editing. Removing an image tag also removes its attachment and renumbers later tags.
- Load only the images still referenced by edited or recalled TUI prompts and normalize their display tags, avoiding failures from unused older image paths.
- Reused the passing workspace suite (1,041 tests, one existing skip) and subsequent targeted TUI checks (18 tests) for the final attachment changes. Verified the synchronized release versions, clean workspace build, and packed CLI version.

## 2026-10-05 — v0.78.2 — TUI prompt history and completed run details

- Complete and highlight whitespace-delimited `$skill` and `/command` tokens at the cursor, including inline tokens and later input lines, preserving arguments.
- Keep local image uploads as original absolute paths in session attachment records rather than encoded bytes. Preserve exact prompt/image associations during recall; missing image references require reattachment instead of guessing another session image. Existing embedded and Web uploads remain readable.
- Keep host paths out of service transcripts and serve validated local images through the authenticated image route; moved/deleted sources return 404.
- Collapse reasoning summaries and intermediate progress text when runs end; Ctrl+O reveals completed details. Keep final answers, tool results, and errors visible. Add a blank row above the transcript history hint.
- Verify local-path persistence, distinct-image recall after restart, missing-file delivery, completion parsing, and live/collapsed reasoning in both TUI layouts. User accepted hint spacing; no visual tests for that presentation-only change.

## 2026-10-05 — v0.78.1 — TUI selection, resume, and resize fixes

- Keep dropped images with recalled prompts and unfinished drafts. Both startup resume and the session picker restore saved user prompts; retained images load lazily on resubmission through local storage or authenticated workspace routes. Missing saved images fail explicitly instead of sending only placeholders.
- Add composer drag selection and copy-on-release with shared `Copied` feedback. Preserve blank transcript rows while selecting and exclude the left padding from highlighting. Join visual wraps when copying while retaining explicit newlines, paragraph breaks, and code lines.
- Redraw the alternate screen after width/height resize bursts, preserving drafts and clearing stale rows and borders. Use lighter grey submitted-prompt borders (`#999999`) and preserve the Web Settings version tag's lowercase `v`.
- User confirmed transcript selection padding and spacing fixes. Reuse focused development regressions and unchanged-package tests. All 101 TUI tests and workspace typecheck pass; verify synchronized 0.78.1 versions, a clean build, all six packed package versions, and the packed CLI version.

## 2026-10-05 — v0.78.0 — Full-screen TUI

- Upgrade the TUI to stable Ink 8.0.0 / React 19.3.0 with matching React types; use Ink's terminal-size hook and preserve modified Enter through the input boundary.
- Default to full-screen with configurable `[tui] fullscreen`; explicit launch flags override environment preferences and config. `--no-fullscreen` retains inline scrollback for both local and service-connected workspaces. Preserve TUI preferences across config rewrites and support `config get/set tui.fullscreen`.
- Keep the composer pinned beneath a bounded, cached transcript viewport. Add wheel/page scrolling, paused history following, mouse caret placement, and drag selection with copy on release and stable text during streaming.
- Align history hints with the transcript, show `Copied` at the right edge, and remove fenced code block borders.
- Add Option/Alt word movement and backward word deletion, with Ctrl-arrow and readline Alt+B/Alt+F support and Unicode word boundaries.
- Use grapheme/cell-aware input editing and wrapping; preserve literal bracketed pastes and restore terminal modes on normal exit, SIGTERM, and SIGHUP.
- Local selection copying uses platform utilities; SSH/fallback copying uses terminal-controlled OSC 52. Real terminal clipboard acceptance remains user-dependent.
- Verify workspace typecheck/build and all package tests (86 TUI tests); peer and synchronized-version checks pass. PTY checks cover mouse drag/copy, click editing, submission, normal exit, SIGTERM/SIGHUP cleanup, and inline override.
- Synchronize versions to 0.78.0, rebuild from clean output, and verify all six packed package versions and the packed CLI version.

## 2026-09-29 — v0.77.3 — Live OAuth credential reload

- Reload saved xAI, ChatGPT, and Copilot credentials before provider requests so CLI reauthentication takes effect in running services and TUIs.
- Serialize refreshes within a process and preserve concurrent reauthentication and unrelated saved config changes. Separate processes/devices still need independent rotating credentials.
- Add six regressions for live xAI reauthentication, concurrent refreshes, in-flight sign-in replacement, config preservation, and failure recovery.
- User confirmed xAI works after reauthentication and service restart.
- Reuse passing workspace build/typecheck, 506 core tests, 263 Web tests, 65 TUI tests, and 35 CLI tests. The full suite retains one service artifact streaming failure outside the OAuth path; nine tests were skipped.
- Synchronize versions to 0.77.3 and verify a clean release build, package versions, and the packed CLI version. Live xAI refresh remains unverified.

## 2026-09-29 — v0.77.2 — Inline composer completion

- Complete `/`, `$`, and `@` tokens at the cursor anywhere after whitespace, preserving text before/after the token and highlighting inline selections.
- Route inline device mentions before execution and reject multiple targets. Inline command/skill references remain prompt text; direct invocation stays at the beginning of the message. Preserve email and path handling.
- Cover the three reported examples, caret placement, inline device routing, conflicting targets, and ordinary email/path text.
- Reuse passing typecheck/build and 963 tests (one optional bridge test skipped). Verify synchronized 0.77.2 versions, a clean rebuild, all six packed packages, and the packed CLI version.
- User confirmed Home-to-MacBook Pro sudo execution, Tailscale restart, and closing WeChat on the guest.

## 2026-09-29 — v0.77.1 — Web sudo approval fixes

- Mark the masked sudo field as one-time entry to discourage Chrome login saving; clarify that Marifold's no-storage promise does not control browser password managers. Browser acceptance remains a manual check.
- Preserve the encrypted sudo response through AgentScreen's approval callback. The screen previously dropped it, so the service rejected correct password entry as missing encrypted authorization.
- Add a full-screen regression covering password entry through the approval API body and successful target-side decryption, without exposing plaintext.
- Reuse passing development typecheck/build, 259 Web tests, and the three focused sudo tests after the autocomplete change. Verify synchronized 0.77.1 versions, a clean rebuild, all six packed packages, and the packed CLI version.

## 2026-09-29 — v0.77.0 — Device mentions and requester-side sudo

- Add leading `@device` completion to the Web composer using live workspace device discovery, with keyboard selection and existing token highlighting.
- Resolve mentions on the host before execution; keep targets per-message and fail closed for unknown, ambiguous, offline, or disabled devices.
- Cover routing/default precedence, quoted names, invalid targets, bridge device discovery, and completion that preserves existing task text.
- Add general `sudo_exec` with a fresh, command-bound encrypted password prompt on the requesting Web UI/TUI/CLI; target full access and OS sudo policy remain required.
- Carry encrypted responses outside model/tool inputs and event replay; keep target keys transient and pass decrypted credentials only through private process pipes. Ignore sudo's cached authentication and never persist passwords.
- Verify encrypted bridge flow in all three directions, credential expiry/replay rejection, masked UI input, and real Linux sudo success/failure in OrbStack. Native macOS sudo acceptance remains a real-device test.
- Pass workspace typecheck/build and 957 tests (one optional bridge test skipped). Synchronize release versions to 0.77.0; refresh the unchanged lockfile, rebuild from clean output, and verify all six packed packages and packed CLI version.

## 2026-09-29 — v0.76.0 — Device-local full execution

- Add local `execution mode scoped|full` opt-in, shared local/remote `shell_exec access=full`, per-call approval, and OS-account execution on macOS and Linux. The default scoped sandbox remains unchanged.
- Persist detached shell jobs and expose `shell_job_status` / `execution jobs` so bridge loss and run cancellation do not interrupt recovery commands.
- Add an optional standalone macOS Tailscale preflight/restart workflow using existing OS permissions, with bounded startup recovery and separate restart and VPN readiness results. No administrator permissions are installed.
- Document MacBook Pro setup and real-device testing in `docs/device-execution.md`. Real macOS Tailscale restart remains unverified.
- Pass workspace typecheck/build and 941 tests (one optional bridge test skipped), including bidirectional full-access bridge tests. In disposable OrbStack Linux, Marifold jobs restart a real test Tailscale daemon, report injected startup failure, and recover it; tunnel checks verify failure and recovery. A full-access job also completes across a forced bridge socket disconnect, followed by successful bridge execution. No personal tailnet or real Mac VPN was stopped.
- Synchronize manifests and CLI to 0.76.0; refresh the unchanged lockfile. Reuse the full development suite, pass a clean build/typecheck and five bridge/version tests, and verify six package versions plus the packed CLI version.

## 2026-09-28 — v0.75.1 — Local Home device delegation

- Attach local service agent runs to this device's hosted workspace so Home conversations receive `list_devices` and `delegate_device`, including with Local as the startup default. Joined workspaces remain explicitly selected.
- Explain bridge-based execution and its permission limits to the model; retain guest executor opt-in, once-only approvals and scoped filesystem/shell access.
- Pass workspace typecheck/build and 928 tests (one optional bridge test skipped), including Home-to-guest and guest-to-Home delegation, forwarded approvals, execution-device identities and artifact downloads.
- Verify real HTTP/WebSocket transport and macOS shell execution with a local mocked model. A disposable OrbStack Linux guest additionally passes file execution while its real Tailscale tunnel is stopped or fails to start, tunnel recovery and guest-service reconnection through a local HTTPS bridge.
- Test controls perform daemon management outside Marifold. Linux shell execution remains fail-closed; privileged service management and a real-device macOS Tailscale restart remain unimplemented/unverified.
- Synchronize all workspace/CLI versions to 0.75.1, refresh the lockfile (unchanged), and pass typecheck plus a clean build. Reuse the full development suite and rerun five bridge/version tests; verify all six package tarballs, internal package dependencies and the packed CLI version.

## 2026-09-23 — v0.75.0 — Model identity and workspace compatibility

- Show the release version beside Settings in the Web sidebar. Reject guest workspace pairing and requests when host and guest releases differ; warn on existing mismatches and check guest version before delegated execution.
- Refresh expiring xAI OAuth credentials before live model listing through the configured proxy. Distinguish live results from registry suggestions, surface listing errors, and include Grok 4.7 as a fallback suggestion.
- Give chat and agent turns the resolved provider and requested model in their ephemeral environment context, including planning; keep client hints from supplying model identity.
- Clean-build all packages, then pass workspace typecheck and 927 tests (one optional bridge test skipped). Confirm all six public package tarballs and the packed CLI report 0.75.0; the refreshed lockfile is unchanged.

## 2026-09-21 — v0.74.3 — Workspace image handoff and UI feedback

- Synchronize all workspace/CLI versions, refresh the lockfile (unchanged), and rebuild clean output. Reuse passing full-suite and subsequent Web validation.

### Download feedback and taller composer

- Animate the file download icon while preparing access, then show a check and “Download started” after handing the download to the browser. Respect reduced motion and preserve error/retry handling.
- Increase the composer minimum to two text lines on desktop and mobile while retaining automatic growth and aligned highlighting.
- Pass workspace typecheck/build and all 255 Web tests.

### Remember acknowledged catch-up notices

- Persist Show/dismiss acknowledgements in bounded browser storage scoped to the server/workspace API URL so page reloads do not restore read notifications. Keep an in-memory fallback when storage is unavailable.
- Pass workspace typecheck/build and all 255 Web tests, including persistence, workspace isolation, and unavailable-storage coverage.

### Sidebar list loading feedback

- Show animated profile/session loading labels while initial lists or session search/archive results are pending. Suppress premature empty states and respect reduced-motion preferences. Clear loading after success or failure.
- Pass workspace typecheck/build, all existing Web tests, and focused controller tests for delayed profile/session success and failure. Rebuilt UI is available on both local services after refresh.

### Transcript thumbnails and preparation timeout

- Fetch host-generated transcript thumbnails capped at 480px / 80,000 bytes; preserve stored image bytes for the viewer. Share the bounded preview encoder with generated artifacts.
- Give all remote executor requests 120 seconds, including attachment preparation previously limited to 10 seconds. Preserve request IDs and retry semantics.
- Pass workspace typecheck/build and all 917 tests (optional Redis test skipped). Restart host 32140 and temporary guest 32141. Verify the failed request's image thumbnail through the real bridge: 15,046 bytes in 0.07s versus 1,029,848 stored bytes. User confirmed the subsequent guest image request works.

### Run log path wrapping

- Wrap long run-log text and error paths within the card, preserving error line breaks instead of expanding the transcript horizontally.
- Pass workspace typecheck/build; verify long-path wrapping in Chromium at 320px and 760px container widths using the built styles.

### Workspace device visibility

- Add extra right-pane padding only while the Workspace panel overflows. Use primary theme text for online devices and keep offline devices muted.
- Pass workspace typecheck/build and five related component tests. Verify dark and light themes and padding with/without overflow in the temporary guest UI.

### Session loading feedback

- Show a spinner and “Loading conversation…” while fetching saved messages, with reduced-motion support and sending disabled until loading finishes. Ignore late session and run responses after navigating elsewhere.
- Pass workspace typecheck/build and all 251 Web tests. Verify the loading state and completed transcript in Chromium against the temporary guest service with a delayed bridge session request. Rebuilt assets are available on port 32141.

### Guest attachment inspection and denied-call retries

- Return inspected guest image bytes to the host model instead of guest-local paths. Bound reads to staged attachments, reject symlinks and changed sizes, and retain URL references without fetching them on the executor.
- Preserve upload authorization for ID-scoped attachment inspection, reads, and searches. Ordinary guest file/shell calls still require nonpersistent approval.
- Clarify discussion-only intent and denial handling in agent guidance. Suppress repeated approval prompts for identical denied calls within the same run.
- Pass workspace typecheck/build, version consistency, and all 911 tests; the optional Redis test remains skipped. Exercise chunked image replies over a local encrypted bridge with a mocked provider, retained image context, and no attachment approval prompts. Host and temporary guest were updated, and the user confirmed successful image recognition through the bridge.

## 2026-09-17 — v0.74.2 — Browser preview caching

- Keep downloaded thumbnail/viewer Blobs in a 16 MiB / 32-entry browser-memory cache per API client. Reuse concurrent requests and repeated viewer opens; isolate connection credentials/workspaces and changed artifact metadata.
- Fetch viewer bytes through the authenticated preview route, preserving the stable decoded-image swap. Each consumer releases its object URL on close; originals continue to use fresh browser download tickets.
- Pass workspace typecheck/build, 245 Web tests and all 10 Chromium checks. Verify repeated viewer opens make only one preview request, with cache isolation, eviction, metadata changes and retry-after-error coverage.
- Synchronize workspace/CLI versions to 0.74.2, refresh the lockfile and rebuild clean output. Verify all six packed versions and packed CLI version; reuse the passing development tests.

## 2026-09-17 — v0.74.1 — Stable image viewer loading

- Fit the thumbnail to the viewer's final frame immediately, preserving its aspect ratio. Decode the larger preview before swapping sources so the image and download button stay in place; enable actual-size zoom after loading.
- Verify workspace typecheck/build, all 240 Web tests and 10 Chromium checks. Delay the viewer response to confirm stable image/button geometry and a single preview download while the thumbnail remains visible.
- Synchronize workspace/CLI versions to 0.74.1. Reuse development tests, rebuild clean output, and verify all six packed versions and the packed CLI version.
- User reports a successful Fedora WebRTC download in approximately one second; broader network/VPN acceptance remains unverified.

## 2026-09-17 — v0.74.0 — Image variants and experimental direct downloads

- Generate and cache source-side WebP variants: 480-pixel / 80 KB transcript thumbnails and a larger viewer capped at 1,000,000 bytes. Display transcript images at half the message-content width with their original aspect ratio; opening/zooming never retrieves originals.
- Keep originals behind Download. Add opt-in service-to-service WebRTC transfer with authenticated bridge signaling, bounded flow control, private temporary staging and SHA-256 verification before HTTP delivery. Failures/older peers retain the existing bridge download path; the experiment defaults off.
- Document Fedora testing, transfer response headers, STUN configuration and immediate opt-out. Cross-network performance remains pending user testing.
- Pass workspace typecheck/build, 902 package tests and all 10 Chromium checks; the optional Redis integration remains skipped. A local 6.28 MB screenshot yields an 18 KB thumbnail (156 ms) and 190 KB viewer (265 ms), with immediate cache reuse. These timings exclude bridge/network transfer.
- Synchronize all workspace manifests and CLI to 0.74.0; refresh the lockfile, rebuild clean output, and verify all six packed packages and packed CLI version. Reuse development validation plus the passing desktop/phone thumbnail check.

## 2026-09-16 — v0.73.1 — CLI package build

- Require clean release builds and packed-version verification in `AGENTS.md`.

- Rebuild the CLI during packing, matching the service packaging hook, so npm releases cannot retain an earlier compiled CLI version string. Confirmed the published 0.73.0 CLI contained a 0.72.0 string despite its correct manifest.
- Audit all six 0.73.0 npm packages against fresh release builds: current runtime functionality matches; only CLI/bridge version metadata differs. Prepare this patch from clean build output to exclude obsolete compiled modules.

## 2026-09-16 — v0.73.0 — Browser deliverables and request environment

### Workspace device list

- Label the workspace device section and pin the host first. Order guests by membership enrollment time (oldest first), then alphabetically for equal or unavailable dates. Guests without dates follow dated guests; older hosts remain compatible. Use the same order in the execution-device selector.
- Verify workspace typecheck/build, two device-list rendering regressions, and three workspace bridge tests including enrollment-time delivery. An unrelated transfer test timed out during concurrent suites and passed on focused rerun.

### Compact request environment

- Add runtime time/offset, timezone, interface, and local/remote request origin as a small instruction block across plain chat, agent loops, and planning. Preserve user messages and saved conversation text unchanged.
- Send interface/timezone hints from Web and both terminal clients. Derive origin from direct connections and authenticated workspace provenance, including the host-local workspace facade. Preserve environment through device delegation.
- Replace browser-only file guidance with interface-specific presentation. Keep device inventories out of ordinary prompts and resolve them with `list_devices`. Keep execution paths in filesystem-tool context, outside the environment block.
- Verify workspace typecheck/build, all package suites (893 tests), and 10 Chromium regressions. Cover offset/DST formatting, plain-chat persistence, planning/tool context, terminal/Web payloads, forged-origin rejection, and delegated runs. Optional Redis integration remains skipped.

### Browser downloads and transcript deliverables

- Move generated files below the final answer and group run commentary into collapsible working details. Restore the answer/file association on reload.
- Position the image download icon outside the preview, centered 32px below it, with an accessible label and space reserved on smaller screens.
- Add lazy source-generated raster thumbnails and a full-resolution image viewer with fit/actual-size controls, keyboard navigation, and browser downloads.
- Exchange authenticated artifact requests for bounded five-minute file URLs on the connected service. Stream local or paired-workspace files with known size into the browser download manager; keep bearer credentials out of file URLs.
- Keep unavailable file cards and expiration/removal notices visible after reload. Offline sources remain retryable. Original files and durable references outlive short-lived access URLs and temporary run diagnostics.
- Allow the client's idempotency header in configured CORS preflights so authenticated file-access requests also work through direct remote servers.
- Validate with workspace typecheck/build, 884 package tests, all 10 Chromium regressions, and focused reruns after the final preview/CORS fixes. Verify paired-workspace and bearer-protected direct-server browser downloads, image dimensions, reload persistence, ticket scope/expiry, and streaming before source completion. Optional Redis integration remains skipped.

## 2026-09-16 — v0.72.0 — Context boundaries and durable workspace downloads

- Send user messages unchanged through agent planning and tool loops; move runtime guidance into instruction context instead of adding `Objective:`.
- Identify workspace hosts, requesting devices, and execution devices explicitly. Guide named-device delegation and delivery of existing files without recapture.
- Preserve artifact records and child provenance beyond live-run expiry and retain generated output while cleaning temporary run state. Restore downloads when reopening sessions, including after host and guest restarts.
- Add session-scoped run retrieval and read-only artifact availability checks. Keep missing files visible with disabled controls and an expiration/removal notice; leave offline devices retryable. Delay browser blob cleanup safely.
- Reuse passing workspace typecheck/build, package suites, focused recovery and service regressions, and Chromium download/reload checks. Corrected an older browser-test selector for the renamed Web search setting. Optional Redis was skipped. Native browser downloads and transcript image/file cards come next.
- Synchronize workspace manifests and the CLI to 0.72.0.

## 2026-09-13 — v0.71.1 — Search recovery and source citations

- Clarify the fallback research loop: search for missing current/external facts, inspect original sources, refine for evidence gaps, and use the latest request's subject and date. Continue once on short English/Chinese search promises with no tool call; repeated matching promises fail visibly within existing budgets.
- Inspect available search sources before handling an empty model response. Preserve approval, cancellation, read-attempt, and iteration boundaries.
- Render source citations as compact domain tags after sentence punctuation, with title/URL previews on hover or keyboard focus and Escape dismissal. Support legacy citations; preserve ordinary links and artifact downloads. No third-party metadata requests are made for previews.
- Mark final links matching successful search/page-read URLs before emitting and saving agent answers, including redirected sources. Models no longer need to reproduce the citation marker for those URLs; old saved answers are retained.
- Add regressions and a custom-objective local-model harness. Reused the passing full workspace gate (864 tests, optional Redis skipped), followed by passing typecheck/build and all 231 Web tests after punctuation changes. The first full run hit a transient TUI resume assertion; its rerun passed unchanged.
- Live local Gemma completed search/read/analysis in about 93 seconds, using a secondary source. User testing with Gemma 31B showed current-year search and clearer cited answers. Source selection, corroboration, and model reasoning remain experimental limitations; these observations do not verify rankings.
- Synchronize all workspace manifests and the CLI to 0.71.1.

## 2026-09-13 — v0.71.0 — Experimental built-in web research

- Enable native-first search by default with keyless DuckDuckGo HTML / Brave HTML fallback. Retain explicit legacy provider choices; global off disables both native and fallback search. Expose the experimental option in Web/CLI settings and use existing host proxy configuration.
- Add bounded public-page reading with date metadata, redirect validation, direct DNS pinning, cancellation, per-run budgets, and duplicate suppression. When an agent stops after finding sources without reading one, inspect the top source once through normal approval and tool execution before continuing.
- Guide source/date verification and natural answers in the user's language, with short parenthetical source links. Preserve complete short-page evidence even when focus keywords are supplied. Retry an empty model completion once; repeated emptiness fails visibly instead of showing a successful empty answer.
- Add parser, routing, config, network, extraction, budget, and agent regressions; include a 30-query benchmark and disposable local-model research harness. Document engine feasibility, evaluation results, proxy behavior, and limits in `docs/web-search.md`.
- Experimental limits: engine blocking/rate limits remain common. User testing confirmed useful natural answers but also a Xi’an request answered as Shanghai and weak relative-date verification. The cause of the city mismatch is not yet established; successful retrieval does not guarantee factual relevance.
- Validation: reused the passing full workspace gate (836 tests; optional Redis skipped) and subsequent citation-guidance typecheck/build. Live local Gemma runs demonstrated search, page reading, and cited answers; current-fact accuracy remains inconsistent. All workspace manifests and the CLI synchronize to 0.71.0.

## 2026-09-13 — v0.70.8 — Stable open conversations

- Stop workspace notifications from reloading the active transcript and remove polling for newly started remote runs. Responses started in the current view stream normally; reload or reopen the session to see another device's changes.
- Document manual transcript refresh and cover host/guest views with regressions for repeated notifications, absence of run polling, and reopening updated history.
- Validation: reused passing workspace typecheck/build and all 220 Web tests; synchronized version check passed. User confirmed the behavior works.

## 2026-09-12 — v0.70.7 — Workspace select arrow styling

- Preserve the shared select arrow's size, position, and no-repeat settings by using background-color in workspace fields; reserve right padding for the arrow.
- Validation: reused passing workspace typecheck/build and isolated Chromium rendering checks in light, dark, and automatic themes. Version check passed with every workspace package and the CLI synchronized to 0.70.7.

## 2026-09-12 — v0.70.6 — Workspace version synchronization

- Synchronize every workspace package and the CLI with the root release version, including the previously omitted client, workspace protocol, and private bridge.
- Update the version policy and release guidance; add `pnpm check:versions` to root typecheck and regressions for new packages, private apps, and CLI drift.
- Validation: reused passing workspace typecheck/build and all 33 CLI tests; checked synchronized 0.70.6 versions and refreshed the lockfile with pnpm.
- npm publishing deferred until the next publication.

## 2026-09-12 — v0.70.5 — SkillApp clipboard fallback

- Reuse the shared copy component for SkillApp textarea and Markdown outputs, with a fallback when the Clipboard API is unavailable and visible copied/failed feedback. Preserve text buttons, disabled behavior, and existing pointer styling.
- Add regressions for both output types covering Unicode/multiline selection, fallback failure feedback, and temporary textarea cleanup.
- Validation: workspace typecheck/build and all 800 tests passed (optional real Redis test skipped). Native Fedora browser behavior remains unverified.

## 2026-09-11 — v0.70.4 — SkillApp background refresh fix

- Keep the active SkillApp form mounted while workspace notifications refresh the catalog. Reuse unchanged definitions so unrelated activity does not reopen the instance, reset Activity, or interrupt input focus.
- Regression coverage repeats background refreshes, checks preserved input/focus and a single instance open, and confirms changed definitions still reach the UI.
- Future work: simplify bridge setup and reduce manual installation/configuration steps.
- Validation: workspace typecheck/build passed; all 798 tests passed on retry (optional real Redis test skipped). The first run hit a five-second timeout in the existing artifact-transfer test; no code changes were needed for the retry.

## 2026-09-11 — v0.70.3 — Relay delivery amplification and safe updates (in testing)

- Live v0.70.2 testing exposed repeated Redis inbox delivery under concurrent chunks: original-avatar downloads regressed and a seven-file burst overloaded the old relay. Keep sequential transfers until the relay advertises fixed delivery.
- Track a delivery cursor per Redis subscription; retain unacknowledged entries for reconnect replay without resending them on every publish.
- Add `workspace bridge update` for installer-managed Linux deployments. Stage and build a release, preserve local Dockerfile/mirror settings and all runtime configuration, replace only the bridge, and restore the prior image on failure. No Redis/Caddy container replacement or data/config regeneration.
- Relay cursor, legacy relay fallback and installer preservation/rollback tests added. Full typecheck/build/test passed (797 tests; optional real Redis skipped), plus 8 installer fixtures. An 8 MiB encrypted local transfer preserved every byte.
- User deployed the updater on ECS; public health advertises the new relay mode. All 24 live guest requests passed, including seven concurrent original avatars (3,063,975 bytes total), with all seven hashes matching the host and Home staying online. Session/change reads completed in 0.6 seconds at burst start; additional reads during the burst completed in 0.07–1.27 seconds. Bulk throughput remains limited: the full seven-file burst took 54.2 seconds. Live reboot/rollback and broader workspace acceptance remain pending.

## 2026-09-11 — v0.70.2 — Bounded concurrent workspace transfers (in testing)

- Pipeline authenticated bulk chunks with a negotiated four-chunk window and an eight-chunk connection budget. Preserve sequential delivery for older peers, bounded assembly, sender-bound acknowledgments and disconnect cleanup.
- Stream artifacts with four reads ahead and up to 128 KiB per read, retaining older 32 KiB readers and verifying lengths without changing file contents.
- Save new Web avatars as 512px WebP (PNG fallback); keep existing avatars intact. Live testing later exposed a relay bottleneck; see the v0.70.3 follow-up above.
- Added multi-megabyte byte-integrity, mixed-traffic, ordering, compatibility, read-ahead, disconnect and full artifact-route regressions. Full typecheck/build/test passed (795 tests; optional real Redis skipped). Chromium avatar saving produced a valid 512px WebP from a synthetic PNG. Live throughput acceptance failed on the older ECS relay despite passing local tests; see v0.70.3.

## 2026-09-11 — v0.70.1 — Workspace avatar traffic and recovery (in testing)

- Reproduced concurrent avatar downloads on the paired MacBook causing profile, session and change requests to hit the 10-second read deadline while Home was online.
- Web avatars now request bounded 256px WebP thumbnails; stored originals remain available. Allow 60 seconds for bridge reads and distinguish connected-host timeouts (504) from offline hosts (503). Refresh views after a connection recovers, even when the host revision has not changed.
- Added thumbnail, response/ETag, timeout-classification and recovery regressions. Full typecheck/build/test passed (784 tests; optional real Redis test skipped).
- Deployed to both Macs. Three live concurrent request rounds passed (30/30 HTTP 200, all under four seconds); Home stayed online. Guest Web UI navigation and refresh loaded the avatar and all 13 sessions without an offline warning. Broader workspace acceptance remains in testing.

## 2026-09-11 — v0.70.0 — Device-hosted personal workspaces (in testing)

- Added `workspace bridge install` and a portable Linux setup wizard for Docker Compose: optional dedicated persistent Redis, existing Redis URLs, Caddy or existing HTTPS ingress, private generated tokens, startup health checks and reboot recovery. Existing installations/data are never overwritten. Linux Docker execution and public HTTPS remain pending live validation.
- Documented Vercel project configuration, Cloudflare Tunnel, AWS EC2 and Aliyun ECS setup, plus planned per-device bridge proxies. Include the hosting guide in prepared packages. Verified packaging tests and standalone pnpm 11.17.0 installs/runtime import; live cloud deployments remain unverified.
- Fixed bridge package preparation for nested destinations with missing parent directories, retaining refusal to overwrite an existing destination.
- Added encrypted outbound workspace bridges, host-pinned single-use pairing, independent device credentials, revocation, protected state and durable request deduplication. The host shares its existing local data; Local is the startup fallback.
- Added host-owned model runs with approved guest tools, device context, one-level device delegation, child interaction/artifact forwarding, lease cancellation and restart recovery. Skills/Apps/schedules remain host execution paths.
- Added workspace CLI/TUI/Web selection, shared views and change notifications, isolated drafts, executor opt-out, schedule management and retained direct servers.
- Added a standalone Vercel package generator, Redis relay and deployment guide. Live cloud deployment and host–MacBook acceptance remain pending. Native iOS and privileged maintenance helpers are deferred.
- Verified typecheck/build and 781 tests, including disposable real Redis, two relay instances with reconnect, and macOS sandbox isolation; 9 Chromium tests passed. The standalone bridge package installs and serves health successfully. Latest full gate passed 781 tests with the optional Redis integration skipped; earlier real Redis and Chromium results are retained. Six installer fixture tests passed. This is a testing checkpoint, not production acceptance.

## 2026-09-11 — v0.69.2 — GPT-6 catalog discovery and reasoning defaults

- Fixed ChatGPT catalog version gating that omitted GPT-6 Astra despite account access. Use newer local Codex catalog version metadata when available, a verified `0.154.0` fallback, and an optional environment override. Models continue to come from the authenticated provider API.
- Set GPT-6 Astra reasoning to `low` normally and `medium` with thinking enabled, retaining thinking summaries and other models' existing defaults.
- Confirmed the live catalog includes Astra with `0.154.0` and omits it with `0.149.0`; user confirmed Astra appears in Marifold after the fix.
- Verified workspace typecheck/build/test (760 tests: core 393, service 62, TUI 63, CLI 29, Web 213). Reused these passing checks for the checkpoint; subsequent changes only synchronize release versions and documentation.

## 2026-09-03 — v0.69.1 — Clear explicit SkillApp results while running

- Cleared only the bound output when a button-triggered SkillApp operation starts, preventing a previous result from appearing to be newly generated.
- Mirrored the service-owned behavior optimistically in Web output components, with a `Generating…` state and empty output after failure or cancellation; automatic triggers continue to retain and label stale results.
- Fixed the shared select-arrow styling interaction that tiled oversized arrows across SkillApp selects after the profile-settings select update.
- Added core and Web regressions. Verified the full workspace typecheck/build/test gate (749 tests: core 382, service 62, TUI 63, CLI 29, Web 213).

## 2026-09-03 — v0.69.0 — Agent-first simplification

- Removed Chat/Agent selectors and mode-switch commands from profile creation, profile settings, Web, TUI, Telegram, and the top-level CLI surface.
- Routed ordinary Web, TUI, Telegram, and profile-backed App messages through Agent execution while retaining the chat engine, service transport, legacy config parsing, and explicit chat-mode Skill compatibility internally.
- Made user-managed Skills global by default across direct TUI installation, the protected installer/creator, and lazy agent guidance. Added explicit `--profile <name>` targeting while retaining `--global`/`-g` as compatibility aliases.
- Grouped Web profile Memory and Agent permissions under one Advanced settings control. It stays collapsed by default and can be expanded manually.
- Verified the full workspace typecheck/build/test gate (748 tests: core 381, service 62, TUI 63, CLI 29, Web 213) and all 120 non-provider command checks.

## 2026-09-03 — v0.68.0 — Unified profile instructions

- Replaced the three-document profile scaffold with one free-form `INSTRUCTIONS.md`, shared by new workspace and profile initialization.
- Kept old profiles behavior-compatible through a read-only `RULES.md` → `PROFILE.md` → `CUSTOM.md` fallback; an existing canonical file wins even when empty, and forced workspace initialization never shadows legacy instructions.
- Added backed-up, idempotent migration and cleanup through explicit `marifold doctor --fix`, plus active-profile `/doctor [--fix]` status and migration in the TUI.
- Replaced the Web Config split editors with one always-visible Instructions editor above Model while retaining deprecated service response fields and write aliases for older clients during migration.
- Updated examples, eval fixtures, architecture/API/TUI documentation, and focused regressions. Verified the full workspace typecheck/build/test gate (744 tests: core 380, service 62, TUI 61, CLI 29, Web 212) and all 129 non-provider command checks.

## 2026-09-02 — v0.67.0 — Interactive SkillApp builder

- Added the protected built-in `skillapp-builder`, with version-matched inspection of the active App directory, existing Apps, profiles, effective Skills, components, and static template rules.
- Clarified the `$skill-creator` boundary without keyword-based runtime rejection: it distinguishes the requested deliverable, so ordinary Skills may validly explain, support, or be invoked by SkillApps while actual App creation is directed to `$skillapp-builder`.
- Added one approve-once `manage_skill_app` boundary that confines generated text paths, validates a complete staged bundle through the static compiler, refuses implicit collision updates, and installs create/update results atomically without a service restart. A committed installation remains the authoritative success if the Agent is cancelled or fails afterward.
- Added exclusive service-owned interactive App executions with Agent questions, approval, cancellation, terminal results, and typed `app_installed` effects. `skillapp.ts` remains declarative and contains no executable async functions.
- Added Web global operation locking, inline single/multiple-question and approval sheets, polling and browser-session reconnection, Activity results, plus automatic catalog refresh after a successful installation. The builder remains open so its final response is visible instead of jumping to the new App.
- Kept the selected App renderer mounted while viewing Agent, remembered the last App route per server, and retained inactive as well as running instance IDs for browser-session restoration. The hidden renderer keeps receiving that selected App even in a multi-App catalog, so Agent/App switching preserves form content and running Activity without a warning.
- Kept text and select controls focused during ordinary asynchronous state persistence while retaining the global lock for interactive Agent execution.
- Added a footer Reset action immediately before Activity. It creates the fresh instance before retiring the old one, clears form/output/attachment/Activity state, and stays disabled while any update or operation is active.
- Added explicit `Markdown` preview/source and renderer-owned `Download` components. Both can bind one text output state, and the download uses a validated static filename and media type without filesystem access. Empty download states no longer present that filename as an existing file, and the builder now states the text-only, static-name, one-file-per-component limit.
- Taught `skillapp-builder` when and how to pair those output components and to keep file creation out of the model Skill response.
- Fixed a real builder run that exhausted 20 iterations after probing denied App paths and submitting 11 invalid bundles: inspection now supplies complete canonical v1/v2 skeletons and bundle rules, unused generic readers are not advertised, builder runs are bounded to eight iterations and three failed installations, and terminal errors retain the cap plus last validation cause.
- Added compiler, runtime, tool, service, and Web regressions. Verified the full workspace typecheck/build/test gate (738 tests: core 376, service 62, TUI 60, CLI 28, Web 212), plus a real multi-App Chromium Agent → Apps round trip preserving the selected route, App input, and attached Activity state.

## 2026-09-01 — v0.66.0 — Profile-backed SkillApps

- Added the additive `marifold.skillapp.v2` contract with statically compiled `registerProfile()` and `useProfileSkill()` builders while preserving v1.
- Profile operations inherit or locally override the profile model, always load PROFILE/RULES/CUSTOM, resolve live profile-over-global Skills, and expose the selected Skill bundles through narrow read-only run capabilities.
- Added optional read-only profile memory and ephemeral per-App/profile history; effectful tools, profile approvals, trusted folders, and normal conversation history remain isolated from Apps.
- Added the `Painer's Room` example and installed a live local copy backed by the existing `painter` profile's seven `make-*-prompt` Skills.
- Refined the example into a single-column prompt-maker form with a friendly label/value selector, one statically allowlisted dynamic Skill operation, a four-row Idea field with a field-aligned Make action, and a ten-row auto-growing Prompt result. Pasted leading Skill names are stripped without treating arbitrary Idea text as a Skill selection.
- Added static read-only `FileAccess`/`FolderAccess` declarations with exact-file enforcement and server-only host paths. The live Painer App now grants its shared variable TOML explicitly without inheriting Painter permissions.
- Added renderer-neutral attachment state plus a rounded Web picker/drop zone with image thumbnails, ellipsized filenames, removal, shared preprocessing, metadata-only snapshots, and lazy Agent attachment inspection.
- Added bookmarkable `/apps/<app-name>` routes whose selection follows browser Back/Forward navigation.
- Made the App footer's running hint pulse gently while an operation is active, with a static reduced-motion fallback.
- Preserved completed App output when its inputs or attachments change and added a renderer-neutral stale-output marker shown as “Based on previous inputs” until the next successful run.
- Added compiler, resolver, history-isolation, and service/runtime regressions.
- Verified the full workspace typecheck/build/test gate (713 tests: core 357, service 62, TUI 60, CLI 28, Web 206) and resolved the live App against all seven installed `painter` Skills without making a provider call. A headed Chromium pass verified the refined desktop and 390 px mobile layouts, Skill selection, textarea sizing, and responsive Make action without submitting it.

## 2026-09-01 — v0.65.1 — Mobile composer line breaks

- Made Enter insert a line break in the mobile Web composer and reserved submission for the Send button, including while autocomplete is open.
- Preserved desktop Enter-to-send and Shift+Enter line-break behavior.
- Added focused composer regression coverage and verified all 205 Web tests, the workspace typecheck/build gate, the flow in Chromium at 390×844, and the corrected interaction in an iPhone browser.
- Version 0.65.0 → 0.65.1 across all packages + CLI `.version`.

## 2026-08-31 — v0.65.0 — Mobile Web workspace and expanded search

- Replaced the below-900-px desktop-width notice with a dedicated mobile Web shell: Profiles → Sessions → Conversation, Apps → App detail, and Settings → Section → Item/Detail drill-down navigation.
- Added compact iOS-style navigation bars, touch-sized list/actions and forms, responsive App layouts, mobile bottom sheets, safe-area padding, and dynamic visual-viewport correction so the composer follows the iPhone keyboard.
- Consolidated root mobile navigation into an icon-based Agent / Apps / Config tab bar, with Config opening an anchored Connection / Appearance / Settings sheet. Preserved the resizable desktop workspace and widened the Add Model provider selector without changing other form controls.
- Extended native-first hosted web search from ChatGPT subscription models to the verified OpenAI API and xAI/Grok Responses routes plus model-aware Bailian/Alibaba Cloud search. Documented newer Qwen/DeepSeek/GLM families use Responses tools, documented Qwen chat families use `enable_search`, and unknown model ids retain fallback search.
- Added `[providers.<name>].native_web_search = "auto" | "responses" | "chat" | "off"` parsing, persistence, sanitized service exposure, and Bailian Web Config controls for newly released or exceptional models.
- Added one guarded fallback transition for chat and agent runs: when the provider rejects hosted search before emitting output, the same turn retries through the configured Marifold search tool. Partial provider output is never replayed or duplicated.
- Added `ollama` as an opt-in fallback backend backed by `https://ollama.com/api/web_search`, with `OLLAMA_API_KEY`, proxy support, a ten-result bound, CLI/Web configuration, and an explicit warning that local Ollama inference remains local while search queries use Ollama Cloud.
- Kept search requests natural-language and model-initiated; removed stale documentation that claimed the intentionally retired `/search` command was still available.
- Kept unsupported provider families on the existing Marifold fallback path; Anthropic and Gemini native search remain adapter-specific future work.
- Added focused capability-matrix, adapter wire, search-backend, configuration, CLI, service, Web, streaming, non-streaming, and agent-loop regression coverage. Verified the full workspace typecheck/build/test gate (705 tests: core 352, service 61, TUI 60, CLI 28, Web 204).
- Version 0.64.2 → 0.65.0 across all packages + CLI `.version`.

## 2026-08-30 — v0.64.2 — LAN Web session creation

- Fixed new-session creation in Web clients opened over plain HTTP private-LAN addresses, where browsers do not expose secure-context-only `randomUUID()`.
- Centralized browser-owned UUID generation with Web Crypto and non-secret fallbacks, covering both the Sessions `+` action and first-message bootstrap.
- Added focused insecure-origin regression coverage and verified all 197 Web tests, workspace typecheck/build, and the corrected flow in real Chromium on a non-loopback HTTP address.

## 2026-08-27 — Deferred Topics and Teams design

- Captured Topics as global shared places for instructions, managed resources, invited Profiles and Teams, and multiple conversations or work runs.
- Captured Teams as reusable Profile rosters with collaboration policy while preserving private per-Profile memory and existing direct conversations.
- Defined group chat as a future authored multi-party contract with selective floor routing, first-class silence, per-Profile transcript projection, and bounded Profile-to-Profile turns; implementation remains unscheduled.
- Verified the documentation diff with `git diff --check`; version unchanged at the user's request.

## 2026-08-27 — v0.64.1 — Priest web search and session creation

- Updated `@priest-ai/core` from 3.0.1 to the published 3.1.0 release, which supplies the provider-executed web-search request contract used by Marifold.
- Fixed the Sessions `+` button on profile routes without a selected session; it now creates the first draft while still protecting an existing unsaved draft from accidental replacement.
- Added focused controller coverage and verified the corrected empty-session interaction against the running Web UI in Chromium.
- Verified the full workspace typecheck/build/test gate (676 tests: core 333, service 61, TUI 60, CLI 26, Web 196).
- Version 0.64.0 → 0.64.1 across all packages + CLI `.version`.

## 2026-08-27 — v0.64.0 — Protected skill management

- Added compiled, undeletable `$skill-installer` and `$skill-creator` skills to core listing and direct invocation, while keeping mutable profile/global management views limited to user-owned skills.
- Added an approval-aware `manage_skill` tool for validated local install, exact-name update, exact-scope removal, and collaborative creation with safe bundled text files. Profile scope is the default user-facing behavior; `--global`/`-g` is explicit, and removals report shadow fallbacks.
- Reserved both built-in names so user files cannot shadow, update, or remove them. Direct filesystem management remains supported for ordinary skills.
- Made `$skill-creator` author skill metadata, instructions, examples, and model-written bundled documentation in English by default. The request language no longer implies the documentation language; only an explicit authoring-language request overrides it.
- Reconciled retained Web run records with durable assistant response metrics: already-rendered completions no longer reappear in the away banner, and restored artifact cards return beside the exchange that produced them.
- Added focused core regressions for built-in resolution, name protection, creation, scope isolation, updates, removals, local-only sources, and write escalation, plus Web regressions for run-history reconciliation and dismissal.
- Verified the full workspace typecheck/build/test gate (675 tests: core 333, service 61, TUI 60, CLI 26, Web 195), and reproduced the corrected ordering and post-poll banner state in the reported live conversation.
- Version 0.63.0 → 0.64.0 across all packages + CLI `.version`.

## 2026-08-26 — v0.63.0 — Local document workspace and generated artifacts

- Replaced eager Agent document injection with immutable staged resources: compact inspection, bounded range reads, local search, and authoritative read-only paths for complete-file processing across document formats.
- Capped individual/accumulated model-visible tool results so several successful attachment operations cannot overflow the next provider request.
- Exposed regular run outputs as renderer-neutral artifacts with containment, symlink, count, and size checks plus authenticated Web downloads.
- Resolved model-authored `sandbox:` Markdown links only through same-run artifact IDs, keeping host paths inert while preserving inline downloads.
- Kept generated-file download buttons visible when completed run activity is collapsed, so deliverables never hide behind the `Show` diagnostics toggle.
- Rehydrated recent artifact-bearing runs directly into their session after a page reload instead of requiring the catch-up banner's `Show` action.
- Kept Chat-mode text inlining and durable Web attachment edit/resend markers while removing their duplicate copy from the current Agent objective.
- Verified the full workspace typecheck/build gate, all 661 tests, 129 CLI command checks, and the authenticated download flow in a real browser.
- Version 0.62.0 → 0.63.0 across all packages + CLI `.version`.

## 2026-08-26 — v0.62.0 — npm self-update and ChatGPT output compatibility

- Added `marifold update` as a direct, cross-platform wrapper around `npm install --global marifold@latest`, with normal CLI error handling and a service-restart reminder.
- Omitted `max_output_tokens` only for the ChatGPT subscription Codex backend, which rejects the public Responses field, while preserving the configured limit for standard Responses and GitHub Copilot routes.
- Verified core/CLI typecheck + build, all 316 core tests, all 26 CLI tests, and 129 command checks; documented both behaviors.
- Version 0.61.0 → 0.62.0 across all packages + CLI `.version`.

## 2026-08-26 — v0.61.0 — Service access, provider onboarding, and native search

- Made foreground, daemon, and status output show usable loopback/private entry URLs, including concrete LAN and Tailscale addresses for wildcard binds.
- Hid Web UI directory, CORS, raw bind, config, and request-logging details by default, with `--verbose` restoring the technical startup diagnostics.
- Added a Providers-column `+` action in Web Config using the same ordered registry and safe defaults as `marifold provider add`, without accepting raw API keys in the browser.
- Made provider-hosted web search native-first for ChatGPT Responses models, independent of Marifold's fallback toggle; other models use the configured DuckDuckGo/Firecrawl fallback or receive an explicit unavailable instruction.
- Added fallback parity to non-streaming CLI/service requests, preserved unrelated caller tools, and kept unattended hosted search behind explicit network `allow`.
- Verified 128 CLI command checks, all 8 Chromium workspace tests, and the full workspace typecheck/build/test gate (646 tests: core 316, service 60, TUI 60, CLI 23, Web 187). The upstream Priest TypeScript suite passed all 136 tests plus build, typecheck, and package dry-run validation.
- Version 0.60.1 → 0.61.0 across all packages + CLI `.version`.

## 2026-08-25 — v0.60.1 — Lowercase marifold branding

- Standardized the human-facing `marifold` brand in lowercase across the main README, project guidance, development notes, product documentation, example profile, and Web concept document.
- Preserved case-sensitive code identifiers and the exact historical CLI output quoted in this log.
- Verified the documentation casing inventory, `git diff --check`, workspace typecheck, and build.
- Version 0.60.0 → 0.60.1 across all packages + CLI `.version`.

## 2026-08-25 — v0.60.0 — Profile display names and npm packaging

- Added optional per-profile display names in `profile.toml`, with the stable profile name as the default for existing and newly created profiles.
- Showed display names throughout the Web profile and session surfaces, with an editable display-name field above model settings and explicit profile-name rules in Web creation/settings, CLI help, and API documentation.
- Showed `Display Name (profile_name)` in the TUI header and fixed profile switching so `$skill` completion immediately reloads the selected profile's skill catalog.
- Bundled the production Web UI into `@marifold/service`, so one `npm install -g marifold` includes the CLI, TUI, service, and Web UI and the service hosts the Web UI without a manual `web_dir`.
- Added core, service, Web, and TUI regressions for persistence, fallback, editing, rendering, naming guidance, and switched-profile skill completion.
- Verified 128 CLI command checks and the full workspace typecheck/build/test gate (632 tests: core 310, service 59, TUI 60, CLI 19, Web 184), plus the npm tarball contents and recursive publication dry run.
- Version 0.59.0 → 0.60.0 across all packages + CLI `.version`.
- Prepared v0.60.0 for npm publication.

## 2026-08-23 — v0.59.0 — Model-driven SkillApps

- Added restricted, statically compiled `skillapp.ts` templates with explicit models, app-local Skills, string state bindings, semantic form components, direct button operations, and debounced latest-wins state triggers.
- Added profile-free SkillApp execution and a structured text result contract; runs load no profile, memory, history, Agent transcript, or tools.
- Added ephemeral service-owned App instances and Web rendering for the same normalized contract a future SwiftUI client can consume.
- Treats empty required Skill inputs as an idle form state: pending work is cancelled, stale output is cleared, and operation buttons are disabled.
- Added a fixed App footer with version and an Activity drawer for runs, real warnings/errors, response time, and token usage.
- Removed the unreleased `marifold.app.v0` TOML runtime, action endpoint, renderer, schema, examples, and tests; `skillapp.ts` is the only App format.
- Verified the full workspace typecheck/build/test gate (626 tests: core 308, service 58, TUI 59, CLI 19, Web 182).
- Version 0.58.1 → 0.59.0 across all packages + CLI `.version`.
- Released as v0.59.0.

## 2026-08-22 — v0.58.1 — Optional-token private service access

- Kept bearer authentication optional for `--host 0.0.0.0` and removed `--public`; every non-loopback bind permanently rejects public source addresses, even when bearer authentication is configured.
- Kept LAN, link-local, Tailscale/CGNAT, IPv6 ULA, and IPv6 link-local access for the owner's other devices and a future native iOS client.
- Made legacy public launch state visible as a warning and fail closed on the next restart, which drops the obsolete mode instead of preserving it.
- Corrected the CLI version banner and documented every authoritative version site.
- Verified 128 CLI command checks and the full workspace typecheck/build/test gate (633 tests: core 315, service 58, TUI 59, CLI 19, Web 182).
- Version 0.58.0 → 0.58.1 across all packages + CLI `.version`.
- Released as v0.58.1.

## 2026-08-22 — v0.58.0 — Lazy run attachment inspection

- Staged every agent-run upload behind an opaque, read-only attachment manifest and added `inspect_attachment` as the single model-facing inspection tool.
- Made image inspection lazy and run-scoped after selection, fixing direct Skills that resolve another bundled input after opening an image without adding image tokens before the attachment is actually requested.
- Added bounded extracted-text previews for browser-read Office files and turn-local Web upload support for generic binaries such as audio and archives.

## 2026-08-22 — v0.57.0 — Live ChatGPT models and managed service access

- Made interactive `marifold model add chatgpt` query the authenticated Codex model catalog and offer its current list-visible, API-supported models.
- Kept the curated ChatGPT model list as an offline/auth-failure fallback and preserved custom model entry.
- Corrected Responses conversation replay so saved assistant turns use `output_text` instead of the input-only `input_text`; adopted the published `@priest-ai/core` 3.0.1 fix and removed the temporary pnpm patch.
- Stopped swallowing provider failures and empty completions in chat streams: the Web UI now receives the real error, and failed brand-new sessions do not leave empty database rows.
- Added `marifold service restart`, preserving the running service's foreground or daemon mode and its safe launch options.
- Kept raw bearer tokens out of restart state and require `--token` again when the original service used a raw token; added spawned lifecycle regressions for option reuse and safe refusal before stopping.
- Made non-loopback binds private-network-only by default, allowing tokenless LAN, link-local, IPv6 ULA, and Tailscale peers while rejecting public source addresses and DNS-rebinding hosts. Added token-required `--public` access and persisted that mode across service restarts.
- Verified the live signed-in catalog returned six selectable models, a real ChatGPT assistant-history replay returned `HISTORY_OK`, and the full workspace typecheck/build/test gate passed (630 tests). The upstream Priest suite passed 134 tests.
- Version 0.56.1 → 0.57.0 across all packages + CLI `.version`.
- Released as v0.57.0.

## 2026-08-21 — v0.56.1 — Idempotent empty-session creation

- Made Web `New session` idempotent while the active GUID has no corresponding database session. Optimistic `Saving…` rows and filtered sidebar results do not count as persistence; successful session detail/list responses do.
- Preserved normal new-session creation once the active session is confirmed durable, with a controller regression covering both sides of the boundary.
- Verified 127 CLI command checks and the full workspace typecheck/build/test gate (618 tests: core 306, service 55, TUI 59, CLI 18, Web 180).
- Version 0.56.0 → 0.56.1 across all packages + CLI `.version`.
- Released as v0.56.1.

## 2026-08-21 — v0.56.0 — Managed service daemon lifecycle

- Added equivalent foreground `marifold service` / `marifold service start` entry points plus detached `marifold service start --daemon` execution.
- Added single-instance state, stale-state recovery, graceful `marifold service stop`, `marifold status`, and a bounded `marifold status --logs` daemon tail.
- Kept `--log` as Fastify request logging in both modes; daemon stdout/stderr is stored under `~/.marifold/service/service.log`.
- Added spawned-process regressions for foreground deduplication/status and the complete daemon start/status/log/deduplicate/stop lifecycle.
- Verified 127 CLI command checks and the full workspace typecheck/build/test gate (618 tests: core 306, service 55, TUI 59, CLI 18, Web 180).
- Version 0.55.0 → 0.56.0 across all packages + CLI `.version`.
- Released as v0.56.0.

## 2026-08-20 — v0.55.0 — Web response control and multi-select questions

- Added a ChatGPT-style Stop control to the Web composer while either a plain chat stream or agent run is responding. Agent mode uses the existing run cancellation route; chat mode aborts the SSE request and keeps received partial text without misclassifying the cancelled exchange as durable.
- Added Web component, reducer, and controller regressions for both cancellation paths.
- Extended `ask_user` with opt-in `multiple: true` questions. The core validates and normalizes several selected option ids plus optional custom text, while preserving single-select defaults and accepting a legacy single `optionId` for a multi-select question.
- Added checkbox interaction to the Web question sheet and keyboard toggle interaction to the TUI modal, with core, service, Web, and TUI regressions and updated API/client documentation.
- Verified the full workspace typecheck/build/test gate (614 tests: core 306, service 55, TUI 59, CLI 14, Web 180).
- Version 0.54.0 → 0.55.0 across all packages + CLI `.version`.
- Aligned the live agent contract, README, architecture/service documentation, TODOs, and `.projnavi` notes with the post-v0.24.2 runtime: observable checks run through ordinary tools inside the loop, with no separate model self-grading call. The legacy `AgentEvent.verification` variant remains deprecated compatibility surface, while the generic TaskStore event name is reserved for explicit evidence from future producers.
- Added focused-check guidance to ordinary agent context and standardized every built-in tool description on explicit “When to use” / “When NOT to use” affordances without changing permission or execution policy.
- Removed stale scripted verification responses, added a regression covering all seven built-in tool descriptions, and tightened the optional provider-backed agent eval around direct-answer and dedicated file-tool selection.
- Recorded the deferred context, Workflow, external-agent/ACP, MCP, checkpoint, and durable-process work in `TODO.md` with product triggers, ownership boundaries, and explicit non-goals. marifold remains a lightweight local-first personal AI workspace, not a heavyweight coding agent or general agent SDK.
- Verified `scripts/agent-eval.mjs` syntax plus the full workspace typecheck/build/test gate (607 tests: core 305, service 55, TUI 58, CLI 14, Web 175). The optional live-provider agent eval was not run because it requires a configured model.
- Released as v0.55.0.

## 2026-08-10 — v0.54.0 — Optional agent clarification questions

- Added the interaction-only `ask_user` agent tool. Models are instructed to use it only when essential information is missing; ordinary work proceeds without a question checkpoint. Requests are bounded to one–three questions with validated suggested options and one complete submission.
- Added renderer-neutral `user_input_request` / `user_input_response` events, live-run pending state, and `POST /v1/runs/:id/inputs/:requestId`. Clarifications remain separate from permissions, resume the same run, time out safely, and fail immediately in unattended contexts.
- Added a standalone inline Web question sheet (suggested choices, “Something else,” one final Submit) and a keyboard TUI modal, with core/service/reducer/component/end-to-end coverage.
- Fixed the TUI custom-answer cursor leaking into other questions. Clarified the shell contract so models use `write_file` for explicit destinations outside the shell sandbox instead of attempting redirection that approval cannot make writable.
- Kept ordinary failed/cancelled agent prompts durable as clean session pairs with an explicit terminal outcome, while failed historical regenerations preserve the existing successful exchange.
- Restored normal `~` and `$HOME` handling for agent file tools, shell commands, and model context. The disposable per-run home remains internal runtime state, while writes outside the working/trusted folders continue through the existing approval and sandbox boundaries.
- Added focused regressions for path resolution, approval targeting, file placement, shell environment expansion, and agent instructions.
- Verified by the user in both TUI and Web UI, plus the full workspace typecheck, production build, and test gate (606 tests: core 304, service 55, TUI 58, CLI 14, Web 175), including the macOS Seatbelt integration checks.
- Released as v0.54.0.

## 2026-08-03 — v0.53.1 — xAI OAuth proxy resilience

- Routed xAI browser token exchange through the saved per-provider proxy, with the existing HTTP(S)_PROXY fallback.
- Added bounded retries for transient xAI token exchange and refresh transport failures such as `ECONNRESET`; HTTP responses remain single-attempt so rejected or consumed authorization codes are not replayed.
- Added focused retry and proxy-forwarding regressions and verified live reachability of `auth.x.ai` through the configured proxy without sending credentials.
- Standardized Web reauthentication copy and product documentation on installed commands such as `marifold provider reauth xai`; `pnpm` remains limited to source-workspace build and test workflows.
- Verified the full workspace typecheck/build/test gate (587 tests), 124 CLI command checks, and the built CLI version output.
- Released as v0.53.1.

## 2026-08-02 — v0.53.0 — Authenticated remote service binding and switching

- Kept `127.0.0.1:32140` as the default while allowing explicit non-loopback `--host` values only when bearer authentication resolves from config or CLI flags.
- Allowed the hosted Web UI to call the API same-origin through a LAN or Tailscale IP without a redundant Connection URL or CORS entry; cross-origin browsers remain exact-allowlist gated.
- Replaced the one-off Web connection fields with named marifold servers: **This server** stays same-origin, remote entries retain independent URLs/tokens, and activation requires a compatible `/v1/status` response.
- Remounted the Web data surface on connection changes and namespaced last Agent routes and drafts by server so profiles, sessions, and in-flight state cannot carry across a switch.
- Added a two-service Chromium regression that switches from the local fixture to a token-protected remote service and back.
- Documented direct `--host 0.0.0.0` access, its all-interface exposure, and the narrower specific-address option.
- Verified the full workspace typecheck/build/test gate (581 tests), all eight Chromium workspace scenarios including remote switch/reload/switch-back, a real wildcard socket bind, and 124 CLI command checks.
- Released as v0.53.0.

## 2026-07-27 — v0.52.0 — Global Apps and multi-profile actors

- Fixed bundle-free Skill and App prompts so they no longer advertise a nonexistent `vars.toml` or unavailable `read_file` action; actual bundled skills now name only the files they carry.
- Replaced the unreleased profile-scoped SkillApp prototype with `marifold.app.v0`: global `<apps_dir>/<name>/app.toml` bundles, explicit multi-profile actors, `/v1/apps`, actor-owned Skill resolution, and App actions that never replay or write Agent transcripts.
- Kept Agent and Apps inside one persistent Web workspace shell: switching tabs replaces only the sidebar catalog body and right-pane content, so the marifold brand, system footer, sidebar width/visibility, and header controls do not remount.
- Reused the complete Agent profile-sidebar and thread-header chrome for Apps: `Search apps`, avatar-style rows, selected state, the same resizable width as Profiles, and the same full-width sidebar toggle beside the `Apps` title. The Apps pane renders no profile/session list, transcript, or composer.
- Verified the App replacement with the full workspace typecheck/build/test gate (573 tests), a two-actor service regression, and a headed Chromium pass across direct `/apps` loading plus Agent → Apps navigation.
- Adopted published `@priest-ai/core` 3.0.0 and delegated OpenAI-compatible Responses transport to its provider implementation while retaining marifold-owned routing, OAuth headers, proxy selection, and ChatGPT's SSE-only behavior.
- Replaced product-side `think` branching with Priest's provider-neutral reasoning configuration where supported; Bailian-compatible legacy options remain isolated at the compatibility edge.
- Preserved safe reasoning summaries, opaque continuation across tool turns, and cached/reasoning usage through core, CLI, TUI, service SSE, and Web renderers without exposing private provider traces.
- Fixed the TUI's two-column prompt gutter under wrapping pressure: submitted prompts retain the space after `>`, while live-input continuation lines no longer inherit a separator space that lands exactly on the automatic wrap boundary.
- Made TUI session resume strictly recency-ordered. Web UI pins remain a Web display preference and no longer promote older sessions in the TUI picker or bare `marifold --resume` selection.
- Enlarged the browser favicon to match the in-app marigold mark and standardized Web development on the explicit IPv4 loopback origin `http://127.0.0.1:5173`, avoiding `localhost` resolver and address-family ambiguity.
- Raised the supported runtime to Node 24 LTS and refreshed the stable dependency surface: React 19.2.8, Ink 7.1.1, Sharp 0.35.3, Fastify 5.10, Undici 7.28, Commander 15, Vite 8.1 with plugin-react 6, Vitest 4.1, Playwright 1.62, smol-toml 1.7, Node 24 types, and pnpm 11.17. Undici stays on Node 24's dispatcher-compatible major so proxied OAuth and provider calls work with the built-in `fetch`; a local proxy regression test guards that boundary. Vitest JSX transforms now use Vite 8's Oxc configuration instead of the deprecated esbuild compatibility path.
- Aligned `better-sqlite3` 13.0.1 with Priest so one native SQLite implementation owns session databases; loading majors 11 and 13 in the same process produced corruption symptoms. The production dependency audit now reports zero advisories.
- Added guarded provider removal to Web Config and the service API: typed confirmation clears local credentials/config plus saved model options, while global-default and profile-override references block deletion. `marifold provider reauth` now replaces GitHub Copilot, ChatGPT, or xAI OAuth credentials without deleting provider settings/models; Web Config exposes the copyable host-local command. Expired OAuth access tokens trigger fresh setup, and the Service page correctly reports environment-resolved bearer authentication.
- Added completion metadata to plain Web chat streams: successful `done` events carry end-to-end latency and provider-reported usage, and chat responses now show the same time, token, reasoning, and estimated-cost footer as agent responses.
- Persisted unified chat/agent response metrics in a marifold-owned SQLite companion table keyed by stable session/user-turn ordinal. Reloaded transcripts retain timing, provider/model, thinking, token/cache/reasoning, and estimated-cost data; edit, rename, truncate, clear, and delete lifecycle operations keep metrics aligned for future statistics.
- Added the first App MVP: global TOML bundle discovery, normalized service-owned definitions, renderer-neutral nested row/column layouts, typed state, streamed chat-mode actor Skill actions, and a generic Web Apps renderer. Per-app `think`, `memory`, and `profile_context` controls default off for focused low-cost runs.
- Added an `app_tester` actor profile using `xai/grok-4.5` with a global translation App. Credentials remain outside the fixture, and automated coverage substitutes a fake provider while verifying actor/Skill resolution, context suppression, SSE output, Web rendering, and transcript isolation.
- Added visually hideable-but-accessible form labels and a flexible `spacer` layout component, then moved the translator's language selector above the editors and centered its action with `spacer → button → spacer`.
- Added provider-wire, chat/agent tool-loop, usage-accounting, service SSE, TUI, Web stream, and renderer regression coverage. The published-package workspace gate passes 566 tests plus 124 CLI command checks; the Priest artifact also passed TypeScript 5.9/7 consumer types, CJS/ESM, Node 18/20/22/24 imports, and a Node 24 SQLite check.
- Released as v0.52.0 after the full workspace gate and browser smoke pass.

## 2026-07-26 — v0.51.1 — TypeScript 7 native compiler

- Upgraded every workspace from TypeScript 5.9.3 to TypeScript 7.0.2, including the native platform compiler packages in the pnpm lockfile.
- Replaced the removed legacy Node module resolver with `NodeNext` for core, service, and CLI builds. TUI remains on `NodeNext`, while the Vite WebUI retains its `Bundler` override.
- Verified the frozen install, full workspace typecheck/build/test gate (547 tests), React WebUI production bundle, and 123 CLI command smoke checks. The full workspace typecheck completes in about 0.68 seconds on the development machine.

## 2026-07-24 — v0.51.0 — Direct skills and contact-style profiles

- Web/service `$skill [args]` turns now resolve the selected profile/global skill in core before model execution instead of asking the agent to search filesystem paths. Expanded instructions and the exact bundled-file directory are request-scoped, while the original invocation remains in durable transcript history.
- Direct skills are history-isolated in both agent and declared-chat modes, preventing one prompt skill's output style from leaking into the next. Agent skills use the lean path; chat skills append a clean visible exchange without replaying the session to the provider.
- Active profile and configured global skill directories are narrow read-only run roots. A skill can read its own `SKILL.md`/bundled files without approval, while other `~/.marifold` state, external configured paths, and all writes remain protected.
- Reworked the Web profile sidebar into a compact contact list with 40 px avatars, the latest response's first-line preview and relative activity time, recent-session ordering, and persistent profile pinning. Profile/session pins now share one glyph.
- Added an accessible hover/focus profile menu with Pin/Unpin and Config actions. Returning to the profile list refreshes activity metadata so completed conversations move immediately.
- Added double-confirmed profile removal to Config and the service API. The popup requires the exact profile name before enabling the final destructive action. Removal deletes the stored profile's instructions, memories, skills, and avatar while preserving session history; the built-in/current-default profile and profiles with active requests are protected.
- Tightened the marigold mark's SVG viewBox and brand padding so the artwork fills its slot without oversized internal whitespace.
- Added core, service, Web-controller, session-persistence, sandbox, Web API/component, and destructive-action regression coverage.
- Verified with the full workspace typecheck/build/test gate (547 tests) and five isolated Chromium workflows.

## 2026-07-23 — v0.50.0 — Safe agent files and execution

- Added Web composer support for modern Word (`.docx`), Excel (`.xlsx`), and PowerPoint (`.pptx`) files. Browser-local OOXML extraction preserves useful paragraph/slide/sheet structure with bounded archive, expanded-XML, and prompt-text limits; malformed, encrypted, empty, oversized, and legacy files fail clearly.
- Text/Office attachment chips reconstruct from durable prompts for historical edit/resend. Chat sends extracted text only; agent mode additionally stages original text/Office files read-only under a private run input directory.
- Every agent run now owns `~/.marifold/runs/<run-id>/` with a synthetic home, input/work/output/temp/cache directories, and a disposable `.venv`.
- Replaced direct host shell execution with a fail-closed macOS Seatbelt boundary: network and host writes outside explicit capabilities are denied, along with broad/sensitive roots, unrelated signals, Apple Events, clipboard/Launch Services mutation, and keychain IPC.
- Added `python_package_install`: one-time-approved, registry-only `uv` installs into the run environment. Package build hooks cannot read uploads, the repository, or trusted host folders; global Python installs remain blocked.
- External filesystem actions require fresh approval regardless of saved kind grants and cannot become persistent “Always allow” or “Trust” decisions. CLI `--yes`, TUI, Web, service, and Telegram honor the non-persistable contract.
- `marifold service` now cleans up and exits deterministically on SIGINT/SIGTERM, forces stuck shutdowns after five seconds or a second signal, and tears down newly created runtime owners after bind failures instead of leaving ghost processes.
- Extended the service/Web run contract for bounded original-file staging, updated the security/API/TUI documentation, and preserved the intentionally deferred App runtime boundary.
- Verified with the full workspace typecheck/build/test gate (532 tests), four isolated Chromium workflows, actual macOS sandbox/`uv` integration checks, and a spawned service lifecycle regression covering duplicate bind, SIGINT exit, and port release.

## 2026-07-23 — v0.49.0 — Web workspace completion

- Hardened session lifecycle behavior: optimistic first-turn rows no longer offer premature durable actions, deleting an active agent/chat session cancels and waits for its request, and the service refuses destructive history changes while a run or plain chat request is active so late persistence cannot recreate deleted history.
- Added server-backed active/archived session views and title/first-prompt search. Archive state migrates the v0.48 display table in place and remains separate from transcript/model context.
- Added a Messages-style profile filter for users who organize many projects as profiles. Matching is instant, case-insensitive, Unicode-normalized, and keyboard-accessible.
- Replaced base64-heavy session-detail responses with stable attachment references and authenticated binary delivery. Transcript thumbnails load near the viewport, full-screen previews load the selected image on demand, and historical resend can recover the referenced bytes.
- Added per-session composer text persistence and attachment isolation, keyboard navigation for session menus, focus trapping/restoration and scroll locking for dialogs, plus Config pages for global agent defaults, web search, and appearance.
- Added isolated real-browser regression coverage and refreshed the Web/API/roadmap documentation. The full workspace gate passes 506 tests, with three additional Chromium workflows covering the completed surface. Apps remained intentionally deferred for their own design pass.

## 2026-07-23 — v0.48.0 — Durable Web transcript and session controls

- Web transcript images now survive session reloads as display-only attachments, open in a large dimmed preview, and support previous/next navigation for multi-image messages. Composer attachment thumbnails use the same preview before submission; none of these display assets are injected into later model context.
- Historical user prompts now expose hover-only copy/edit actions. Editing regenerates the selected user→assistant exchange from only its preceding context and replaces it in place, preserving all later exchanges and stable transcript order instead of truncating the session or appending a misleading new turn.
- Added ChatGPT-style response and fenced-code copying, code-block language headers, 16 px transcript text, 14 px sidebar text, and a title-only thread header. Composer fixes prevent Enter during CJK IME composition from submitting and keep the caret/typed closing fence visible after pasting long JSON/code.
- Session rows now expose Rename, Pin/Unpin, and confirmed Delete actions. Custom titles and pin state persist in a marifold-owned companion table so a later Priest model save cannot overwrite them; pinned rows sort first without changing transcript recency or `--resume last`.
- Extended the service/core contract for display-only image replay, in-place historical exchange replacement, and sidebar display metadata. Updated the API documentation and added regression coverage across core, service, Web state, controller, input, transcript, and component flows.
- Verified with the full workspace `typecheck && build && test` gate (496 tests: core 258, service 40, TUI 50, CLI 10, Web 138). The rebuilt loopback service passed `/health`; live visual browser automation was unavailable in this environment, while the interaction-level component tests passed.

## 2026-07-22 — v0.47.1 — Web conversation rendering and follow behavior

- Web Markdown now honors explicit hard breaks (`two trailing spaces` or `\\` before a newline) without converting ordinary soft line wraps into `<br>` elements.
- Submitting from the middle of a conversation explicitly repins the transcript to the bottom; manually scrolling up afterward still pauses auto-follow during streamed/background updates.
- Verified with Web typecheck/build and 123 tests, plus a real-browser pass on the reported Japanese session and a local `/status` submission from exact mid-scroll (no model request).

## 2026-07-22 — v0.47.0 — macOS-style Web application shell

- Replaced the full-width management-style header with a desktop application frame: one primary sidebar and a contextual toolbar owned by the right workspace. The sidebar starts at 256 px, is pointer- and keyboard-resizable from 200 px to 40% of the workspace, and persists the user's width across Agent, Apps, and Settings. Agent/Apps switches only the right content and preserves the active profile/session context.
- Refined that desktop frame after visual review: the thread toolbar is now a single title row with Agent/Apps at the trailing edge, the root marifold identity is larger, and Connection opens as a centered modal sheet instead of an unrelated top-right popover.
- The primary sidebar is a navigation stack instead of two simultaneous columns. Its root shows the marifold identity and profiles; choosing a profile slides forward to its sessions, with an explicit back control and a large profile avatar above the Sessions heading instead of a small avatar in the back row. Connection, appearance, and Settings remain fixed at the bottom in both states.
- Settings now opens as a dedicated system surface and returns to the previous agent route; that route also survives Apps/Settings reloads for continuity. Windows below 900 px show an explicit desktop-width notice instead of an incomplete mobile layout.
- The root Agent route now stays on the profile picker instead of automatically opening the configured default profile; explicit profile/session links still open their requested destination.
- Web navigation now uses clean History API paths such as `/agent`, `/apps`, and `/config/profiles/default`; the service's existing extensionless-route fallback keeps direct loads working, while old `#/…` bookmarks migrate to their canonical clean URL on load.
- Agent `text` events now distinguish pre-tool `progress` commentary from the `final` answer. Web and TUI render progress in secondary gray while keeping the result at normal emphasis (the CLI dims it too); older phase-less events remain final for wire compatibility.
- Web and TUI skill/command completion now follows the caret while editing the leading token even when existing arguments remain, so deleting or replacing `$make-midjourney-prompt` reopens candidates without discarding the rest of the prompt.
- Shifted sidebar/surface colors from warm beige to neutral macOS-like grays in light and dark appearances while retaining marigold as the sole product accent. Sidebar motion respects reduced-motion preferences.
- Verified with the full workspace `typecheck && build && test` gate (470 tests: core 252, service 38, TUI 50, CLI 10, web 120) plus real-browser Playwright checks at desktop/narrow widths, in light/dark appearances, for sidebar resizing and the Sessions avatar layout, clean routing, trailing workspace tabs, the centered Connection sheet, and reopening/replacing a skill token while preserving its existing arguments.

## 2026-07-22 — v0.46.1 — Web UI rendering and session fixes

- The dependency-free Web Markdown renderer now recognizes GFM-style pipe tables, including column alignment markers, inline formatting, escaped pipes, and code spans containing pipes. Tables render as semantic HTML with bounded horizontal scrolling instead of collapsing into a single paragraph.
- Tab/Enter autocomplete now places the textarea caret explicitly after the completed `$skill ` or `/command ` token. The live highlight mirror also keeps the textarea's font weight, eliminating the width mismatch that made an end-positioned caret appear before the last character; submitted bubbles retain their bold highlight.
- A first message now adds its newly generated session to the sidebar immediately with a one-turn prompt preview. Agent-run followers refresh from the authoritative server session list on `done`, fixing completed agent sessions remaining invisible until a reload or profile switch; failed run starts also discard pending rows through the same refresh path.
- Full workspace `typecheck && build && test` gate green (459 tests: core 252, service 38, TUI 49, CLI 10, web 110).

## 2026-07-21 — v0.46.0 — Image request optimization

- TUI, CLI, service chat, and live agent runs now share a core image-preparation boundary: validate/decode, correct MIME types, cap requests at four images and 16 MiB of local/base64 source data, auto-orient, resize to a 1600 px long edge, strip metadata, and retain the optimized output only when smaller. Lossless sources and transparency use lossless WebP; JPEG and oversized static WebP use conservative high-quality fallbacks only when needed; animated images and remote URLs remain untouched.
- Web UI preprocesses large JPEG/PNG attachments before base64/state/service transport, retains the source as a Blob-backed `File` for a one-turn bypass, and shows original → optimized size on the attachment tooltip. `/attach-original <prompt>` in both TUI and Web UI bypasses encoding/resizing for that message only while retaining validation and caps.
- Added `sharp` 0.34.x (the newest line compatible with the Node 18 project floor) plus core/browser/command/service coverage. Full workspace `typecheck && build && test` gate green (450 tests: core 252, service 38, TUI 49, CLI 10, web 101).

## 2026-07-18 — v0.45.1 — TUI Delete semantics + interactive `/resume`

- Fixed Fedora's Del (`ESC[3~`) in the TUI composer so it forward-deletes the character under the cursor; Backspace continues to delete the character before it, including the macOS `0x7f` byte.
- Added canonical `/resume` with a recent-session picker showing conversation preview, recency, turn count, and the current session. The existing `/session` form remains a compatibility alias, and command aliases are now discoverable in autocomplete.
- Copy-on-select remains terminal-owned by design: native terminal scrollback does not expose selection text or selection events to an inline Ink application, so marifold keeps the deterministic `/copy` command rather than adding a non-portable toggle.
- Verified: full workspace `typecheck && build && test` gate green (439 tests: core 246, service 38, TUI 47, CLI 10, web 98). Real Fedora terminal smoke remains recommended for the Del escape sequence.

## 2026-07-16 — v0.45.0 — Lazy built-in skill-manager guide

- Ordinary non-lean agent objectives that mention `skill`/`skills` or common Chinese, Japanese, Korean, Spanish, French, German, Portuguese, or Russian equivalents now receive a concise built-in `$skill-manager` guide. It includes the resolved active-profile and configured global skill directories, defaults changes to profile scope, explains shadowing, and explicitly prevents `.claude/skills`, `.agents/skills`, or working-directory skill installs.
- The guide stays out of explicit `$skill` runs so it cannot pollute a skill's authoritative instructions. `/install-skill` behavior is now documented precisely: reinstall updates, a folder source replaces the folder, and uninstall remains `/skills` + Del at the selected scope.
- Full `typecheck && build && test` gate green. Tests cover multilingual detection and boundaries, rendered paths, normal-vs-lean agent injection, and runtime-to-Priest system-context wiring.

## 2026-07-10 — v0.44.1 — Composer: two-row layout (ChatGPT-style)

Fixes the "big right padding" the user hit with multi-line input. Two causes, both fixed:

- **Textarea width** — `.inputWrap` was `display: flex`, and a `<textarea>` flex item doesn't reliably honor `width: 100%` (falls back to intrinsic cols width). Now a plain block wrapper + `display: block; width: 100%` textarea; the native scrollbar is hidden (it shrank the text column and misaligned the caret from the v0.43.0 highlight overlay — long content still scrolls, overlay synced); wrapping rules (`pre-wrap`/`break-word`) unified across textarea and highlight so CJK/`#tokens` wrap identically.
- **Layout** — the real dead space: Think/model/send sat inline in the same flex row, reserving a full-height right column beside a tall input. Restructured to **two rows** (the user's ChatGPT reference): textarea spans the full width; `+` attach bottom-left, controls pinned bottom-right (`.bottomRow`, `.controls { margin-left: auto }`).
- Verified: web typecheck/tests/build green, plus **headless-Chrome screenshots** — an old-vs-new CSS repro with the user's tall CJK text (full-width flow, no dead column) and the **live served app** on the real service (new composer renders; migrated avatars visible). Diagnosis detour worth remembering: the service serves `web_dir` → repo `apps/web/dist`, so "not fixed" reports were a stale SPA tab — check the served asset hash before touching code.

## 2026-07-10 — v0.44.0 — Web UI: /command palette (15 commands)

Brings the TUI's `/command` layer to the composer, reusing the `$skill` autocomplete/highlight infra generalized over both sigils (`lib/commandSyntax`: `menuQuery`/`splitLeading`/`parseCommand` + a static `WEB_COMMANDS` list). Typing `/` opens the same keyboard-navigable menu.

- **15 commands**, wired to real actions: `/help /status /copy /retry /new /agent /chat /think /model <id> /btw <text> /stop /remember <text> /forget <query> /context-window /compact`. Unknown → notice, nothing sent. Command handling runs **before** steering, so `/stop`/`/btw` act on a live run instead of steering-as-text. A path like `/a/b` is not treated as a command (word-boundary rule).
- **Execution** lives in `useAgentController.runCommand`; the message path was extracted **verbatim** into `sendMessage` (so `/retry` re-runs the last message and `send` dispatches command-vs-message without touching the load-bearing steering/attachments/chat-vs-agent logic).
- **2 new endpoints** (thin, mirroring existing routes): `POST /v1/profiles/:name/memories` (`/remember`) and `POST /v1/sessions/:id/compact` (`/compact`); web `rememberMemory`/`compactSession`. `/forget` reuses list + delete-by-id (substring match). `/copy` uses the clipboard; `/status` reads controller state.
- **`/help` rendering fixed** — multi-line notices render as a left-aligned block (`white-space: pre-line`) instead of collapsing into a run-on pill.
- **Deliberate choices:** `/context-window` is **show-only** (changing the global budget from chat would silently affect every profile — left to Config); `/agent`/`/chat` **persist to the profile** (the web has no session-only mode; same as the Config toggle).
- Verified: full `typecheck && build && test` green. Tests: `commandSyntax` (15-command set, path/boundary parsing), `InputBar` (`/` menu + completion past the 8-item cap), `/remember` endpoint. **Not unit-tested** (need a browser/live pass): `runCommand` execution and `/compact` (needs a live provider).

## 2026-07-10 — v0.43.1 — Web UI fixes from the browser pass

Follow-ups to v0.42/0.43 after a real browser pass:

- **Autocomplete scroll** — the `$` menu now scrolls the highlighted suggestion into view on ↑↓ (`scrollIntoView({ block: 'nearest' })`), so it no longer disappears below the fold after a few Downs.
- **Avatar storage — clean break** — dropped the legacy root-`avatar.*` read/clean fallback; `assets/avatar.<ext>` is now the only location. Migrated the user's existing root avatars (`friend`, `x-runner`) into `assets/` and verified all avatars resolve. `findProfileAvatar`/`removeAvatarFiles` are assets-only; the migration test became an "ignores root avatars" test.
- **Avatar bigger** — 96 → **120px** on the profile page.
- **Remove-photo hidden** — the conspicuous red "Remove photo" link is gone from the profile header (deletion stays available via runtime/CLI; re-add later if wanted).
- Verified: full gate green; +1 InputBar scroll test; ProfileResolver avatar tests updated. Real-data check: `friend`/`painter`/`x-runner` avatars resolve from `assets/`.

## 2026-07-10 — v0.43.0 — Web UI: $skill highlight + autocomplete

Brings the TUI's `$skill` composer affordances to the browser (the `/command` half is deferred — the web has no slash-command handler yet).

- **New endpoint** `GET /v1/skills?profile=` — available skills (name, description, `usage` like `$translate <text> [language]`) from `runtime.listSkills`, profile-scoped so profile skills shadow global. Web `getSkills` + `SkillHint`; the agent controller fetches them alongside profile detail and passes them to the composer.
- **Inline highlight** — the leading `$skill` token is colored (brand) both while typing and in submitted user bubbles. In the composer this uses the standard transparent-textarea-over-a-styled-mirror overlay (shared font metrics; scroll synced); `ThreadView` highlights the same token in user bubbles. Shared grammar in `lib/commandSyntax` (`leadingSkillToken`/`skillQuery`/`splitLeadingSkill`).
- **Autocomplete** — typing `$` opens a keyboard-navigable menu (filters as you type, ↑↓ to move, Tab/Enter to complete the name, Esc to dismiss, click to insert), matching the TUI. Closes once a space (args) follows the name.
- Verified: full `typecheck && build && test` green. +4 `commandSyntax` unit tests, +4 `InputBar` autocomplete tests (filter/complete/arrow-nav/plain-submit), +1 service `/v1/skills` test. **Not browser-verified** — the overlay's caret alignment is CSS-metric-dependent and needs a visual pass.

## 2026-07-10 — v0.42.0 — Web UI polish: avatar crop/compress + header logo

- **Header logo** — mark 28→**32px**, brand gap 8→**4px** (`TopNav`).
- **Avatar, Apple/social style** (`ProfileSettingsPage`) — the profile identity header is now a **centered** column with a **96px avatar** that reveals an edit overlay on hover; clicking opens the file picker. Selecting an image opens a new **`AvatarCropper`** modal (drag to reposition, zoom slider, circular preview); on save it draws the visible square to a 512² canvas and exports a **lossless PNG**, so large inputs are downscaled on save while the stored file stays small. Flows through the existing `onAvatarPick(File)` → `putAvatar` path unchanged.
- **Avatar storage** (`ProfileManager`) — moved from the profile root to **`<profile>/assets/avatar.<ext>`** so binaries don't sit next to `profile.md`/`rules.md`; `findProfileAvatar` still reads a **legacy root-level** `avatar.*` for back-compat, and a re-upload migrates it into `assets/`. Size ceiling 1 MB → **2 MB** (guards the processed 512² PNG). Only `apps/web`'s profile page routes through the cropper; the CLI/create-sheet upload paths are unchanged.
- Verified: full `typecheck && build && test` green. Core avatar test updated (asserts `assets/avatar.png`, 2 MB limit) + new back-compat/migration test; web + service suites pass. **Not browser-verified** — the canvas crop can't run under jsdom; needs a visual pass. (`$`/`/` input highlighting + autocomplete is the next task.)

## 2026-07-10 — v0.41.0 — Web UI: per-provider proxy field

Exposes the v0.40.0 per-provider `proxy` setting in the browser Config → Providers page, for parity with the CLI (`config set providers.<name>.proxy`).

- **Service** — `publicProvider` (the sanitized `/v1/config` view) now includes `proxy` when set. It's a non-secret URL exposed in the clear like `base_url` (not a boolean like `hasApiKey`). **Note:** a proxy URL *can* embed credentials (`http://user:pass@host`); it is stored and shown in plaintext, same as a secret in a `base_url` query string — by design, consistent with the existing wire contract. Raw `api_key` still never crosses the wire.
- **Web** — `PublicConfig.providers` gains `proxy?`; `ProvidersPage` adds a Proxy input to both the provider detail view (edit + Save → `onSaveField(name, 'proxy', …)` → PATCH `providers.<name>.proxy`) and the add-provider form (`AddProviderInput.proxy` → `ConfigScreen` writes `providers.<name>.proxy` on create). Placeholder documents "blank = direct".
- Verified: full `typecheck && build && test` green. +1 web test (ProvidersPage: proxy shown + Save emits the `providers.<name>.proxy` key, trimmed), +1 service assertion (PATCH `providers.xai.proxy` surfaces in the sanitized view). Backend `setValue`/direct-vs-proxied already covered by v0.40.0's `ProviderProxy.test.ts`.

## 2026-07-10 — v0.40.0 — xAI Grok provider (SuperGrok OAuth) + per-provider proxy

Adds `xai` as an OAuth provider so a SuperGrok / X Premium+ subscription drives Grok models with no separate API key — the same subscription-OAuth pattern as `chatgpt`, but simpler because `api.x.ai/v1` is a plain OpenAI-compatible surface: the OAuth access token is used as a normal `Bearer` credential with no special backend or account header.

- **Auth** (`packages/cli/src/auth/XaiAuth.ts`) — authorization-code + PKCE (S256) against `auth.x.ai` (authorize `…/oauth2/authorize`, token `…/oauth2/token`). Uses xAI's public desktop Grok-CLI client id `b1a00492-073a-47ea-816f-4c329264a828` (not a secret; corroborated against two OSS impls and the user's own `~/.grok/auth.json`), scope `openid profile email offline_access grok-cli:access api:access`, `plan=generic`, `referrer=hermes-agent`. Proxy-aware fetch (`proxyDispatcher`) so it works behind an HTTPS proxy. **Dual completion:** a loopback listener on `127.0.0.1:56121/callback` *and* a paste prompt — xAI usually shows a "copy this code" page instead of redirecting, so `extractPastedCode` accepts a bare code, a `code=…&state=…` querystring, or the full redirect URL (state-checked when present); pressing Enter falls back to waiting for the redirect. Token-exchange/refresh errors now surface undici's `.cause` (e.g. `ECONNREFUSED`) instead of a bare "fetch failed".
- **Refresh** (`packages/core/src/config/XaiTokenRefresh.ts`) — `refresh_token` grant; `MarifoldRuntime.refreshProviderCredentialsIfNeeded` now handles `xai` alongside `github_copilot`/`chatgpt`, persisting `apiKey`=access, `oauthToken`=refresh, `apiKeyExpiresAt`.
- **Registry** — `xai` entry: `kind: 'oauth'`, `type: 'openai-compatible'`, base `https://api.x.ai/v1`, `apiKeyEnv: 'XAI_API_KEY'` (env override still honored), known-model fallback trimmed to what a SuperGrok subscription actually exposes: `grok-4.5`, `grok-composer-2.5-fast` (matches Grok Build CLI's `~/.grok/models_cache.json`; live `/v1/models` is authoritative, the picker also takes a custom id). CLI `model add xai` goes straight to browser OAuth (per the "OAuth only" choice; a raw key is still honored via `XAI_API_KEY`, not prompted for storage).
- **Per-provider proxy** (`ConfigSchema`/`Loader`/`Manager`/`ProviderFactory` + **priest 2.7.0**) — uniform optional `[providers.<name>].proxy = "http://127.0.0.1:7890"` on every provider: set → proxied, unset → direct (falls back to `HTTPS_PROXY` env only when unset). Local (`ollama`) and Chinese providers stay direct; `xai` behind the GFW sets its own. Threaded into the chat fetch **and** token refresh. **Root cause it fixes:** marifold's own `fetchResponse` (ChatGPT/Copilot *Responses* path) already applied a dispatcher — which is why ChatGPT worked behind the proxy — but standard **chat-completions** (xai, openai, deepseek, …) delegates to priest's `OpenAICompatProvider`, whose `fetch()` had **no dispatcher hook**, so it could never be proxied (the TUI's `fetch failed`). Added a `dispatcher?` option to priest's `OpenAICompatProvider` (applied to both `complete()` and `streamEvents()`); marifold passes `proxyDispatcher(provider.proxy)`. This fixes proxying for *all* openai-compatible providers, not just xai. Settable via `config set providers.xai.proxy <url>`; +4 core tests (parse/direct-default/save/set-clear). **Verified live:** marifold's `xai` provider streams a real `grok-4.5` reply through the proxy. Depends on **`@priest-ai/core@2.7.0`** (published to npm; adds the `dispatcher` option). `minimumReleaseAgeExclude` bumped to 2.7.0.
- Verified: **+4 core tests** (XaiTokenRefresh: grant shape, token rotation, missing-token + HTTP-error paths) and **+6 CLI tests** (XaiAuth: `extractPastedCode` bare/URL/querystring/state-mismatch/whitespace, authorize-URL builder); full `typecheck && build && test` green across all packages. **Live status:** first sign-in attempt failed — the loopback redirect never fired (browser stayed on xAI's "copy the code" page) and the token POST hit a transport error; the paste path + `.cause` surfacing above are the fix, pending the user's re-run of `marifold model add xai` and a real `grok-4.5` turn (both need a TTY).
- **Verified live end-to-end:** with the user's stored OAuth token, a proxied `grok-4.5` POST to `https://api.x.ai/v1/chat/completions` returned **HTTP 200** with a real completion — the endpoint choice and OAuth-token auth are confirmed. (Grok Build CLI's own `cli-chat-proxy.grok.com` surface returns HTTP 426 "CLI version outdated" — it's gated to the Grok binary, not for third-party clients, so `api.x.ai/v1` is the correct surface.) The earlier TUI `fetch failed` was purely the missing proxy env, now fixed by the config `proxy` key.
- **Open:** confirm in the TUI after setting `proxy` in config (or exporting `HTTPS_PROXY`); no version bump / release cut yet. Device-code flow (`…/oauth2/device/code`) exists as a future headless fallback. Note: `MarifoldOpenAICompatProvider` applies the proxy dispatcher unconditionally, so a configured `proxy` will also route localhost `openai-compatible` providers (llama.cpp/LM Studio/Rapid-MLX) through it — pre-existing with an env proxy, no `NO_PROXY` honored; `ollama` is a separate provider class and unaffected.

## 2026-07-06 — v0.39.1 — Markdown blockquotes/rules + larger nav logo

First fixes from the user's browser pass on v0.38–0.39: the hand-rolled markdown parser merged `> …` lines into paragraphs as literal text (visible in translation replies) — blockquotes now parse as real blocks (inside parsed as its own document, marigold-edged rendering) and `---`/`***`/`___` become horizontal rules; the nav logo goes 20 → 28px. 388 tests (web 84, +2 parser). **Known gap:** tables still render as plain text rows — add if models emit them often.

## 2026-07-06 — v0.39.0 — Profiles & system config: avatars, creation, Config redesign, providers/models

Second half of the user-review round (items 2, 4, 5, 6): profiles become first-class identities and the Config screen becomes the system control surface.

- **Avatars** — stored as `avatar.(png|jpg|webp)` in the profile's own dir (the user's suggested location; ≤1 MB, replaces across extensions, works for the built-in default by scaffolding its dir). `ProfileSummary.avatar` presence flag via shared `findProfileAvatar`; runtime get/set/delete. Service: `GET /v1/profiles/:name/avatar` (raw bytes, ETag/If-None-Match 304, no-cache), `PUT` (base64 `{data, mediaType}`), `DELETE`. Web `Avatar` component fetches with auth → blob URL (`<img src>` can't carry a bearer token), falls back to the marigold initial; wired through the Agent sidebar, thread header, Config columns, and the profile page (change/remove control).
- **Profile creation** — `runtime.initProfile` + `POST /v1/profiles` (201; duplicate/bad names 400). Web: `+` in the Agent sidebar and Config profiles column opens a light `CreateProfileSheet` (name with live validation, avatar picker, mode, model); create → patch → avatar upload → land in the new profile (Agent) or its Config page. Docs/permissions stay on the existing editor — one editing surface.
- **Config redesign (3-column, Mail-style)** — sections (Profiles/Providers/Models/Service) → items column (profiles with avatars, providers with reachability dots) → detail. The original routes used `#/config/<section>[/<item>]`; current releases migrate those bookmarks to clean `/config/…` paths. Replaces the v0.36 profiles-as-sidebar list that would sprawl with many profiles.
- **Providers & models management** — runtime wraps `ProviderInspector` (status, live model listing) and `ConfigManager` model writes; service adds `GET /v1/providers/status`, `GET /v1/providers/:name/models`, `POST`/`DELETE /v1/models`, `PUT /v1/models/default`. Providers page edits `base_url`/`api_key_env`/`type` via the existing `PATCH /v1/config` dotted keys (which create unknown provider sections) + an add-provider form; Models page manages saved options/default with live per-provider suggestions; Service page edits `web_dir`/`cors_origins`/`token_env` against the sanitized view. **Security stance:** raw `api_key` values are not accepted or shown over the wire — env-var names only; keys stay CLI/file-only.
- Verified: **388 tests** — core 223 (+1 avatar lifecycle), service 36 (+4: create/avatar/model-management/status-sanitization), tui 43, cli 4, web 82 (+3: route round-trips incl. legacy redirect, ModelsPage, ServicePage). **Live** (built CLI on the real config): `POST /v1/profiles` scaffolded, avatar PUT→GET round-tripped (image/png, 70 B, ETag), provider status probed the real providers (ollama reachable, 6 models; key-holding providers sanitized to booleans), live ollama model list returned.
- **Open:** browser pass on the new Config columns/avatars pending user verification; profile rename/delete UI, raw-key editing (CLI-only by design), and `/v1/events` push remain backlog; provider add relies on dotted-key section creation (verified in ConfigManager).

## 2026-07-06 — v0.38.0 — Agent experience polish + attachments

First of two user-review milestones on the Web UI MVP (items 1, 3, 7, 8, 9 of the review; v0.39.0 takes profiles/avatars/Config redesign/providers-models).

- **Marigold logo** — the project's petal mark (from the user's SVG) inlined as a `currentColor` React component in the top nav (per-instance `useId` so multiple logos don't collide on the shared `<defs>` id) and as the tab favicon.
- **Inline run meta (ChatGPT-style)** — run usage/duration moved out of the card: it renders as a muted `2s · 512 tokens · $0.01` suffix at the end of the run's response prose. A completed run with no tool rows/plan/steering/denials/errors gets **no card at all**; while such a run is still silent, an inline shimmer `Thinking…` line (with Cancel) stands in and comes down when prose streams. Failed/cancelled/blocked keep the card — status must stay visible. New `hasRunActivity`/`isTrivialRun` in `state/thread.ts`.
- **White content pane** — surfaces split into chrome vs content: nav + sidebars share `--canvas` (the warm gray), the thread/config/apps panes sit on new `--content` (white in light, one step lighter than chrome in dark). Run cards moved to the full-strength separator so white-on-white reads.
- **Thread header + collapsible sidebars** — `ThreadHeader` above the conversation: sidebar toggle (persisted `marifold.sidebars`), session title, `profile · mode`. Core: `SessionSummary.preview` — first user turn, whitespace-collapsed, ~80 chars, via a correlated subquery in `SessionResolver.list()` — now titles the session list and header (timestamp fallback).
- **Attachments** — `RunStartInput.images` → RunRegistry → the runner's existing first-turn attach (chat/ask already had the wire field); the images validator moved to shared `Validation.ts`; fastify `bodyLimit` raised to 25 MiB for base64 payloads. Web: `+` picker, drag-drop onto the thread pane (overlay), paste-from-clipboard; images (PNG/JPEG/WebP/GIF, ≤4, ≤5 MB total) ride `images[]` on both chat and runs; text files (≤256 KB, MIME or extension) inline into the prompt as filename-headed fenced blocks (fence stretched past inner backticks); rejects surface as warn notices; user bubbles render thumbnails + file chips. Pure rules in `lib/attachments.ts`.
- Verified: **380 tests** — core 222 (+1 preview), service 32 (+1 image→provider e2e), tui 43, cli 4, web 79 (+18: trivial-run matrix, thinking-line up/down, header, attachment classification table, fence stretching, caps). **Live** (built CLI on the user's real config, port 32155): static shell serves the new build; real sessions list with truncated previews; `POST /v1/runs` with a base64 1×1 red PNG → ollama `gemma4:e4b` answered "Red" (708 tokens). Field notes: the `-mlx` model variants ignore images (server-side, no vision path), and the `github_copilot/gpt-5.4-mini` default rejected the request entirely (`model_not_supported`) — attachment UX depends on picking a vision-capable model.
- **Open:** light-theme knock-ons and the new header/collapse need the user's browser pass; sending attachments with an empty message is disallowed (text required); binary non-text files rejected by design. v0.39.0 = profiles & system config (avatars, create-profile sheet, 3-column Config, providers/models management).

## 2026-07-05 — v0.37.0 — Config editing: write routes, editable profile UI, CLI `config get`

The Web UI's Config screen becomes a real editor (the v0.36.0 "read-only this milestone" promise), and config writes get one uniform surface across CLI and HTTP.

- **Core write surface:** `ConfigManager.setValue` routes `service.*` (`token_env`/`token`/`web_dir`/`cors_origins` comma-separated; `""` clears) and gains `getValue` mirroring the set keys (arrays comma-joined, unset = undefined, unknown throws). `ProfileManager`: `writeProfileFile` (PROFILE/RULES/CUSTOM.md — previously uneditable after init), `removeTrustedFolder`, `setAgentApproval(…, undefined)` clears an override (inherit again), `setMemories`/`setThink`/`setSessionContextTurns`; flat-line upserts share one `upsertFlatLine`. `MemoryStore.forgetById`/`deleteById` — **exact-by-id** mutations (query `forget`/`delete` fuzzy-match text, wrong semantic for a per-row UI action). All exposed on `MarifoldRuntime`.
- **Service:** `PATCH /v1/profiles/:name` (partial settings; `null` = clear override, absent = untouched), `PUT /v1/profiles/:name/files/:file`, trusted-folder `POST`/`DELETE` (folder in the body — slashes), `DELETE /v1/profiles/:name/memories/:id?mode=forget|delete`, and `PATCH /v1/config { key, value }` with exact CLI `config set` parity. Sanitized `[service]` view on `GET /v1/config` (`webDir?`, `tokenEnv?`, `corsOrigins`, `hasToken` — never the token). Routes guard unknown profiles up front so MemoryStore can't scaffold phantoms.
- **Security hardening (from the v0.36 review):** `/v1` auth gating now judges the **normalized decoded pathname** (fail-closed on undecodable/`\0`/backslash/non-`/` starts; explicit leading-slash collapse — `new URL` was rejected because `//v1/x` parses protocol-relative and hides the prefix). Locked with a regression test: `//v1/config`, `/v1?x=1`, `/v1/../v1/config`, `/%761/config` all 401 under a token.
- **CLI:** net-new `config get <key>`; `config set` help documents the `service.*` keys.
- **Web:** `ProfileSettingsPage` is editable — real `SegmentedControl` permissions (per-kind inherited-vs-overridden tag + inherit-reset patching `null`; writes always target the profile override, never the resolved value), mode control, model select from saved options (+"Default" clears), memories/thinking toggles, trusted-folder add/remove (global ones shown as inherited, not removable), PROFILE/RULES/CUSTOM textarea editors with Save/Revert, memory rows with Forget (immediate) / Delete (confirm). Save-then-refresh: each route returns the fresh `ProfileDetail`, which replaces local state — no optimistic writes. Client transport gains `PUT`.
- Verified: **355 tests** — core 221 (+7), service 31 (+5 route/auth-hardening/canary), tui 43, cli 4, web 56 (+9: editor interactions, writer wire shapes, real-Fastify PATCH e2e). Builds clean incl. `apps/web`. CLI round-trip verified live (`config set/get service.*` on a temp config; unknown key exits 1).
- **Open:** v0.38.0 = the SYSTEM screens (models & providers, default permissions, appearance) on top of `PATCH /v1/config`; the per-profile `think` control is a 2-state toggle in the UI (the API supports `null` inherit); memory content authoring stays model-driven by design. Live browser pass pending user verification.

## 2026-07-05 — v0.36.0 — Web UI (apps/web): Agent screen, read-only Config, static hosting

The browser client, built to the committed Claude Design concept (`docs/design/`) as a second renderer of the same contracts the TUI renders. Vite 6 + React 19, zero UI-framework deps, marigold tokens once via CSS `light-dark()` (auto/light/dark).

- **Structure (the point):** one-way dependency flow documented in `apps/web/README.md` — `api/` (fetch wrapper, pure SSE parser, resumable `followRun` with `Last-Event-ID` reconnect + seq dedup) → `state/` (pure `threadReducer` + `RunFollowers`) → `components/` → `screens/`; `lib/` pure utils (hand-rolled markdown token tree — no innerHTML; dependency-free routing, now clean-path based; permission merge mirroring core). One file (`api/types.ts`) imports the wire contract **type-only** from `@marifold/core`; `verbatimModuleSyntax` makes a runtime-import slip a compile error.
- **Agent screen:** profiles → sessions → one thread carrying both reply kinds — streamed chat turns and **run cards** (plan checklist, tool rows folding by `callId`, `Guidance applied` pills, elapsed clock + Cancel, collapsed `✓ Ran 1m 24s · N tool actions` footer with usage). **ApprovalSheet** = Deny / Always allow kind or Trust this folder / Allow once ⌘⏎. Input bar steers instead of sending while a run is active; Think pill + per-message model chip. Send routing follows the profile's mode (the Telegram bridge rule). Catch-up: session replay + attach running runs + "While you were away" banner; 10s visibility-gated polling spots runs started from the TUI/Telegram.
- **Config (read-only this milestone)** — identity, model, the memory inspector, all five permission kinds resolved defaults<global<profile (global `[agent]` now exposed in `/v1/config`), trusted folders, PROFILE/RULES/CUSTOM viewers. **Apps** = honest placeholder (no App runtime yet).
- **Service hosting:** `[service].web_dir` / `--web-dir` → hand-rolled static routes (traversal-guarded, immutable-cached `/assets`, SPA fallback; `/v1` + `/health` JSON untouched). Two Security changes it forced: an Origin equal to the request's own loopback Host passes (fetch sends Origin on all non-GET — the served app would otherwise 403 against its own service), and **bearer auth narrowed to `/v1/*`** so the shell stays reachable.
- Verified: **333 tests** — core 214, service 25 (+6 static/traversal/same-origin/auth-scope), tui 43, cli 4, **web 47** (SSE framing, follower reconnect semantics, the full reducer suite, component smoke via jsdom, and an integration suite driving the real ApiClient against a real service). **Live** (built CLI + `--web-dir`, ollama gemma4:e4b-mlx): shell/assets/SPA-fallback/traversal/`config.agent` via curl; a run driven with same-origin Origin headers exactly as the browser does — parked at `approval_request`, steered (event emitted + note delivered; the small model didn't honor the hint in its output — model compliance, not mechanism), approved → file written, 9 events in order, session persisted (2 clean turns for thread replay).
- **Open:** Config **editing** (write routes, incl. `config set/get` support for `[service]` keys) is v0.37.0; a UI polish round is queued (user-confirmed working in a real browser 2026-07-05, served via `[service].web_dir` — this entry is the accepted MVP); attachments on `POST /v1/runs`, mobile nav polish, session title/preview field, a `/v1/events` push channel to replace run polling — backlog. Vite pinned to ^6 while `engines >=18` stands.

## 2026-07-04 — v0.35.0 — Agent-run service routes + auth/CORS (Web UI prep)

The service milestone before the Web UI: app clients can now drive agent runs over HTTP, and the wire contract is written down (`docs/service-api.md`) as the handoff artifact for the UI design track. No priest change needed.

- **`RunRegistry` (core, `src/runs`)** — the live layer TaskStore can't hold: `start()` launches a detached AgentRunner pump and returns a `RunRecord` immediately; sequenced event buffer with `afterSeq` replay (bounded, finished runs evicted after 5min); approval handler mirrors the Telegram bridge (once / always→profile / trust-folder→profile / deny, per-run grant layer, 5-min timeout auto-deny); **cancel resolves a pending approval instantly** (else the loop would sit blocked at the handler await until timeout); `steer()` feeds the runner's drain. `runtime.createRunRegistry()` binds a narrow runtime slice, so the registry unit-tests against a scripted engine (14 tests).
- **`/v1/runs` routes (service)** — POST start → 201; GET list/get (records carry `pendingApprovals` for polling clients); `GET :id/events` = resumable SSE of the **AgentEvent union verbatim** (`id:` seq, `retry:` hint, 15s heartbeats, `Last-Event-ID`/`?after` replay); POST `approvals/:requestId` (`once|always|trust|deny`), `steer` (202), `cancel` (202, idempotent). Chat stream stays one-shot by design (reconnect would re-run the prompt) but gains the heartbeat.
- **Auth + origin policy** — one `onRequest` hook (`Security.ts`): exact-match CORS allowlist (`[service].cors_origins`, preflight short-circuit, **403 on any other Origin** — hostile pages can't poke the loopback service), loopback `Host` check (DNS rebinding), optional bearer token (`[service].token_env`/`token`, `--token`/`--token-env`; timing-safe compare; `/health` exempt; `?access_token=` only on the runs SSE path for native EventSource). Tokenless bare loopback stays the default. New error codes UNAUTHORIZED/ORIGIN_FORBIDDEN/RUN_NOT_FOUND/APPROVAL_NOT_FOUND/RUN_LIMIT_EXCEEDED mapped 401/403/404/404/429; fixed `AGENT_RUN_INVALID` 500→400.
- **`steering` AgentEvent** — the runner now emits drained `/btw`/steer guidance on the stream so every attached client sees it land (TUI renders an info notice). The one AgentEvent union change, agreed as contract-worthy.
- **Fix: chat-stream disconnect now aborts the model call** — `streamChat` only stopped writing; an `AbortController` on raw `close` → `MarifoldRunRequest.signal` proves the whole chain in a socket-destroy test (captured provider signal aborts).
- Service internals split: `Sse.ts` (shared framing/heartbeat), `Validation.ts` (shared body validators), `RunRoutes.ts`, `Security.ts`.
- Verified: core 214 (+14 registry, +steering/config), service 19 (+5 security via inject, +9 runs over a **real listen** with a passthrough fetch stub), tui 43, cli 4 — all pass; 4 packages typecheck + build clean. **Live E2E** (built CLI, temp config, ollama gemma4:e4b-mlx, `--token`): 401/Bearer/preflight/403-origin via curl; a run parked at `approval_request`, steered while pending, approved via POST → haiku written, `steering`+`text`+`done completed` on the stream (1.4K tokens usage reported), `Last-Event-ID: 3` replayed exactly 6/9 frames; second run cancelled mid-model-call → `cancelled`. Also fixed the CLI `.version` stuck at 0.28.0.
- **Open:** service-level "always"-persists-to-disk assertion is covered by the core spy test, not an HTTP test (ProfileManager write path already unit-tested); images on `POST /v1/runs` deferred (chat/ask has them); memory/schedule **write** routes deferred until the Web UI needs them; `apps/web` itself is the next milestone — build against `docs/service-api.md`.

## 2026-07-01 — v0.34.0 — Telegram: approvals, file inbox/outbox, /think, ChatGPT reasoning

The in-service Telegram bot became genuinely useful — verified live (approvals tapped, a poem `.md` delivered as an attachment, a photo saved to the inbox).

- **Approval over Telegram** — agent tool approvals prompt with inline buttons (`Allow once` / `Trust folder` | `Always allow <kind>` / `Deny`) and the run waits for the tap; "always"/"trust" persist to the profile + session, no tap in 5min auto-denies. `respond()` gained an optional `approvalHandler`; the bridge loop dispatches turns **detached** so a mid-run approval's `callback_query` (arriving on a later `getUpdates`) can't deadlock the poller (one turn at a time via a busy flag).
- **File inbox/outbox** — photos/documents download to `~/.marifold/profiles/<profile>/inbox/` (with the path injected into the next turn); agent runs use `outbox/` as `cwd` (trusted → silent writes), and files left there are delivered via `sendDocument`/`sendPhoto` and moved to `outbox/sent/`. Multipart upload works through the proxy. Core: per-run `AgentRunOptions.trustedFolders` + `respond()` `cwd`/`trustedFolders`/`instructions`.
- **Fixes from live testing** — `WriteFileTool` checks trusted folders **before** the workspace so a trusted cwd (the outbox) is auto-approved not merely non-escalated (outbox writes stopped prompting); the agent is told its files are auto-delivered (stops "I can't send files" then delivering one); friendlier "run didn't complete" reply; file downloads retry 3×.
- **`/think` on|off** — per-chat, threaded through `respond()` to chat (`runtime.stream`) and agent (`AgentRunOptions.think`); warns when the provider won't honor it.
- **ChatGPT reasoning** — `chatgpt` is now think-capable; the Codex-backend request translates `think=true` → `reasoning: {effort:'high'}` (raw `think` stripped), **only when on** so the default request is byte-identical to the working flow.
- Verified: core 199 (+ approval routing, inbox/outbox integration, trusted-as-cwd, `/think`, reasoning translation), tui 43, service 4, cli 4 — all pass; 4 packages typecheck + build clean. Live over Telegram end-to-end.
- **Open:** vision (the bot saves images but can't *see* their contents — needs multimodal image input); one live check that the Codex backend accepts the `reasoning` param on the chosen model.

## 2026-06-30 — v0.33.0 — Telegram bridge (live, in-service) + edit-aware channel setup

The bridge deferred in v0.31.0 is live: a Telegram bot running **inside `marifold service`** replies through a profile's model — verified end-to-end (message from a phone → reply) behind a proxy.

- **`TelegramBridge`** (`core/channels/TelegramBridge.ts`) — long-poll `getUpdates` → allowlist check → `respond()` under the configured profile (unattended; the profile's permissions govern) → `sendMessage`. Per-chat mode with `/agent` `/chat` `/new` `/help`, 4096-char chunking, **proxy-aware** (Telegram is blocked in CN), and it never crashes the service (poll errors → log + backoff).
- **`runtime.createTelegramBridge()`** mirrors `createScheduler`; `createMarifoldService` starts/stops it alongside the scheduler so **one `marifold service` powers HTTP + schedules + Telegram** (and the future Web/desktop/mobile clients). `marifold service` prints `Telegram bridge active (profile X)`.
- **`channel telegram setup` is now edit-aware:** re-run to change a single field — profile preselects the current one (else `default`, the init-created profile); token/allowlist/mode keep on an empty Enter. Fixed a stdin-handoff bug where the eagerly-created readline interface swallowed the input meant for the allowlist prompt (it returned EOF immediately).
- Verified: core **193** (+7 bridge routing tests: allowlist filter, command routing, `/agent` switch, denied-tool note, chunking), service 4, cli 4 — all pass; 4 packages typecheck + build clean. Live over Telegram: `/start`, a chat reply, and a model Q&A.
- **Next:** per-chat concurrency hardening (`busy_timeout`) only if it grows; Slack/other channels reuse the same `respond()` seam.

## 2026-06-30 — v0.32.0 — ChatGPT subscription provider (Codex backend) + proxy plumbing

ChatGPT sign-in now works on a **ChatGPT plan** (no platform org, no API key) by talking to the **Codex backend** the way the Codex CLI does — verified live end-to-end behind a proxy (OAuth → streamed reply with token usage).

- **Subscription mode, not api-key exchange.** A ChatGPT-plan id_token carries no `organization_id`, so the old `requested_token=openai-api-key` exchange always 401'd (`Invalid ID token: missing organization_id`). Replaced it: the OAuth **access token** is the credential, and `chatgpt_account_id` is decoded from the id_token (`core/util/idToken.ts`) and sent as the `chatgpt-account-id` header.
- **Transport.** `chatgpt` provider → `https://chatgpt.com/backend-api/codex` (was `api.openai.com`), always the Responses API, with headers `chatgpt-account-id`, `originator: codex_cli_rs`, `OpenAI-Beta: responses=experimental`, `session_id`, plus `store:false`. The backend is **SSE-only** (`"Stream must be set to true"`), so the non-streaming `complete()` path drives the stream and accumulates. `knownModels` → `gpt-5.5`, `gpt-5.3-codex`, `gpt-5.4-mini` (unversioned `gpt-5`/`gpt-5-codex` are sunsetting); model listing skips the nonexistent `/models` probe.
- **Storage + refresh.** New `account_id` provider field (schema/loader/manager/runtime); refresh returns the access token directly (no exchange) and re-derives `accountId`.
- **Proxy plumbing (prerequisite from China).** Node's `fetch` ignores `HTTPS_PROXY`; wired undici `ProxyAgent` into the ChatGPT OAuth/refresh, Copilot/ChatGPT model calls, and search backends (`core/util/proxy.ts`). Fixed a `??`→`||` empty-string bug (some tools set `HTTPS_PROXY=""` + lowercase `https_proxy`). Added `undici` as a core dep.
- **Sign-in robustness.** Force-close the local OAuth callback's keep-alive sockets (`server.closeAllConnections()`) so sign-in no longer hangs after the token exchange; token-exchange timeout 20s→60s for slow proxies.
- Verified: core 186 (+ id_token account-id extraction, Codex-backend URL/headers/`store:false`/`stream:true`, proxy empty-string regression), tui 43, cli 4 — all pass; 4 packages typecheck + build clean. Live: ChatGPT Plus reply through the Codex backend with token usage.
- **Caveat:** unofficial, gray-area path (same fragility Codex/OpenClaw carry) — OpenAI can change it anytime, and Codex-account model names churn.

## 2026-06-30 — v0.31.0 — Telegram channel: pre-bridge foundation (prep only)

**Prep only — there is no running Telegram bridge yet.** This builds everything that *isn't* Telegram-network-specific so the actual bot (a long-poll loop) becomes a thin shim. Decisions for v1: **unattended** approvals (bot honors the profile's permissions + trusted folders; `ask`→deny — no approval-over-Telegram) and **single-user** (defer concurrency hardening).

- **`respond()`** (`packages/core/src/channels/respond.ts`) — the reusable, channel-agnostic "run one turn → reply" helper any bridge calls. `chat` accumulates `runtime.stream` chunks; `agent` runs `createAgentRunner(profile)` with **no `approvalHandler`** (unattended). Returns `{ text, ok, denied }`: `denied` names tools it couldn't run; **`ok` flags a non-completed agent run** so a channel never sends a silent/empty reply on a failed run.
- **`[channel.telegram]` config surface** — `ConfigSchema` (`enabled`/`botTokenEnv`/`botToken`/`allowlist`/`profile`/`defaultMode`; token follows the provider secret pattern, `botTokenEnv` preferred), parsed in `ConfigLoader`, serialized in `ConfigManager`.
- **`marifold channel telegram setup`** — interactive: bot token (SecretPrompt) + allowlist + profile picker + default mode → writes the config.
- **`marifold doctor`** — a **Channel (telegram)** readiness section: token resolvable, allowlist non-empty, linked profile exists → ✓ ready / ✗ not ready.
- Verified: core 178 (+ `respond` chat/agent/denied/failed-run, `[channel.telegram]` parse + bad-`default_mode` reject), tui 43, service 4, cli 4 — all pass; 4 packages typecheck + build clean. Doctor channel section exercised live (token unset→not-ready, set→ready). No behavior change to existing flows.
- **Next:** the bridge itself — `marifold channel telegram` (long-poll `getUpdates` → allowlist → `respond()` → `sendMessage`, per-chat `/chat`·`/agent`, `sessionId = "tg-<chat_id>"`). Deferred: `busy_timeout` on priest's session-write path (only if concurrency grows), approval-over-Telegram. Plus your manual @BotFather bot + a dedicated profile.

## 2026-06-29 — v0.30.0 — Per-profile permissions + trusted folders

Groundwork for the upcoming Telegram/messaging channel (a remote bot honours *its profile's* permissions). Two ideas, one prompt — no per-folder permission matrix.

- **Per-profile `[agent]`.** `profile.toml` can override the whole `[agent]` table (approval kinds, `trusted_folders`, `max_iterations`, `tool_mode`), merged `default < global < profile`. So a `computer_helper` profile can `agent.approval.shell = "allow"` while a `writing_helper` (weak model) stays restricted. A shared `parsePartialAgentConfig` validates both the global `[agent]` and the profile form; `resolveAgentConfigForProfile` + `createAgentRunner(profile)` thread the run's profile through (chat tools + scheduled runs included).
- **Trusted folders.** `agent.trusted_folders` is a flat allowlist of folders (outside the workspace) where file writes are allowed without prompting. `WriteFileTool.assessRisk` returns non-escalated + `trusted` there, and `AgentRunner` auto-approves it **before** the unattended-deny — so a scheduled profile can write outside the project (e.g. a daily blog to `~/my_docs/blog`). `ProfileManager.addTrustedFolder` persists (array upsert) and **refuses sensitive roots** (`~`, `/`, `~/.ssh`, `~/.marifold`). New `/trust-folder <path>` command.
- **Simplified approval prompt: Allow once / Trust / Deny.** "Trust" persists to the **active profile** — allow-always for the kind, or (for an out-of-workspace write) the folder into `trusted_folders`. **Enter = allow once** (safe default; never persists/trusts on a stray key). An in-session layer (`sessionGrants` + `sessionTrustedFolders`) makes the *current* run stop asking, since the run's baked config can't see the new on-disk grant. `/permissions` now shows the per-profile resolved approval + trusted folders.
- **Docs:** README `[agent]` section + `profile.toml` properties table updated (per-profile override, `trusted_folders`, the new prompt).
- Verified: core 173 (+ per-profile parse/merge incl. trusted-folder union, `assessRisk` trusted, `addTrustedFolder` round-trip + sensitive-root refusal, and the **unattended trusted-write executes end-to-end** — the blog case), tui 43 (modal keys + contextual trust label), service 4, cli 4 — all pass; 4 packages typecheck + build clean.
- **Residual:** trust granularity is the immediate parent dir (`/trust-folder <broader>` to widen); `isInsideAny` uses `path.relative` (not realpath), matching the pre-existing workspace check; the within-run "Trust → stop asking" *feel* and real keypress→trust path are TTY-staged (their inputs are unit-tested).

## 2026-06-28 — v0.29.0 — Session-DB doctor + small UX (/retry, picker cap, per-profile think)

- **`marifold doctor` (new CLI command).** Reports the active provider/model config and runs a **read-only session-DB integrity check** (`SessionResolver.checkIntegrity` → `runtime.checkSessionDb`). It lives on the CLI rather than the TUI `/doctor` on purpose: when the session DB is corrupt the TUI can't even start (`listSessions` throws at launch), so the diagnostic must be reachable from a command that never opens the store eagerly. Never throws; reports OK (with session/turn counts), CORRUPT (with the integrity error), or "none yet".
- **Session-DB hardening (marifold connections).** `SessionResolver` now opens through a helper applying `journal_mode=WAL` + `synchronous=NORMAL` + `busy_timeout=5000`. **Honest scope:** priest's `SQLiteSessionStore` *already* sets WAL on the main write path, so WAL here is consistency, not the corruption fix — the real adds are `busy_timeout` (marifold ops wait under lock contention instead of erroring) and `synchronous=NORMAL`. The corruption incident that prompted this was already a WAL DB, so the likely cause was concurrent access / I/O, not missing journaling. Highest-leverage remaining hardening is `busy_timeout` on **priest's** write connection (deferred — priest change). Guided `marifold session repair` (backup-first recovery) is the planned next step.
- **`/retry` (alias `/regenerate`).** Re-runs the last plain-text message through the current profile/model/mode — one-keystroke model A/B (switch with `/model`, then `/retry`). Captures the prompt in a ref inside `startTextRun`, not by scanning the transcript, so it can never replay a `/command` or `$skill` echo. Appends a new turn.
- **`SelectList` viewport cap.** Windowed list capped at 12 rows so a long list always windows (with the `↑/↓` counter) and stays on-screen even on very tall terminals — same class of overflow the CLI model picker had. Applies to all overlays.
- **Per-profile `think` default.** `profile.toml` gains `think`; precedence `request > profile > default.think` (off). Unset profiles stay off — no edits to existing profiles. The generated `profile.toml` template now lists **every** option (commented, with defaults), shared by `profile create` and `marifold init`.
- Verified: core 165 (+SessionResolver integrity/WAL, profile `think` parse + precedence), tui 43 (+/retry), service 4, cli 4 — all pass; 4 packages typecheck + build clean. `marifold doctor` exercised live (healthy DB, missing DB, garbage file). TTY-only paths (real `/retry` feel, picker on a tall terminal) staged.

## 2026-06-27 — v0.28.2 — Model-picker viewport, cached-on-server label, priest 2.6.1

- **`marifold model add` picker no longer overflows.** `selectTerminalOption` (`packages/cli`) rendered every option as its own line with no viewport, so a 50+ model list overflowed the terminal and the cursor-up redraw couldn't reach scrolled-off rows — the list pinned to the bottom and the selection cursor scrolled above the top edge. Now it renders a **windowed viewport** centered on the selection with a constant block height (`<= terminal rows`) and a `↑ N more / ↓ M more` hint, plus a **width clip** so long model names can't wrap and re-desync the cursor-up math. New `TerminalSelect` tests (height cap, selection-stays-in-window, short-list full render, width clip). The in-app TUI `SelectList` was left as-is (its windowing only disengages when the full list also fits).
- **Run-summary cached tokens now read `cached on server`.** `cachedInputTokens` is the provider's server-side prompt cache (e.g. DashScope), not the local session store; the bare `cached` was ambiguous.
- **`@priest-ai/core` → npm `^2.6.1`.** Dropped the temporary local link now that 2.6.1 is published. 2.6.1 makes OpenAI-compatible **streaming** requests opt into token usage (`stream_options.include_usage`), so models like `deepseek-v4-flash` on bailian now report cost/context instead of `ctx –/16K`. `minimumReleaseAgeExclude` bumped to 2.6.1.
- Verified: resolves from npm (`@priest-ai+core@2.6.1`, published dist carries the fix); typecheck + build clean; core 159, tui 42, cli 4 pass. CLI picker's real-TTY cursor path covered at the unit level only.

## 2026-06-27 — v0.28.1 — Chat-mode cancel actually aborts the in-flight request

- **ESC/`/stop` in chat mode didn't stop generation.** `runChat` never created an `AbortController`, so `MarifoldRuntime.stream()` got no signal and the provider's streaming `fetch` ran to completion; `abortRef` was only set in agent mode, so `stop()`'s `abort()` was a no-op in chat; the lone `cancelChatRef` break only fired at the *next* chunk boundary, after the await. Net effect: "Cancelling…" showed but the model kept running "for a while" — exactly the reported symptom.
- **Fix:** `MarifoldRunRequest` gains `signal?: AbortSignal`, forwarded to `engine.streamEvents(..., { signal })`; the OpenAI-compat/Ollama providers already wire that signal into the streaming body read, so an abort tears down the connection immediately. `runChat` now owns an `AbortController` (sets/clears `abortRef`, suppresses the spurious error toast on abort). Unified both modes on `controller.signal.aborted` and removed the redundant `cancelChatRef`.
- **UX:** on cancel the lingering "Cancelling…" is replaced by a terminal **"Cancelled."** notice (chat *and* agent), so a cancel is visibly resolved.
- Verified: core 159 (+1: runtime forwards the run signal to the provider so a cancel aborts the in-flight stream), tui 42 — all pass; 4 packages typecheck + build clean. TTY keypath not runnable here; covered at the runtime level.

## 2026-06-25 — v0.28.0 — Per-profile `session_context_turns` (recent-turn window)

- **New `session_context_turns` knob** (`profile.toml`, with an optional global `[default]` fallback): a hard cap on how many recent session turns the model sees per turn. `"all"`/absent = no cap (default, fully backward compatible), `N` = last N turns, `0` = none. Older turns stay on disk; only the per-turn request is bounded. Built on **priest `@priest-ai/core@2.6.0`**'s new `PriestConfig.sessionContextTurns` (ContextBuilder windows the replay and snaps an odd window down to a user turn so it never opens on an orphan assistant message — DashScope rejects that).
- **Uniform across modes.** Chat uses priest's windowed replay; **non-lean agent** runs apply the same cap to the bounded cross-objective history (`AgentRunner` slices `loadRecentTurns` to the last N). Lean `$skill` runs stay stateless. So the knob means the same thing whether you're in chat or agent.
- **Plumbing:** `ProfileResolver` parses `session_context_turns` (`"all"`→undefined | int ≥ 0); threaded through `MarifoldResolvedSettings` → `toPriestConfig`; global default in `ConfigSchema`/`Loader`/`Manager`; commented hint in the generated `config.toml`. Dep swapped to npm `@priest-ai/core@^2.6.0` (local link removed; `minimumReleaseAgeExclude` → 2.6.0).
- **Docs:** README `## Config` gains a full `profile.toml` properties table (provider/model/memories/mode/max_context_tokens/session_context_turns) plus the inheritable `[default]` context keys.
- **Measured live (x-runner, bailian/qwen3.6-plus):** input fell from ~30K (106%) to ~5.6K (35%) with `session_context_turns = 5`. (Output cost is separate — `/think off` cut a reasoning run from 87s/10.3K to 24s/7K; thinking is not governed by this knob.)
- Verified: core 158 (+4: turn-window parse/all/0/invalid, runtime windowed replay, agent turn-cap), service 4, tui 42 — all pass against the published npm artifact; 4 packages build clean. Per-profile `think` offered as a follow-up, not included.

## 2026-06-25 — v0.27.0 — Bounded cross-objective agent memory + agent-cost trace

- **Agent mode was stateless across objectives.** The agent engine has no session store (to avoid persisting raw `Objective:`/tool framing), so a regular task saw only `system + objective` and couldn't reference a prior turn — "save the above prompt" silently saved the wrong content (the profile's system prompt). Now **non-lean** agent tasks get a **bounded window of the recent clean session pairs** (objective → answer, the ones `appendExchange` persists — never raw framing) injected as an `## Earlier in this conversation` context block, capped by the profile's `max_context_tokens` char budget. Deterministic window — no model call, no priest change. **Lean/skill runs stay stateless** (isolated, subagent-style), matching the chat=stateful / skill=isolated split. Verified live: "save the above prompt" now writes the actual prompt.
- **Tool-output cap keeps head + tail** (`capToolOutput`) so the end of a large read/shell output survives truncation; default 100K cap left unchanged (measurement showed no intra-run explosion in real use, so lowering it would only risk reliability).
- **Agent-cost trace** (opt-in: `MARIFOLD_AGENT_TRACE=1` → `~/.marifold/agent-trace.jsonl`): per-iteration input tokens, cumulative loop size, and per-tool-result sizes. Off by default, file-based, never throws. The measurement it enabled confirmed agent loops don't explode for this workload (tool results are tiny confirmations) → eviction not needed; kept as a diagnostic for future tuning.
- Verified: core 153 (+7: history window, non-lean injection, lean-stays-stateless, head+tail cap), service 4, tui 42 — all pass; 4 packages build clean. projnavi manifest refreshed.

## 2026-06-25 — v0.26.0 — Conversation context compaction (chat) + context-budget UI

- **Bounds chat token cost.** Sessions replayed full history every turn (linear per turn, quadratic per session). Now on `@priest-ai/core@2.5.0`, which folds older turns into a running summary once a turn's input exceeds ~80% of a token budget — non-destructive (raw turns kept; summary in session metadata). Verified live: x-runner chat dropped ~33K → ~4K tokens.
- **Config:** `default.max_context_tokens` (+ `compaction_keep_turns`) and per-profile `max_context_tokens`, with a session-scoped run override. New workspaces ship `max_context_tokens = 16000`; profiles inherit it (override per-profile or globally). 16K chosen from measured turn density — ~10 turns between compactions, no thrash.
- **TUI:** footer context gauge (`ctx 62% · 9.9K/16K`), cached-input-token figure in the run summary, `/context-window` (status / `set N` / `set N default` / `set off`; `ctx` alias) and `/compact` (manual fold). Auto-compaction's summary call is cancellable via the run's abort signal.
- **Runtime:** `compactSession`, `setProfileMaxContextTokens`, cached-token usage propagation through `AgentUsage`/`sumUsage`.
- Swapped `@priest-ai/core` `^2.4.0` → `^2.5.0` (published).
- **Scope: chat.** The agent *session* (clean objective→answer pairs) is also compactable, but the agent *intra-run loop* context (plan + tool outputs) is NOT bounded by this — separate next track. Footer gauge is chat-accurate, rough in agent mode (sums input across a run's internal calls).
- Verified: core 146, tui 42, service 4 — all pass; all 4 packages build/typecheck green. DashScope/bailian returns no `cached_tokens`, so no prefix caching to exploit (16K cost-safe is correct).

## 2026-06-24 — v0.25.1 — Refactor + test hardening (model pickers, App helpers, run-routing harness)

- **`commands/model.ts` slimmed 803 → 472 lines.** The interactive provider/model pickers (`resolveModelAddTarget` and its helpers, plus the OAuth credential prompts) moved into a shared `cli/src/input/ModelPicker.ts`; `init` now imports them from there instead of from the `model` command, removing a cross-command import. Behavior unchanged.
- **`App.tsx` pure helpers extracted** to `ui/appHelpers.ts` (`errorText`, `runSummary`, `copyToClipboard`, `unwrapPath`, `skillInvocation`); 971 → 916 lines. No closures, so fully covered by `tsc` + tests.
- **Run-routing test harness.** New `tests/AppRuns.test.tsx` fakes the runtime (via `ink-testing-library`) to cover App controller logic the suite never reached before: a plain message routing to chat vs agent, `/steps` arming a one-shot forced plan, and `/stop` aborting the in-flight run. Complements `app.test.tsx` (real runtime, code-only commands).
- DEVLOG ordering repaired: the v0.24.0 entry had floated above newer entries; restored to newest-first.
- Version 0.25.0 → 0.25.1 across all packages + CLI `.version`.
- Verified: core 142, service 4, tui 35 (+4 run-routing) — all pass; all 4 packages build/typecheck green. Internal-only (refactors + tests): no behavior or public-API change.
- **Open / deferred:** the `App.tsx` hook split (`useRuns`/`useSkills`) is now verifiable through the new harness rather than TTY-blocked — see the TODO refactor backlog.

## 2026-06-24 — v0.25.0 — Adaptive planning, `/steps`, and single-line tool rows

- **Adaptive planning by default.** The forced plan phase is now gated on `AgentRunOptions.forcePlan` (off by default), so a run no longer pays for a separate planning call on trivial/transform tasks — the model reasons inline. Measured: a `make-*` run on `bailian/qwen3.6-plus` is back to ~8k tokens / 28s (vs ~10.6k / 68s with the forced plan).
- **`/steps` — one-shot forced plan.** A deterministic command (no model call inside it — honors the `/command` rule) that arms a forced, planned **agent** turn for the **next** message, then auto-disarms; running it again toggles off; it survives intervening `/commands`; the input placeholder shows `planned · …` while armed. Works for plain messages and skills.
- **Single self-updating tool rows.** A tool result now folds onto its request row (matched by `callId`): `→ read_file …` becomes `← read_file: read N from …` in place — one line, path shown once — instead of two rows. (Reducer updates the row and bumps its id so the append-only `<Static>` repaints it.)
- Version 0.24.2 → 0.25.0 across all packages + CLI `.version`.
- Verified: core 142 (+1 adaptive-skip), tui 31 (+1 tool-fold), service 4 — all pass; all 4 packages build/typecheck green. Adaptive default measured live (no plan emitted, ~8k); `/steps` confirmed live (plan shown on the next turn).
- **Open / deferred:** model-driven `update_plan` tool (structured adaptive plan the model invokes itself); `[agent].plan = "always"` config for weak-model forcing; prefix caching of the stable system+skill prefix; and the visual tool-row fold still wants a real-TTY eyeball. Refactor backlog: extract run-orchestration/command-context from `App.tsx` (971 lines) and move the model pickers out of `commands/model.ts` (803) into a shared `cli/input` module.

## 2026-06-24 — v0.24.2 — Lean skill runs + drop the verify phase (token/latency cut)

- **Lean skill execution.** Skills now run with `AgentRunOptions.lean`: terse framing and an "emit only the final output" directive, so the model stops narrating plan/preamble/reasoning across the loop. Measured on `bailian/qwen3.6-plus`: a `make-*` run dropped from `10,969` → `8,218` tokens (output `3,503` → `1,471`) and `68s` → `28s`, with the produced prompt unchanged.
- **Verify phase removed (all agent runs).** It was a separate self-grading model call that was **non-actionable** (a failed grade never retried or fixed anything) and unreliable (models rubber-stamp themselves) — pure token overhead. Real checks belong in tools the agent runs in-loop, not a final self-assessment. Runs now complete after the loop produces a final answer.
- **Plan kept for every run, including skills.** A separate `make-*` family is just one kind of skill; others may be multi-step, so the (cheap) plan stays as insurance. Adaptive, model-driven planning (a plan/todo *tool* the model invokes only when needed, Claude/Codex-style) is noted as a future, model-tier-gated option — deferred because it depends on model judgment that weak local models lack.
- Version 0.24.1 → 0.24.2 across all packages + CLI `.version`.
- Verified: core 141, tui 30, service 4 — all pass (5 AgentRunner tests updated for the no-verify/plan-kept structure); all 4 packages build/typecheck green. Lean-run token/latency drop measured live.
- **Open**: with plan kept, a skill run sits ~10.6k again (the plan call adds ~2.8k); the next lever is adaptive planning (skip the plan call on trivial/transform skills) plus prefix caching + leaner skill specs.

## 2026-06-23 — v0.24.1 — Agent runs persist a clean session turn (fixes lost skill output)

- **Fix: agent-mode output was never saved.** `createAgentRunner` built the priest engine with no session store (`createEngine(provider, false)`), so priest's persistence guard (`session && this.sessionStore`) never fired — an agent run's final answer was dropped, and resuming a session showed nothing from it. Since skills now run agentically, their generated output vanished on `--resume`.
- **Clean single-turn persistence.** Rather than re-enabling priest's raw per-iteration writes (which stored the wrapped `Objective: …Use tools…` prompt *and* duplicate turns), the runner now persists exactly one tidy pair via new `SessionResolver.appendExchange`: the **user's actual invocation** (e.g. `$make-grok-imagine-prompt #photo1 …`, passed as `AgentRunOptions.userTurn`) and the **final answer**. Run mechanics (plan, tool calls, timing/tokens) stay in ephemeral task state, not the conversation — so resumed transcripts are clean.
- README refreshed from the stale v0.14.0 framing to current (TUI-first overview, interactive `init`, `--resume`, `provider add`, agentic skills, `marifold` as the command, `timeout_seconds` default 300).
- Version 0.24.0 → 0.24.1 across all packages + CLI `.version`.
- Verified: core 141, tui 30, service 4 — all pass; all 4 packages build/typecheck green. `SessionResolver.appendExchange` verified directly (one clean user/assistant pair, retrievable); full agent→resume path confirmed live by the user.

## 2026-06-23 — v0.24.0 — Onboarding: interactive init, clearer first-run errors

- **`marifold init` picks the model interactively.** On a TTY with no `--model`, after writing the base config it runs the same provider/model picker as `marifold model add`/`model default` (exported `resolveModelAddTarget`), sets the choice as the default, removes the bootstrap `ollama/gemma4:e4b` placeholder, and offers an optional DuckDuckGo web-search toggle. This fixes the first-run error when the hardcoded default model isn't installed. Back-compat preserved: `--model` or non-TTY (scripts/CI) stays fully non-interactive.
- **Clean init output.** `printInitResult` gained `{ showModel, showNextSteps }`; interactive runs suppress the misleading bootstrap `Provider:` line and the premature "Next steps", printing the *chosen* model and a "Run `marifold` to start." line after the picker instead.
- **Not-initialized hint.** Running `marifold` (the TUI) before `init` now prints `Marifold is not initialized yet. Run \`marifold init\` to get started.` and exits, instead of showing a pointless profile picker that can't resolve a provider/model (gated on `loadedConfig.foundConfig`).
- **Unknown commands no longer launch the TUI.** A stray/unknown subcommand (e.g. `marifold frobnicate`, or a typo like `marifold marifold model`) was falling through to the bare-launch default action and opening the TUI. The root action now rejects leftover operands with `unknown command '…'`; bare `marifold` (with/without root options) still launches the TUI.
- **Production-facing hints use the packaged `marifold` binary without a package-manager prefix.**
- Version 0.23.0 → 0.24.0 across all packages + CLI `.version`.
- Verified: core 141, tui 30, service 4 — all pass; all 4 packages build/typecheck green. Non-interactive `init` paths, unknown-command rejection, and bare-launch routing checked against the built CLI. The interactive picker itself needs a real TTY (confirmed live by the user).

## 2026-06-23 — v0.23.0 — Skills run as agentic tools (read their own bundled files)

- **Skills are now real agentic tools, like Codex/Claude Code.** Invoking a skill no longer drops the user's input or runs a doc-shaped prompt; the skill body is delivered as **authoritative instructions** (new `MarifoldRunRequest.instructions` → priest `PriestRequest.context`, injected at the top of the system prompt, in both `stream` and `ask`; `AgentRunner` merges them to the front of its agent context), and the user's typed input is the turn the model acts on.
- **Skill `mode` follows the session when undeclared.** `mode` is now optional in the schema (validator returns `undefined` when absent). `startSkillRun` runs `skill.mode ?? sessionMode`, so a skill invoked in an **agent** session runs **agentically** (with tools) instead of silently downgrading to chat. A skill still pins a mode by declaring `mode:`.
- **Agent skills read their own bundled files.** The run's instructions now tell the agent the skill's folder path, so it can `read_file` siblings like `vars.toml` (the `#name` fragment table) and resolve them itself — verified live: gpt-5.4-mini read `vars.toml`, expanded `#photo1`/`#camera1`, and produced a correct one-line Midjourney prompt. No deterministic expansion in marifold (a brief `SkillVars` experiment was reverted — chat-mode skills that need tools are the author's responsibility, not marifold's to crutch).
- Root cause this fixed: variable-less skills (no `{{user_input}}`) dropped the user's input entirely, and skills ignored the session mode — so the model got a 240-line spec with no input and (in chat) couldn't read `vars.toml`. Both are gone.
- Version 0.22.0 → 0.23.0 across all packages + CLI `.version`.
- Verified: core 141, tui 30, service 4 — all pass; all 4 packages build/typecheck green. End-to-end skill run confirmed live in agent mode (`vars.toml` read + expansion + verify).
- **Differences from Codex/Claude that remain (by design):** explicit `$name` invocation (no auto-trigger by description), a narrower/approval-gated tool surface (`shell_exec` is ask-gated), and full SKILL.md injected per run rather than progressive disclosure.

## 2026-06-23 — v0.22.0 — TUI input polish: edge-triggered history, aligned menus

- **Edge-triggered history (Claude Code style).** In a multi-line draft, ↑/↓ now move the cursor between lines and only recall/advance history at the **first/last visual line**. A new `cursorVisual()` maps the cursor to its wrapped line/column using the renderer's width; column is clamped to the target line (no desired-column memory yet). Single-line input is unchanged (its one line is both first and last).
- **Fix: completion menu trapped history.** A fully-typed command (e.g. `/chat`) showed a single, already-typed suggestion whose menu hijacked ↑/↓, so history couldn't be recalled. The menu now only captures ↑/↓ when *navigable* (more than one suggestion, or the sole suggestion isn't already fully typed); otherwise ↑/↓ fall through to history.
- **Aligned, single-line list rows.** Both the `$`/`/` completion menu (`InputBox`) and the `SelectList` (`/skills`, model/profile/session pickers) now pad the name into a fixed column (capped at 28, longer names clipped) and clip the hint to the remaining width, so descriptions line up and never wrap onto a stray second line. New `ui/text.ts` with `truncate`/`padTo`. `SelectList` selection switched from full-line green inverse to `›` + accent-bold with a dim hint, matching the menu.
- Version 0.21.0 → 0.22.0 across all packages + CLI `.version`.
- Verified: core 141, tui 30 (+2: mid-draft cursor movement, history recall through a fully-typed command), service 4 — all pass; all 4 packages build/typecheck green. Menu/list alignment confirmed via a render trace.
- **Note (not a bug):** the `make-*` image-prompt skills "acknowledge instead of execute" on small local models (gemma 4 e4b/12b). Diagnosis: these skills run in **chat** mode (default; no `mode:` declared) — not agent — and are authored as ~240-line agent-onboarding specs (`## Scope` "Multi-agent…", `## Design Basis`) that small models can't follow; they echo the doc and wait for input. Fix is skill-authoring (lean, input-anchored prompts) or pinning a capable model — no marifold change.

## 2026-06-22 — v0.21.0 — Session resume, provider add, and TUI/prompt polish

- **`marifold --resume [id]`.** Bare `--resume` continues the most recent session for the resolved profile; `--resume <id>` continues that specific session (an unknown id starts fresh with a clear message). Prior turns are **replayed into the transcript** — `createInitialState` seeds the history with the reducer's own `item_${seq}` id scheme and advances `seq` past it, and a "Resumed session …" notice marks the boundary. No `--session` flag (one verb-flag; the in-TUI `/session` picker still handles interactive selection).
- **`marifold provider add`.** Interactive registry-driven flow: pick a provider (arrow-key menu with a numbered fallback), enter the Server URL (default `http://127.0.0.1:11434` for Ollama — the remote-IP/Tailscale entry point), then it saves and pings the server for reachability. API providers capture only the env-var *name* (never the secret); OAuth stays in `model add`. Keeps one provider per registry name so model ids stay clean (`ollama/model`). `--base-url`/`--api-key-env` skip the prompts.
- **Esc handling in prompts.** `InteractivePrompt.readUserMessage` gained `onEscape: 'cancel' | 'back'` (wires a keypress listener + AbortController; arrow keys carry their own names, so only a bare Esc matches). `provider add` uses it as a wizard: Esc at a text prompt steps **back** to the provider picker (new `PromptBackError`), Esc at the picker or Ctrl+C cancels.
- **`/btw` disabled in chat mode.** `runChat` never reads the steering queue, so chat-mode `/btw` silently dropped text while reporting "Queued steering". `steer` now rejects it with `/btw (steering) only applies in agent mode.`
- **Fix: `/exit` hang.** Programmatic exit left framework-owned handles alive (stdin TTY + Ink-throttle Timeout + React-scheduler Immediate, confirmed via `getActiveResourcesInfo()`), so the process never drained. `runTui` now force-exits after terminal teardown — a documented backstop, since the residual handles aren't ours to cancel.
- **TUI:** submitted-prompt accent split into `DIM_ACCENT` (border + `>` marker) so it can be tuned apart from the header accent.
- **Config:** default `timeout_seconds` 120 → 300 (template) for slow local large models; for streaming Ollama chat this is effectively a connect/first-token budget, for non-streaming/agent calls a hard cap.
- Captured deferred design notes in `TODO.md`: consult-vs-transfer, "profiles as contacts" app model, per-profile memory invariant, and schema-typed linear agent pipelines (before group chat).
- Version 0.20.0 → 0.21.0 across all packages + CLI `.version`.
- Verified: core 141, tui 28 (+1 resume-seeding regression), service 4 — all pass; all 4 packages build/typecheck green. `provider add` validated against a temp config (remote unreachable, API env-only, real local Ollama "Reachable — 6 models").
- **Open**: the interactive Esc-back loop and the `/exit` force-exit need a real-TTY manual check (auto-tests can't drive raw keystrokes). `model add` text prompts don't yet share the Esc-back affordance.

## 2026-06-21 — v0.20.0 — Per-profile default mode + TUI vertical-rhythm polish

- **Per-profile default mode.** `profile.toml` gains `mode = "agent" | "chat"` (parsed + validated in `ProfileResolver`; rejects anything else). `agent` stays the global default — a profile with no `mode` launches in agent. `resolveSettings` now surfaces `mode`, `runTui` passes it as the initial mode, and switching profiles adopts the target profile's default mode (the switch notice shows it).
- **`/agent` & `/chat` gain a `default` form.** Bare `/agent`/`/chat` switch the **current session** only (unchanged); `/agent default` / `/chat default` additionally **persist** to the active profile's `profile.toml` via new `ProfileManager.setMode` (an `upsertMode` writer that preserves every other key, symmetric with the model-override writer) exposed as `runtime.setProfileMode`. Persisting to a profile with no on-disk directory (e.g. the pure built-in `default`) reports a clear error — consistent with the existing model-override constraint.
- **Fix: run-clock reset on resize.** `RunStatus` unmounts during a resize burst (`!resizing && running`), so its `useState(Date.now())` restarted the elapsed counter at 0 on remount. The start time is now anchored in `App` (a ref above the resize gate) and passed in as `startedAt`, so the counter — and the seeded activity verb — survive a resize.
- **Fix: spacing around the run-summary footer + unified vertical rhythm.** Introduced `topGap(kind, prevKind)`: one blank line separates adjacent transcript items of **different** kind, while a run of same-kind items (e.g. a tool-call stream) stays tight. Applied in both render paths (the `<Static>` map and the `Transcript` component); replaces the old per-kind margin rules and the short-lived `notice.spaced` flag. Result: user → plan → tools(tight) → response → verify → time/token each get one blank, and the live region is separated from the committed transcript by a single blank.
- **Fix: stale `<Static>` header on mode switch.** The header (which shows mode) is append-only, so a bare `/chat`/`/agent` flipped only the live `StatusLine`. `setMode`/`setDefaultMode` now `repaint()` (same mechanism as profile-switch/Ctrl+L) so the top and bottom stay in sync.
- Version 0.19.0 → 0.20.0 across all packages + CLI `.version`.
- Verified: core 141 (+3 profile-mode parse/validate/round-trip), tui 27 (+1 mode-command routing), service 4 — all pass; all 4 packages build/typecheck green.
- **Open**: persisting a default mode requires the profile to have a directory on disk (built-in `default` with no folder can't be written to) — acceptable and consistent with model overrides, but a future scaffold-on-write could smooth it.

## 2026-06-20 — v0.19.0 — Markdown skills (SKILL.md folders) + TUI fixes

- **Skills are now markdown, Claude Code style.** `marifold.skill.v0` is a `SKILL.md` with a YAML frontmatter block (name/description/mode/variables) + a prompt body — no more TOML (TOML stays for config and App UI layout). New `yaml` dep in core; `schema:` is optional; `mode` defaults to `chat` (safest for weak local models). `SkillValidator` parses frontmatter+body.
- **Folder storage with bundled files.** Skills live at `<scope>/<name>/SKILL.md`. `/install-skill` accepts a `.md` file (saved as `<name>/SKILL.md`) **or** a skill folder containing `SKILL.md`, which is copied whole via `fs.cpSync` — bundled files (e.g. `vars.toml`) travel, though marifold currently only reads `SKILL.md`. Converted `examples/skills` (echo.md, summarize-file.md, translate/SKILL.md).
- **Scope-aware skill management.** `SkillStore.list`/`remove` take an optional scope; `/skills` manages the **profile** layer, `/skills --global` the **global** layer (Del removes only the viewed layer, so a shadowed global copy is reachable). Title cross-references the other layer; empty-state shows install hints. `/install-skill [--global]` installs to the current profile by default. The `$name` menu still shows the merged runnable set.
- **TUI fixes uncovered by testing:**
  - **Transcript resets were silently broken in the inline layout** — `<Static>` is append-only, so `/new`, `/clear`, **profile switch**, and session resume cleared the state but not the screen (and the new notice never rendered). Now any item *removal* (vs append) forces a clean repaint (remount `<Static>` + clear). New app-level integration test covers the profile picker + direct form.
  - `/profile <name>` direct switch (in addition to the picker) with a clear `Switched to profile: … (new session)` confirmation; the App-level Ctrl+L `useInput` is now inactive while an overlay/modal owns input.
  - Skill turns echo the **full invocation** (`$translate korean 晚上好！`), not just `$name`; head-token coloring for `$skill`/`/command` in both the input and the transcript (args stay default white) via a per-character color map in `InputBox`; LaTeX-free temps already handled.
  - Path args (`/install-skill`, `/read`, `/image`) strip surrounding quotes/backticks.
- Version 0.18.0 → 0.19.0 across all packages + CLI `.version`.
- Verified: core 138, tui 26, service 4 — all pass; all 4 packages build/typecheck green. End-to-end (built runtime): markdown + folder skills install/list/scope/remove; bundled `vars.toml` copied for the real `make-gpt-image-prompt` skill.
- **Open**: resets use a full clear (`\x1b[2J\x1b[3J\x1b[H`), which also wipes scrollback — a soft clear could preserve the previous session above; deferred pending preference. A `vars.toml`/`#name` skill-runtime (so folder skills run as designed) is a future feature.

## 2026-06-20 — v0.18.0 — Pluggable web search (Firecrawl BYOK) + autonomous model search

- **Provider-pluggable search.** `[web_search]` gains `provider` (`duckduckgo`|`firecrawl`, default duckduckgo), `api_key_env`/`api_key` (BYOK — prefer the env var), and `scrape`. New `src/search/FirecrawlBackend.ts` (Firecrawl `/v2/search`, Bearer or keyless, optional markdown scrape, best-effort proxy via optional `undici`) and `src/search/createSearchBackend.ts` factory; `MarifoldRuntime` selects the backend by config. DuckDuckGo stays the keyless best-effort floor. Hardened `resolveWebSearchConfig` so an absent key never clobbers a default.
- **Autonomous search; `/search` removed.** The model decides when to search via the `web_search` tool (chat + agent) instead of a manual command — matching Claude Code/Codex. Dropped `/search` from the TUI (`commands.ts`/`App.tsx`) and CLI (`chat.ts`). `enabled` is now the master switch for both modes; configuring a provider turns it on.
- **Fix: the agent never had `web_search`.** `createDefaultToolRegistry` registered read/write/shell/delegate but not search, so agent mode couldn't search at all (the model correctly reported "no web_search tool"). Now registered when `enabled` and `network` approval isn't `deny` — the agent tool list is built dynamically from the registry, so it surfaces to the model. (Caught only after live testing; the plan wrongly assumed agent mode already had it.)
- **Fix: LaTeX math rendered as raw source.** Models emit `$\text{23.2}^\circ\text{C}$` for temperatures; the terminal can't render math, so `Markdown.tsx` now normalizes inline `$…$`/`\(…\)` spans that contain LaTeX commands to plain unicode (`23.2°C`, `×`, `±`, `→`), leaving plain currency like `$30` untouched.
- **CLI:** `marifold config search` (interactive provider/key/scrape + `--provider/--api-key-env/--scrape/--enable/--disable`); `marifold init` gains scripted `--search-provider`/`--search-api-key-env`.
- Version 0.17.0 → 0.18.0 across all packages + CLI `.version`.
- Verified: core 134 (+8 `SearchProviders.test.ts`), tui 25 (+1 markdown-math), service 4; all packages build/typecheck green. End-to-end: `config search`/`init` write the section; the agent autonomously searches (Firecrawl) and a weather query renders `27/21°C` and passes verification.
- **Open**: tier-1 **native** provider search (Anthropic/OpenAI server-side `web_search`) is a future *priest* capability (the `provider` enum leaves a `native` seam); not built here. Small local models (gemma4:e4b) reliably call `web_search` but often hedge instead of committing, so the verify phase blocks them — a stronger model (qwen3.5:9b/cloud) is needed for confident answers. No automated test for the agent-registry wiring (test infra builds runners from explicit tools); verified via build output + manual run.

## 2026-06-20 — v0.17.0 — Inline TUI with resize-clean rendering (reverses alt-screen)

- **Back to inline, deliberately.** Reverted v0.16.0's alternate-screen layout — it felt "too serious," took over the terminal, and cleared on launch. The TUI again renders inline: `<Static>` banner + transcript in native scrollback (scrollable, copyable, survives exit) + a small live composer. Removed the full-height frame, `src/core/transcriptWindow.ts`, the `PgUp`/`PgDn` windowing, and the on-exit reprint (redundant when history is already in scrollback).
- **The resize fix (the long-standing duplication), in two layers:** (1) `src/ui/useResizing.ts` — during a resize burst the live region collapses to a single `↔ resizing…` line (input stays mounted, typed text preserved, typing ignored), so Ink has nothing multi-line to mis-erase while the terminal reflows/scrolls scrollback; (2) a full clean repaint on resize-settle **and on Ctrl+L** — clear the screen and bump the `<Static>` key so Ink re-emits the whole transcript from the top, wiping any lines the terminal stranded mid-reflow.
- Grounded in Ink 7.0.5 source: its `resized` handler clears the live region only on width-*decrease* and never reflows committed `<Static>` scrollback (`renderInteractiveFrame`/`shouldClearTerminalForFrame`) — so app-level detection can't beat it, only collapse-then-repaint works. Confirmed the shipped Claude Code binary is **Ink + React + Yoga, Bun-compiled** — same engine, same constraints.
- **Strategy recorded:** evaluated rewriting the CLI in Rust (ratatui + priest-rs) to fix resize / ship a single binary — **rejected**. Keep one load-bearing priest implementation (priest-ts) so CLI + future WebUI + types stay unified; `bun build --compile` already yields a single native binary. Rich fixed-width chrome + inline + clean-resize is an impossible triangle, so the rich/robust UI is deferred to the macOS/iOS GUI (the real flagship).
- Version 0.16.0 → 0.17.0 across all packages + CLI `.version`.
- **Verified live by the user** (first time resize was real-TTY tested): clean shrink/enlarge, Ctrl+L refresh, long wrapped input surviving resize. Local: tui 24 tests + typecheck + build green.
- **Open**: the settle/Ctrl+L repaint uses a full clear, so the shell prompt line above marifold is cleared too (could soften to preserve scrollback). The header is still a `<Static>` border box that shatters mid-drag on shrink, but the settle-repaint cleans it; a plain-text header would avoid the transient. Auto-repaint-on-every-resize could be made Ctrl+L-only if it feels heavy.

## 2026-06-19 — v0.16.0 — Fullscreen TUI, agent session, in-transcript info

- **Alternate-screen layout** (`render(..., { alternateScreen: true })`): full-height frame — banner pinned top, transcript windowed in the middle, input/status pinned bottom — so terminal **resize redraws cleanly** (the inline `<Static>` reflow duplicated rows; the alt-screen is how vim/htop/Codex avoid it). New `src/core/transcriptWindow.ts` (explicit fit windowing, Ink's `overflow` clipping is unreliable) + `src/ui/useTerminalSize.ts`; `PgUp`/`PgDn` scroll history; on exit the conversation is reprinted to the normal buffer (commands excluded). Header has 1-col internal padding; status sits at the bottom row.
- Investigated the root cause in Ink 7 source: it clears the live region on width-decrease but can't track `<Static>` scrollback reflow — hence the duplication. Plan B (plain-text input rules vs Ink border box) didn't fix it; alt-screen did. Resize is unverified in the harness (no real TTY).
- **Agent session**: `AgentRunOptions.sessionId` threaded into the main loop turns (not plan/verify) as a priest session, so agent mode **remembers earlier turns**; chat and agent share one conversation session. `/status` shows a real session id. Test asserts the session lands on the loop turn only.
- **Info commands in the transcript**: `/status`, `/help`, `/permissions`, `/doctor` now print into the conversation (and stay) instead of a dismissable modal — labeled by the `/command` echo divider. Removed `InfoPanel`. Interactive pickers + approval stay overlays.
- Version 0.15.0 → 0.16.0 across all packages + CLI.
- Verified: core 126 + tui 24 tests, all packages build/typecheck green; behaviors via Ink frame dumps.
- **Open**: alt-screen clears on launch / restores on exit (vim/htop/Codex behavior; user is weighing an inline↔alt-screen hybrid — Ink can't toggle `alternateScreen` live, so that needs lifting state out + remount). Agent session stores the verbose loop prompt as its turn (functional, could persist a clean objective instead).

## 2026-06-19 — v0.15.0 — TUI design polish (inline layout, completion, markdown, usage)

- Visual redesign to the TUIStudio spec: `#EAA221` accent, three-row header banner, `>` prompt, image-drop tokens, and a thinking/run line. New `src/ui/theme.ts`, `Markdown.tsx`, `RunStatus.tsx`, `src/core/displayPaths.ts` (tilde-compress).
- **Inline layout** (Claude-style): banner + transcript render through Ink `<Static>` into native scrollback (persists after exit); run line, input, and status pin below. Submitted input is a turn divider with top/bottom accent rules — plain `>` message, violet `/command`, cyan `$skill` echoes.
- **Input** (`InputBox`): live completion menu for `/commands` and `$skills` (names + descriptions, ↑/↓/Tab/Enter/Esc); image drops → green `[image #n]` tokens (per-message indices) via **bracketed paste** (`ESC[?2004h`) so fragmented/escaped drops coalesce; static block cursor; Ctrl+J / Ctrl-Enter (modifyOtherKeys + CSI-u) / Shift/Alt-Enter newlines; Ctrl+K, Home/End; height bounded to `MAX_INPUT_ROWS` with explicit wrapping (caps the live frame so Ink erases cleanly on delete).
- **Markdown** rendering for assistant output (code fences, headings, lists, inline `code`/**bold**/*italic*).
- **Images in agent mode**: `AgentRunOptions.images` threaded into the first agent turn (priest already supports it); chat path unchanged. Verified end-to-end both modes (test: images on first turn only).
- **Token usage + time**: `runtime.stream` gains a non-breaking `onComplete` callback; `AgentRunner` tallies usage across plan/loop/verify via an engine wrapper into the `done` event's new `AgentUsage`. End-of-run line shows `Task completed. (9.1s, 919 tokens)` — cost only when a provider reports it (local shows tokens). New `UsageInfo`/`AgentUsage` core exports.
- New commands: `/status` (profile, mode, model, thinking, session, turns) and `/copy` (last response's original un-wrapped text via `pbcopy`/`clip`/`xclip`). Overlays recolored to the marifold accent.
- Version 0.14.0 → 0.15.0 across all five packages + CLI `.version`.
- Verified: core 125 tests, TUI 24, all packages `pnpm build`/`typecheck` green; behaviors confirmed via Ink frame dumps.
- **Open**: line-duplication on terminal **resize** persists in inline mode — Ink clears its live region on shrink but can't track the `<Static>` scrollback reflow (header in `<Static>` is unaffected; input rules duplicate). Ink 7 exposes `alternateScreen` (the categorical Codex/vim fix) but it clears on exit. **Plan B next**: keep inline, rework the full-width input border rules (prime reflow suspect) before considering alt-screen. Resize is unverified in the harness (no real TTY).

## 2026-06-13 — v0.14.0 — TUI (the primary interactive entrypoint)

- New `packages/tui` (Ink 7 + React 19), an **ESM-only** package the CommonJS CLI loads via a dynamic `import()` through a `new Function('s','return import(s)')` escape hatch so `tsc` does not downlevel it into a `require()` (which would throw `ERR_REQUIRE_ESM`). Verified the emit contains no `require("@marifold/tui")` and the import resolves at runtime.
- Bare `marifold` (+ root `--profile`) launches the TUI; added `program.enablePositionalOptions()` so the root `--profile` coexists with `model default --profile` (the 116-check command-test passes again). Non-TTY launch prints a hint instead of starting Ink.
- Thin-components / fat-testable-core split: pure `inputGrammar`, `eventView`, `appState` reducer, `commands`, `skills` under `src/core/`; Ink components under `src/ui/` (Header, Transcript, InputBox, ApprovalModal, SelectList, InfoPanel, StatusLine, App).
- Agent-first: renders `AgentRunner.run`→`AgentEvent` and `runtime.stream`; approval modal resolves the TUI `ApprovalHandler` promise with allow-once / session-grant / persist-to-config / deny; escalated calls always prompt; `/permissions` view.
- `/btw` steering: new optional `AgentRunOptions.steering` drain hook in `AgentRunner` surfaces queued guidance to the model via `userContext` between iterations — the one core change, covered by a scripted-engine test; event contract unchanged.
- `marifold.skill.v0` primitive: new `packages/core/src/skill` (schema + validator + templater + store), `[paths].skills_dir` wired through config/init, runtime skill methods, `$name` run path with inline variable prompting, `/skills` manage + `/install-skill`, and two bundled examples in `examples/skills/`.
- Input/layout: `InputBox` does cursor editing (left/right, insert-at-cursor, backspace handling the macOS DEL 0x7f, control-char filtering) inside a rounded border (Claude-Code style); transcript history renders through Ink `<Static>` (native scrollback) so the marifold bar + input + status line stay pinned at the bottom.
- Polish round (post-review): (1) `AgentRunner` plan/loop/verify prompts now steer the model away from gratuitous tool use — conversational objectives answer directly instead of grabbing `write_file` (the "hello → write_file" wart); (2) input history (Up/Down); (3) multi-line input via trailing-`\` continuation; (4) readline keys (Ctrl+A/E/U/W); (5) double-Ctrl+C to exit (single press cancels a run); (6) animated braille thinking spinner (no dep); (7) approval modal previews the tool input (file content / shell command) before you approve; (8) `/session` resume renders past turns; (9) `/install-skill` accepts a URL; (10) Tab completion for `/commands` and `$skills`; (11) launch-time profile picker when no default resolves.
- Tests: core 123 pass (added 14 skill + 1 steering); TUI 23 pass (12 pure-core/component + InputBox history/backspace/multiline/Tab + approval-preview + App mount/mode-switch smoke); service 4 pass; command-test 116 pass. Full `pnpm build`/`typecheck` green across all four packages.
- Open: live token usage not shown (no usage event on the agent stream yet); markdown rendering of replies is deferred pending the UI-design decision; interactive Ollama smoke is the remaining manual gap.

## 2026-06-13 — tooling — adopt projnavi navigation layer

- Added a `.projnavi/` navigation layer (project/module/flow notes, glossary, 14 evidence-backed claims) and the Claude Code skill at `.claude/skills/projnavi/SKILL.md`. Notes are pointer-style — they defer to `docs/architecture.md`/`AGENTS.md` rather than restating them.
- Added a thin repo `CLAUDE.md` (loads every turn): authoritative-doc pointers + a proactive policy to run `projnavi guide "<task>"` before broad work, with a bounded-upkeep rule (refresh `.projnavi` at release boundaries, not continuously).
- Benchmarked a cross-layer task ("add an http_fetch tool + network approval + CLI render"): projnavi = 1 command / ~870 tokens vs cold full-file orientation ~11.8k tokens (~93% less) or careful targeted reads ~3.6k (~75% less), plus a correctness boost (the flow note enumerates the config-render and test steps a grep pass can miss).
- Also removed a stray `~/tempfiles/greeting.txt` accidentally tracked in v0.13.1.

Open: claim line-ranges drift as files change; `projnavi verify` catches hash drift but re-onboard is manual. Ranking quality depends on claim granularity (keep claims narrow).

## 2026-06-12 — v0.13.1 — pnpm v11 migration and agent path fixes

- Migrated off the removed `pnpm` package.json field (settings live in `pnpm-workspace.yaml` since pnpm v11); dropped the obsolete `@priest-ai/core` override now that 2.4.0 is published, and moved `croner` from the workspace root into `packages/core` where it belongs.
- File tools (`read_file`/`write_file`) and CLI attachments (`/read`, `/image`, `ask --image`) now expand `~` to the home directory; the workspace-jail check assesses the expanded path.
- Agent context now states the working directory and `~` semantics, so models stop guessing locations.
- Verification prompt judges outcome only (not style/approach) — small models like gemma4:e4b no longer mark achieved objectives as `blocked`.
- Verified live: the previously failing "count .md files in ~/dir" objective now completes with correct output; agent-eval passes 3/3 on gemma4:e4b.

Note: when passing objectives on the command line, use single quotes — double quotes let the shell eat backticks via command substitution before marifold ever sees the text.

## 2026-06-12 — v0.13.0 — pre-TUI foundation complete

One combined release spanning three milestones (developed with Claude Code; previously Codex):

- **v0.11.0 agent loop:** `packages/core/src/agent` — AgentRunner (plan → tool loop → verification → summary over TaskStore), renderer-agnostic `AgentEvent` stream (the TUI's future render contract), approval policy (`[agent]`/`[agent.approval]`), tools (`read_file`, `write_file` with workspace jail, `shell_exec`, `ask_profile` delegation), control-block fallback for models without native tools, `marifold agent` command, `scripts/agent-eval.mjs`.
- **v0.12.0 chat parity:** `/search` (pluggable `SearchBackend`, DuckDuckGo default with `[web_search].proxy` support), model-initiated `web_search`/`read_file` chat tools behind `[web_search].enabled`, `/read`, `/image` + `ask --image`, service base64 images, ChatGPT OAuth token refresh with rotation.
- **Early App spec:** added the original declarative App schema and validator as a spec-only foundation; the unreleased format was later replaced by `marifold.app.v0`.
- **v0.13.0 scheduling:** `ScheduleStore` + minute-resolution `Scheduler` hosted in `marifold service`, `marifold schedule` commands, unattended approval (`ask`→deny, `[agent.unattended]` overrides), `/v1/schedules`, `lastResultSeen` flag.
- **SDK:** `@priest-ai/core` 2.4.0 (tool calling, `runWithTools`, `streamEvents`, AbortSignal, images) — spec synced to `priest` and implementations synced to Python/dotnet/rs/Swift SDKs the same day.

Verified: 111 marifold tests, 116 CLI smoke checks, live agent evals against Ollama qwen3.5:9b (native) and gemma4:e4b (auto), live `* * * * *` schedule firing inside `marifold service`.

Open: npm publish of `@priest-ai/core` 2.4.0 + removal of the workspace `link:` override; DuckDuckGo scraping is anomaly-blocked on some networks (proxy config exists; backend is pluggable); terminal image paste and agent-run service routes deferred to the TUI milestone.

Next: the `marifold` TUI (profile-centric home screen rendering the `AgentEvent` stream), then Web UI, then Apple clients.
