import { parseSudoResponse } from '../agent/SudoCredentials';
import type { RuntimeEnvironment } from '../runtime/RuntimeEnvironment';
import type { AgentRunOptions } from '../agent/AgentRunner';
import type { WorkspaceExecutionContext } from '@marifold/workspace-protocol';
import * as crypto from 'crypto';
import type { ImageInput } from '@priest-ai/core';
import type { AgentEvent, AgentUsage } from '../agent/AgentEvents';
import type { AgentRunner } from '../agent/AgentRunner';
import { approvalSensitiveGrant, approvalTrustFolder, coveredByRunGrant, type ApprovalDecision, type ApprovalMode, type ApprovalRequest, type RunGrant, type ToolKind } from '../agent/ApprovalPolicy';
import { RUN_WORKSPACE_RETENTION_MS } from '../agent/RunWorkspace';
import type { RunFileInput } from '../agent/RunWorkspace';
import { resolveRunArtifact } from '../agent/RunArtifacts';
import type { ResolvedRunArtifact, RunArtifact } from '../agent/RunArtifacts';
import { isInsideAny } from '../agent/tools/WriteFileTool';
import { MarifoldError } from '../errors/MarifoldError';
import type { TaskStatus } from '../tasks/TaskStore';
import type { ProjectTurnPlan, ProjectTurnStart } from '../projects/ProjectTurns';
import { ProjectTurn, type RunProjectTurn } from './ProjectTurn';
import {
  normalizeUserInputSubmission,
  type UserInputRequest,
  type UserInputSubmission,
} from '../agent/UserInput';

const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_USER_INPUT_TIMEOUT_MS = 30 * 60 * 1000;
const DEFAULT_FINISHED_RUN_TTL_MS = RUN_WORKSPACE_RETENTION_MS;
const DEFAULT_MAX_ACTIVE_RUNS = 5;
const DEFAULT_MAX_BUFFERED_EVENTS = 10_000;
const MAX_RETAINED_FINISHED_RUNS = 50;

/** The narrow runtime slice the registry needs, so tests can fake it without a
 * full MarifoldRuntime. `MarifoldRuntime.createRunRegistry()` binds the real one. */
export interface RunRegistryRuntime {
  createAgentRunner(profile?: string, input?: RunStartInput): AgentRunner | Promise<AgentRunner>;
  setProfileAgentApproval(profile: string, kind: ToolKind, mode: ApprovalMode): void;
  addProfileTrustedFolder(profile: string, folder: string): string;
  setProfileSensitiveReadGrant(profile: string, grant: string, allowed: boolean): string;
  defaultProfile(): string;
  /** Commit a project turn and hold its session as its first run starts (see `projectTurnHooks`). */
  beginProjectTurn?(sessionId: string, plan: ProjectTurnPlan, options: { replaceUserTurnIndex?: number; sessionOwner?: string }): ProjectTurnStart;
  userTurnCount?(sessionId: string): number;
}

export interface RunJournal {
  load(): Array<{ record: RunRecord; events: SequencedEvent[] }>;
  save(record: RunRecord, event?: SequencedEvent): void;
  artifactRun?(runId: string): RunRecord | undefined;
  sessionArtifactRuns?(sessionId: string): RunRecord[];
}

export interface RunRegistryOptions {
  journal?: RunJournal;
  runtime: RunRegistryRuntime;
  /** How long an approval prompt waits for an answer before auto-denying.
   * Matches the Telegram bridge's five-minute window by default. */
  approvalTimeoutMs?: number;
  /** How long a clarification card may remain unanswered before the tool is
   * returned to the model as unavailable. */
  userInputTimeoutMs?: number;
  /** How long a finished run (and its event buffer) stays queryable for
   * late/reconnecting clients before eviction. */
  finishedRunTtlMs?: number;
  maxActiveRuns?: number;
  /** Per-run event buffer cap; oldest events drop first (clients can backfill
   * from the run's durable task record). */
  maxBufferedEvents?: number;
  log?: (message: string) => void;
}

/** What a client may pass when starting a run. Mirrors the AgentRunOptions
 * surface that is safe to accept over the service boundary. */
export interface RunStartInput {
  /** Client lease identity set by the service boundary, never from request JSON. */
  sessionOwner?: string;
  environment?: RuntimeEnvironment;
  /** Internal coordinator fields; the public request parser never accepts these. */
  registryRunId?: string;
  parentRunId?: string;
  /** Set by the authenticated service boundary, never trusted from request JSON. */
  execution?: WorkspaceExecutionContext;
  objective: string;
  profile?: string;
  provider?: string;
  model?: string;
  sessionId?: string;
  /** Display text persisted for the user turn when `objective` is an expanded
   * skill prompt. */
  userTurn?: string;
  /** Replace a persisted exchange instead of appending a new one. */
  replaceUserTurnIndex?: number;
  /** Internal: a later speaker of a project turn replies to this saved message. */
  replyToUserTurnIndex?: number;
  /** Internal, set by the service boundary: the profiles answering a project message. */
  projectTurn?: ProjectTurnPlan;
  /** Internal: the project a speaker's run belongs to, for its asset tools. */
  projectId?: string;
  /** Library artifacts the user picked in the composer (`@[` chips), by id. */
  artifactIds?: string[];
  deep?: boolean;
  /** Staged for lazy inspect_attachment access during the agent run. */
  images?: ImageInput[];
  /** Preserve attached images' original encoded bytes for this run. */
  originalImages?: boolean;
  /** Binary files staged read-only inside this run's isolated input folder. */
  files?: RunFileInput[];
  instructions?: string[];
  toolMode?: AgentRunOptions['toolMode'];
  maxIterations?: number;
  forcePlan?: boolean;
  lean?: boolean;
  /** Working folder: absolute, or `~/…` resolved on the execution device. */
  cwd?: string;
  /** Session-only trusted folders (`/add-dir`), validated `~/…` entries. */
  trustedFolders?: string[];
  /** Session-scoped context budget (`/context-window set N`; 0 = off). */
  maxContextTokens?: number;
}

/** Snapshot view of a run for list/get responses. `status` is the TaskStatus
 * verbatim — `running` until the terminal `done` event lands. */
export interface RunRecord {
  parentRunId?: string;
  execution?: WorkspaceExecutionContext;
  id: string;
  objective: string;
  profile: string;
  status: TaskStatus;
  taskId?: string;
  sessionId?: string;
  createdAt: string;
  finishedAt?: string;
  summary?: string;
  usage?: AgentUsage;
  /** Generated files for this run. Absent on records from pre-artifact services. */
  artifacts?: RunArtifact[];
  /** Set when this run is one profile's answer in a project turn. */
  projectTurn?: RunProjectTurn;
  /** Sequence number of the newest buffered event (0 = none yet). */
  eventCount: number;
  pendingApprovals: ApprovalRequest[];
  pendingUserInputs: UserInputRequest[];
}

export interface SequencedEvent {
  seq: number;
  event: AgentEvent;
}

/** `run` approves the request's folder for the rest of this run only. */
export type RunApprovalAction = 'once' | 'run' | 'always' | 'trust' | 'deny';

interface PendingApproval {
  runId: string;
  request: ApprovalRequest;
  settle: (decision: ApprovalDecision) => void;
}

interface PendingUserInput {
  runId: string;
  request: UserInputRequest;
  settle: (submission: UserInputSubmission | undefined) => void;
}

interface ActiveRun {
  parentRunId?: string;
  execution?: WorkspaceExecutionContext;
  id: string;
  objective: string;
  profile: string;
  status: TaskStatus;
  taskId?: string;
  sessionId?: string;
  createdAt: string;
  finishedAt?: string;
  summary?: string;
  usage?: AgentUsage;
  artifacts: RunArtifact[];
  finished: boolean;
  buffer: SequencedEvent[];
  firstSeq: number;
  lastSeq: number;
  abort: AbortController;
  /** Guidance not yet read by the runner; the id lets a client withdraw it. */
  steeringQueue: Array<{ id: string; text: string }>;
  grantedKinds: Set<ToolKind>;
  trustedFolders: string[];
  /** Sensitive read roots allowed persistently during this run. */
  sensitiveGrants: string[];
  /** Folders approved for this run only (never persisted). */
  runGrants: RunGrant[];
  waiters: Array<() => void>;
  evictTimer?: NodeJS.Timeout;
  projectTurn?: RunProjectTurn;
  /** Live turn state, and the next speaker's run once this one reported `done`. */
  turn?: ProjectTurn;
  next?: { run: ActiveRun; input: RunStartInput };
}

/**
 * In-memory session state for agent runs driven across separate requests
 * (start → event stream → approval answer → cancel). The durable record lives
 * in TaskStore (`run.taskId`); this registry adds the live layer TaskStore
 * cannot hold: the abort handle, pending-approval resolution, the steering
 * queue, and a sequenced event buffer for (re)connecting subscribers.
 */
export class RunRegistry {
  private readonly runs = new Map<string, ActiveRun>();
  private readonly pending = new Map<string, PendingApproval>();
  private readonly pendingUserInputs = new Map<string, PendingUserInput>();
  private readonly runtime: RunRegistryRuntime;
  private readonly approvalTimeoutMs: number;
  private readonly userInputTimeoutMs: number;
  private readonly finishedRunTtlMs: number;
  private readonly maxActiveRuns: number;
  private readonly maxBufferedEvents: number;
  private readonly log?: (message: string) => void;
  private listeners = new Set<() => void>();
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private closed = false;
  private readonly journal?: RunJournal;

  constructor(options: RunRegistryOptions) {
    this.journal = options.journal;
    this.runtime = options.runtime;
    this.approvalTimeoutMs = options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
    this.userInputTimeoutMs = options.userInputTimeoutMs ?? DEFAULT_USER_INPUT_TIMEOUT_MS;
    this.finishedRunTtlMs = options.finishedRunTtlMs ?? DEFAULT_FINISHED_RUN_TTL_MS;
    this.maxActiveRuns = options.maxActiveRuns ?? DEFAULT_MAX_ACTIVE_RUNS;
    this.maxBufferedEvents = options.maxBufferedEvents ?? DEFAULT_MAX_BUFFERED_EVENTS;
    this.log = options.log;
    for (const { record, events } of this.journal?.load() ?? []) {
      const interrupted = !record.finishedAt;
      const run: ActiveRun = { ...record, artifacts: record.artifacts ?? [], status: interrupted ? 'failed' : record.status,
        summary: interrupted ? 'Interrupted by host restart. Completed effects were not replayed.' : record.summary,
        finishedAt: record.finishedAt ?? new Date().toISOString(), finished: true,
        buffer: events, firstSeq: events[0]?.seq ?? record.eventCount + 1, lastSeq: record.eventCount,
        abort: new AbortController(), steeringQueue: [], grantedKinds: new Set(), trustedFolders: [], sensitiveGrants: [], runGrants: [], waiters: [],
      };
      if (interrupted) { const event: SequencedEvent = { seq: ++run.lastSeq, event: { type: 'done', taskId: record.taskId ?? '', status: 'failed', summary: run.summary } }; run.buffer.push(event); this.journal?.save(this.toRecord(run), event); }
      this.runs.set(run.id, run);
    }
  }

  start(input: RunStartInput): RunRecord {
    if (this.closed) { throw MarifoldError.agentRunInvalid('The run registry is shutting down.'); }
    this.sweepFinished();
    const active = [...this.runs.values()].filter(run => !run.finished).length;
    if (active >= this.maxActiveRuns) { throw MarifoldError.runLimitExceeded(this.maxActiveRuns); }

    if (input.sessionId) {
      const owner = [...this.runs.values()].find(run => !run.finished && run.sessionId === input.sessionId);
      if (owner) { throw new MarifoldError('SESSION_BUSY', `Session is already running on ${owner.id}.`, { runId: owner.id, sessionId: input.sessionId }); }
    }
    let turn: ProjectTurn | undefined;
    if (input.projectTurn) {
      if (!input.sessionId || !this.runtime.beginProjectTurn) { throw MarifoldError.agentRunInvalid('A project turn needs a session.'); }
      turn = new ProjectTurn(input.projectTurn, input, this.runtime.beginProjectTurn(input.sessionId, input.projectTurn, { replaceUserTurnIndex: input.replaceUserTurnIndex, sessionOwner: input.sessionOwner }));
      input = turn.speakerInput(0);
    }
    const run = this.launch(input, turn, 0);
    // Detached pump: consume the run generator without blocking the caller,
    // the same detachment the Telegram bridge uses so an approval answer
    // arriving on a later request cannot deadlock the run.
    void this.pump(run, input).catch(error => {
      this.log?.(`Run ${run.id} pump failed: ${String(error)}`);
    });
    return this.toRecord(run);
  }

  /** Register a run (its pump starts separately). */
  private launch(input: RunStartInput, turn: ProjectTurn | undefined, index: number): ActiveRun {
    const profile = input.profile ?? this.runtime.defaultProfile();
    const run: ActiveRun = {
      id: this.createRunId(),
      execution: input.execution,
      parentRunId: input.parentRunId,
      objective: input.objective,
      profile,
      status: 'running',
      sessionId: input.sessionId,
      createdAt: new Date().toISOString(),
      finished: false,
      buffer: [],
      firstSeq: 1,
      lastSeq: 0,
      abort: new AbortController(),
      steeringQueue: [],
      grantedKinds: new Set(),
      trustedFolders: [],
      sensitiveGrants: [],
      runGrants: [],
      artifacts: [],
      waiters: [],
      ...(turn ? { turn, projectTurn: turn.record(index) } : {}),
    };
    this.runs.set(run.id, run);
    this.journal?.save(this.toRecord(run));
    return run;
  }

  startChild(parentRunId: string, input: RunStartInput): RunRecord {
    const parent = this.runs.get(parentRunId);
    if (!parent || parent.finished || parent.parentRunId || !parent.execution || input.execution?.workspaceId !== parent.execution.workspaceId) { throw MarifoldError.agentRunInvalid('Device delegation is limited to one level within the active workspace.'); }
    return this.start({ ...input, sessionId: undefined, parentRunId });
  }

  artifactOrigin(runId: string, artifactId: string): { run: RunRecord; artifactId: string } {
    const run = this.require(runId); const artifact = run.artifacts?.find(a => a.id === artifactId);
    if (!artifact) { throw MarifoldError.artifactNotFound(runId, artifactId); }
    if (!artifact.source) { return { run, artifactId }; }
    const child = this.require(artifact.source.runId);
    if (child.parentRunId !== run.id || child.execution?.workspaceId !== run.execution?.workspaceId) { throw MarifoldError.artifactNotFound(runId, artifactId); }
    return { run: child, artifactId: artifact.source.artifactId };
  }

  get(runId: string): RunRecord | undefined {
    const run = this.runs.get(runId);
    return run ? this.toRecord(run) : this.journal?.artifactRun?.(runId);
  }

  require(runId: string): RunRecord {
    const record = this.get(runId);
    if (!record) { throw MarifoldError.runNotFound(runId); }
    return record;
  }

  list(sessionId?: string): RunRecord[] {
    this.sweepFinished();
    const records = new Map((sessionId ? this.journal?.sessionArtifactRuns?.(sessionId) ?? [] : [])
      .map(run => [run.id, run]));
    for (const run of this.runs.values()) {
      if (!sessionId || run.sessionId === sessionId) { records.set(run.id, this.toRecord(run)); }
    }
    return [...records.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  requireArtifact(runId: string, artifactId: string): ResolvedRunArtifact {
    const source = this.artifactOrigin(runId, artifactId);
    const artifact = resolveRunArtifact(source.run.id, source.artifactId);
    if (!artifact) { throw MarifoldError.artifactNotFound(runId, artifactId); }
    return artifact;
  }

  /** Replay buffered events past `afterSeq`, then follow live ones. Returns
   * after yielding the terminal `done` event (or immediately after replay when
   * the run already finished). `signal` detaches the subscriber early. */
  async *events(runId: string, afterSeq = 0, signal?: AbortSignal): AsyncGenerator<SequencedEvent, void, unknown> {
    const run = this.runs.get(runId);
    if (!run) {
      const archived = this.journal?.artifactRun?.(runId);
      if (!archived) { throw MarifoldError.runNotFound(runId); }
      // A reconnecting client can finish without reviving expired diagnostics
      // or any execution/approval capability.
      if (!signal?.aborted && afterSeq < archived.eventCount) {
        yield { seq: archived.eventCount, event: {
          type: 'done', taskId: archived.taskId ?? '', status: archived.status,
          summary: archived.summary, usage: archived.usage,
        } };
      }
      return;
    }
    let next = Math.max(afterSeq + 1, run.firstSeq);
    while (true) {
      while (next <= run.lastSeq) {
        if (signal?.aborted) { return; }
        yield run.buffer[next - run.firstSeq];
        next += 1;
      }
      if (run.finished || signal?.aborted) { return; }
      await this.waitForChange(run, signal);
    }
  }

  answerApproval(runId: string, requestId: string, action: RunApprovalAction, credential?: unknown): { requestId: string; approved: boolean } {
    let run = this.runs.get(runId);
    if (!run) { throw MarifoldError.runNotFound(runId); }
    const entry = this.pending.get(this.userInputKey(runId, requestId))
      ?? [...this.pending.values()].find(p => p.request.id === requestId && this.runs.get(p.runId)?.parentRunId === runId);
    if (!entry || (entry.runId !== runId && this.runs.get(entry.runId)?.parentRunId !== runId)) { throw MarifoldError.approvalNotFound(requestId); }
    run = this.runs.get(entry.runId)!;
    let sudoResponse: import('../agent/SudoCredentials').SudoResponse | undefined;
    if (entry.request.sudo && action !== 'deny') {
      try { sudoResponse = parseSudoResponse(credential); }
      catch { throw MarifoldError.agentRunInvalid('A valid encrypted sudo authorization is required.'); }
      if (action !== 'once' || sudoResponse.id !== entry.request.sudo.id || entry.request.sudo.expiresAt <= Date.now()) {
        throw MarifoldError.agentRunInvalid('This sudo authorization expired or does not match this command.');
      }
    } else if (credential !== undefined) {
      throw MarifoldError.agentRunInvalid('Unexpected sudo authorization.');
    }

    switch (action) {
      case 'deny':
        entry.settle({ approved: false, reason: 'denied via service' });
        return { requestId, approved: false };
      case 'run': {
        // Stored on the request's own run: a child may run on another device.
        const grant = entry.request.runGrant;
        if (!grant || entry.request.sudo) {
          throw MarifoldError.agentRunInvalid('This approval cannot cover a folder for the run; use "once" or "deny".');
        }
        run.runGrants.push({ ...grant });
        entry.settle({ approved: true });
        return { requestId, approved: true };
      }
      case 'trust': {
        if (entry.request.persistable === false) {
          throw MarifoldError.agentRunInvalid('This capability must be approved one call at a time and cannot be trusted persistently.');
        }
        const sensitiveGrant = approvalSensitiveGrant(entry.request);
        if (sensitiveGrant) {
          run.sensitiveGrants.push(this.runtime.setProfileSensitiveReadGrant(run.profile, sensitiveGrant, true));
          entry.settle({ approved: true });
          return { requestId, approved: true };
        }
        const trustFolder = approvalTrustFolder(entry.request);
        if (!trustFolder) {
          throw MarifoldError.agentRunInvalid('This approval has no folder that can be trusted; use "once" or "deny".');
        }
        // Persist before trusting in memory: the profile layer refuses broad or
        // sensitive folders (such as the home directory), and a refused folder
        // must not silence later prompts. The client can still answer once/deny.
        const folder = this.runtime.addProfileTrustedFolder(run.profile, trustFolder);
        if (!run.trustedFolders.includes(folder)) { run.trustedFolders.push(folder); }
        entry.settle({ approved: true });
        return { requestId, approved: true };
      }
      case 'always':
        if (entry.request.persistable === false) {
          throw MarifoldError.agentRunInvalid('This capability must be approved one call at a time and cannot be allowed persistently.');
        }
        run.grantedKinds.add(entry.request.kind);
        try {
          this.runtime.setProfileAgentApproval(run.profile, entry.request.kind, 'allow');
        } catch (error) {
          this.log?.(`Could not persist approval: ${String(error)}`);
        }
        entry.settle({ approved: true });
        return { requestId, approved: true };
      default: // 'once'
        entry.settle({ approved: true, ...(sudoResponse ? { sudoResponse } : {}) });
        return { requestId, approved: true };
    }
  }

  answerUserInput(
    runId: string,
    requestId: string,
    value: unknown,
  ): { requestId: string; accepted: true } {
    const run = this.runs.get(runId);
    if (!run) { throw MarifoldError.runNotFound(runId); }
    const entry = this.pendingUserInputs.get(this.userInputKey(runId, requestId))
      ?? [...this.pendingUserInputs.values()].find(p => p.request.id === requestId && this.runs.get(p.runId)?.parentRunId === runId);
    if (!entry) { throw MarifoldError.userInputNotFound(requestId); }
    if (typeof value === 'object' && value !== null && 'skipped' in value && value.skipped === true && Object.keys(value).length === 1) { entry.settle(undefined); return { requestId, accepted: true }; }
    const submission = normalizeUserInputSubmission(entry.request, value);
    entry.settle(submission);
    return { requestId, accepted: true };
  }

  /** Queue mid-run guidance; the runner drains it before its next iteration
   * and emits a `steering` event so attached clients see it land. Returns the
   * note's id for `withdrawSteering`. */
  steer(runId: string, text: string): string {
    const run = this.runs.get(runId);
    if (!run) { throw MarifoldError.runNotFound(runId); }
    if (run.finished) { throw MarifoldError.agentRunInvalid(`Run ${runId} already finished; steering only applies to a running task.`); }
    const id = `steer_${crypto.randomBytes(6).toString('hex')}`;
    run.steeringQueue.push({ id, text });
    return id;
  }

  /** Remove queued guidance the runner has not read yet; false once it has
   * (or the run ended without reading it). */
  withdrawSteering(runId: string, steeringId: string): boolean {
    const run = this.runs.get(runId);
    if (!run) { throw MarifoldError.runNotFound(runId); }
    const index = run.finished ? -1 : run.steeringQueue.findIndex(note => note.id === steeringId);
    if (index === -1) { return false; }
    run.steeringQueue.splice(index, 1);
    return true;
  }

  /** Idempotent: aborts an active run (resolving any pending approval so the
   * loop unblocks immediately) and reports the current status either way. */
  cancel(runId: string): TaskStatus {
    const run = this.runs.get(runId);
    if (!run) { throw MarifoldError.runNotFound(runId); }
    if (!run.finished) { run.abort.abort(); }
    for (const child of this.runs.values()) { if (child.parentRunId === runId && !child.finished) { child.abort.abort(); } }
    // Cancelling one speaker of a project turn stops everyone queued after it.
    if (run.turn) { run.turn.cancelled = true; }
    run.next?.run.abort.abort();
    return run.status;
  }

  close(): void {
    this.closed = true;
    for (const run of this.runs.values()) {
      if (!run.finished) { run.abort.abort(); }
      if (run.evictTimer) { clearTimeout(run.evictTimer); }
    }
  }

  private async pump(run: ActiveRun, input: RunStartInput): Promise<void> {
    try {
      const runner = await this.runtime.createAgentRunner(input.profile, { ...input, registryRunId: run.id });
      const events = runner.run({
        sessionOwner: input.sessionOwner,
        environment: input.environment,
        objective: input.objective,
        profile: input.profile,
        provider: input.provider,
        model: input.model,
        sessionId: input.sessionId,
        userTurn: input.userTurn,
        replaceUserTurnIndex: input.replaceUserTurnIndex,
        replyToUserTurnIndex: input.replyToUserTurnIndex,
        deep: input.deep,
        images: input.images,
        originalImages: input.originalImages,
        files: input.files,
        instructions: input.instructions,
        maxIterations: input.maxIterations,
        toolMode: input.toolMode,
        forcePlan: input.forcePlan,
        lean: input.lean,
        cwd: input.cwd,
        trustedFolders: input.trustedFolders,
        maxContextTokens: input.maxContextTokens,
        executionId: run.id,
        tags: ['service'],
        signal: run.abort.signal,
        steering: () => run.steeringQueue.splice(0).map(note => note.text),
        approvalHandler: request => this.handleApproval(run, request),
        userInputHandler: request => this.handleUserInput(run, request),
      });
      for await (const event of events) {
        this.append(run, event);
      }
      // AgentRunner always terminates with a `done` event; guard anyway.
      if (!run.finished) { this.finish(run, run.status === 'running' ? 'failed' : run.status); }
    } catch (error) {
      // AgentRunner catches its own errors; reaching here means the generator
      // itself blew up. Surface it on the stream and close out the run.
      this.log?.(`Run ${run.id} failed: ${String(error)}`);
      this.append(run, error instanceof MarifoldError
        ? { type: 'error', code: error.code, message: error.message }
        : { type: 'error', code: 'RUN_PUMP_FAILED', message: String(error) });
      this.append(run, { type: 'done', taskId: run.taskId ?? '', status: 'failed' });
    } finally {
      // The next speaker starts once this runner released the session; one
      // cancelled before it started ends without answering. The turn's own
      // hold goes last, so a lease it created goes with it.
      const next = run.next;
      if (next && !(this.closed || next.run.abort.signal.aborted || next.run.turn?.cancelled)) {
        void this.pump(next.run, next.input).catch(error => { this.log?.(`Run ${next.run.id} pump failed: ${String(error)}`); });
      } else {
        if (next) { this.append(next.run, { type: 'done', taskId: '', status: 'cancelled', summary: 'Cancelled before this profile answered.' }); }
        run.turn?.end();
      }
    }
  }

  private append(run: ActiveRun, event: AgentEvent): void {
    if (run.finished) { return; }
    if (event.type === 'done' && run.turn && run.projectTurn && run.sessionId && !this.closed
      && run.turn.continuesAfter(run.projectTurn.index, event.status, this.runtime.userTurnCount?.(run.sessionId) ?? 0)) {
      const input = run.turn.speakerInput(run.projectTurn.index + 1);
      run.next = { run: this.launch(input, run.turn, run.projectTurn.index + 1), input };
      this.append(run, { type: 'handoff', runId: run.next.run.id, profile: run.next.run.profile });
    }
    if (event.type === 'status' && !run.taskId) { run.taskId = event.taskId; }
    run.lastSeq += 1;
    run.buffer.push({ seq: run.lastSeq, event });
    if (run.buffer.length > this.maxBufferedEvents) {
      run.buffer.splice(0, run.buffer.length - this.maxBufferedEvents);
      run.firstSeq = run.lastSeq - run.buffer.length + 1;
    }
    if (event.type === 'done') {
      run.summary = event.summary;
      run.usage = event.usage;
      this.finish(run, event.status);
    } else if (event.type === 'artifact') {
      if (!run.artifacts.some(artifact => artifact.id === event.artifact.id)) {
        run.artifacts.push(event.artifact);
      }
    } else if (event.type === 'status') {
      run.status = event.status;
    }
    this.journal?.save(this.toRecord(run), run.buffer[run.buffer.length - 1]);
    this.notify(run);
  }

  private finish(run: ActiveRun, status: TaskStatus): void {
    run.finished = true;
    run.status = status;
    run.finishedAt = new Date().toISOString();
    // A dangling prompt would otherwise hold its timer until timeout.
    for (const [requestId, entry] of this.pending) {
      if (entry.runId === run.id) {
        this.pending.delete(requestId);
        entry.settle({ approved: false, reason: 'run finished' });
      }
    }
    for (const [key, entry] of this.pendingUserInputs) {
      if (entry.runId === run.id) {
        this.pendingUserInputs.delete(key);
        entry.settle(undefined);
      }
    }
    run.evictTimer = setTimeout(() => {
      this.runs.delete(run.id);
    }, this.finishedRunTtlMs);
    run.evictTimer.unref?.();
    this.notify(run);
  }

  /** ApprovalHandler for the run: short-circuit on this run's session grants,
   * otherwise park the request until a client answers, the timeout fires, or
   * the run is cancelled. Mirrors TelegramBridge.requestApproval. */
  private handleApproval(run: ActiveRun, request: ApprovalRequest): Promise<ApprovalDecision> {
    const granted: ApprovalDecision = { approved: true, source: 'policy' };
    if (!request.escalated && run.grantedKinds.has(request.kind)) { return Promise.resolve(granted); }
    if (coveredByRunGrant(request, run.runGrants)) { return Promise.resolve(granted); }
    if (request.sensitiveGrant && run.sensitiveGrants.includes(request.sensitiveGrant)) { return Promise.resolve(granted); }
    if (request.persistable !== false
        && request.escalated
        && request.escalatedPath
        && isInsideAny(request.escalatedPath, run.trustedFolders)) {
      return Promise.resolve(granted);
    }

    return new Promise<ApprovalDecision>(resolve => {
      // An unanswered prompt stops the run rather than inviting workarounds.
      const timer = setTimeout(() => {
        const minutes = Math.max(1, Math.round(this.approvalTimeoutMs / 60000));
        settle({
          approved: false,
          unanswered: true,
          reason: `Stopped: the approval for "${request.summary}" went unanswered for ${minutes} minute${minutes === 1 ? '' : 's'}. Nothing else was attempted; start a new run when you are ready.`,
        });
      }, this.approvalTimeoutMs);
      timer.unref?.();
      const onAbort = (): void => {
        settle({ approved: false, reason: 'run cancelled' });
      };
      const settle = (decision: ApprovalDecision): void => {
        clearTimeout(timer);
        run.abort.signal.removeEventListener('abort', onAbort);
        this.pending.delete(this.userInputKey(run.id, request.id));
        this.notify(run);
        resolve(decision);
      };
      // Cancel must unblock the runner's `await approvalHandler(...)` at once,
      // not after the timeout, so the loop can observe the abort and finish.
      run.abort.signal.addEventListener('abort', onAbort, { once: true });
      this.pending.set(this.userInputKey(run.id, request.id), { runId: run.id, request, settle });
      this.notify(run);
    });
  }

  private handleUserInput(
    run: ActiveRun,
    request: UserInputRequest,
  ): Promise<UserInputSubmission | undefined> {
    return new Promise<UserInputSubmission | undefined>(resolve => {
      const key = this.userInputKey(run.id, request.id);
      const timer = setTimeout(() => settle(undefined), this.userInputTimeoutMs);
      timer.unref?.();
      const onAbort = (): void => settle(undefined);
      const settle = (submission: UserInputSubmission | undefined): void => {
        clearTimeout(timer);
        run.abort.signal.removeEventListener('abort', onAbort);
        this.pendingUserInputs.delete(key);
        this.notify(run);
        resolve(submission);
      };
      run.abort.signal.addEventListener('abort', onAbort, { once: true });
      this.pendingUserInputs.set(key, { runId: run.id, request, settle });
      this.notify(run);
    });
  }

  private waitForChange(run: ActiveRun, signal?: AbortSignal): Promise<void> {
    return new Promise<void>(resolve => {
      const waiter = (): void => {
        signal?.removeEventListener('abort', waiter);
        const index = run.waiters.indexOf(waiter); if (index >= 0) { run.waiters.splice(index, 1); }
        resolve();
      };
      run.waiters.push(waiter);
      signal?.addEventListener('abort', waiter, { once: true });
    });
  }

  private notify(run: ActiveRun): void {
    for (const listener of this.listeners) { listener(); }
    for (const waiter of run.waiters.splice(0)) { waiter(); }
  }

  private sweepFinished(): void {
    const now = Date.now();
    const finished = [...this.runs.values()]
      .filter(run => run.finished)
      .sort((a, b) => (a.finishedAt ?? '').localeCompare(b.finishedAt ?? ''));
    for (const run of finished) {
      const expired = run.finishedAt !== undefined && now - Date.parse(run.finishedAt) >= this.finishedRunTtlMs;
      const overCap = finished.length - finished.indexOf(run) > MAX_RETAINED_FINISHED_RUNS;
      if (expired || overCap) {
        if (run.evictTimer) { clearTimeout(run.evictTimer); }
        this.runs.delete(run.id);
      }
    }
  }

  private toRecord(run: ActiveRun): RunRecord {
    return {
      id: run.id,
      execution: run.execution,
      parentRunId: run.parentRunId,
      objective: run.objective,
      profile: run.profile,
      status: run.status,
      taskId: run.taskId,
      sessionId: run.sessionId,
      createdAt: run.createdAt,
      finishedAt: run.finishedAt,
      summary: run.summary,
      usage: run.usage,
      artifacts: [...run.artifacts],
      ...(run.projectTurn ? { projectTurn: run.projectTurn } : {}),
      eventCount: run.lastSeq,
      pendingApprovals: [...this.pending.values()]
        .filter(entry => entry.runId === run.id || this.runs.get(entry.runId)?.parentRunId === run.id)
        .map(entry => entry.request),
      pendingUserInputs: [...this.pendingUserInputs.values()]
        .filter(entry => entry.runId === run.id || this.runs.get(entry.runId)?.parentRunId === run.id)
        .map(entry => entry.request),
    };
  }

  private userInputKey(runId: string, requestId: string): string {
    return `${runId}:${requestId}`;
  }

  private createRunId(): string {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    return `run_${stamp}_${crypto.randomBytes(4).toString('hex')}`;
  }
}
