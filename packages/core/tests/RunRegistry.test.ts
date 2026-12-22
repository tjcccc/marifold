import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { PriestRequest, PriestResponse } from '@priest-ai/core';
import { afterEach, describe, expect, it } from 'vitest';
import { type AgentEngine, AgentRunner } from '../src/agent/AgentRunner';
import type { AgentEvent } from '../src/agent/AgentEvents';
import { resolveAgentConfig } from '../src/agent/ApprovalPolicy';
import { type AgentTool, ToolRegistry } from '../src/agent/ToolRegistry';
import { WriteFileTool } from '../src/agent/tools/WriteFileTool';
import { AskUserTool } from '../src/agent/tools/AskUserTool';
import { MarifoldError } from '../src/errors/MarifoldError';
import { RunRegistry, type RunRegistryOptions, type SequencedEvent } from '../src/runs/RunRegistry';
import { TaskStore } from '../src/tasks/TaskStore';
import { SudoCredentials, encryptSudoPassword } from '../src/agent/SudoCredentials';

const tempDirs: string[] = [];
const registries: RunRegistry[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marifold-runreg-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const registry of registries.splice(0)) { registry.close(); }
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function response(partial: Partial<PriestResponse>): PriestResponse {
  return {
    text: '',
    execution: { provider: 'mock', model: 'test-model', profile: 'default' },
    metadata: {},
    ok: true,
    ...partial,
  };
}

class ScriptedEngine implements AgentEngine {
  readonly requests: PriestRequest[] = [];
  private cursor = 0;

  constructor(private readonly responses: PriestResponse[]) {}

  async run(request: PriestRequest): Promise<PriestResponse> {
    this.requests.push(request);
    const result = this.responses[Math.min(this.cursor, this.responses.length - 1)];
    this.cursor += 1;
    return result;
  }
}

function fakeTool(overrides: Partial<AgentTool> & { name?: string } = {}): AgentTool {
  return {
    definition: { name: overrides.name ?? 'read_file', description: 'fake' },
    kind: overrides.kind ?? 'read',
    summarizeCall: () => `call ${overrides.name ?? 'read_file'}`,
    execute: async () => ({ content: 'tool output' }),
    ...overrides,
  };
}

interface Harness {
  registry: RunRegistry;
  engines: ScriptedEngine[];
  grants: Array<{ profile: string; kind: string; mode: string }>;
  folders: Array<{ profile: string; folder: string }>;
  sensitive: Array<{ profile: string; grant: string; allowed: boolean }>;
}

function makeRegistry(
  script: PriestResponse[],
  tools: AgentTool[],
  options: Partial<Omit<RunRegistryOptions, 'runtime'>> = {},
): Harness {
  const engines: ScriptedEngine[] = [];
  const grants: Harness['grants'] = [];
  const folders: Harness['folders'] = [];
  const sensitive: Harness['sensitive'] = [];
  const registry = new RunRegistry({
    runtime: {
      createAgentRunner: () => {
        const engine = new ScriptedEngine(script);
        engines.push(engine);
        const toolRegistry = new ToolRegistry();
        for (const tool of tools) { toolRegistry.register(tool); }
        return new AgentRunner({
          taskStore: new TaskStore(tempDir()),
          registry: toolRegistry,
          agentConfig: resolveAgentConfig({}),
          resolveSettings: () => ({ profile: 'default', provider: 'mock', model: 'test-model', deep: false, mode: 'agent' }),
          prepareEngine: async () => ({ engine, config: { provider: 'mock', model: 'test-model' } }),
        });
      },
      setProfileAgentApproval: (profile, kind, mode) => { grants.push({ profile, kind, mode }); },
      addProfileTrustedFolder: (profile, folder) => {
        // Mirrors the profile layer, which refuses broad folders such as home.
        if (folder === os.homedir()) { throw MarifoldError.profileInvalid(`Refusing to trust '${folder}'.`, folder); }
        folders.push({ profile, folder });
        return folder;
      },
      setProfileSensitiveReadGrant: (profile, grant, allowed) => {
        sensitive.push({ profile, grant, allowed });
        return grant;
      },
      defaultProfile: () => 'default',
    },
    ...options,
  });
  registries.push(registry);
  return { registry, engines, grants, folders, sensitive };
}

/** Pull from an events generator until the predicate matches (or it ends).
 * Uses next() rather than for-await so the generator stays open for reuse. */
async function pullUntil(
  gen: AsyncGenerator<SequencedEvent>,
  predicate: (event: AgentEvent) => boolean,
): Promise<{ matched?: SequencedEvent; seen: SequencedEvent[] }> {
  const seen: SequencedEvent[] = [];
  while (true) {
    const result = await gen.next();
    if (result.done) { return { seen }; }
    seen.push(result.value);
    if (predicate(result.value.event)) { return { matched: result.value, seen }; }
  }
}

/** The next pending approval (auto-approved calls never appear). */
async function nextPending(registry: RunRegistry, runId: string) {
  const own = () => registry.require(runId).pendingApprovals[0];
  for (let i = 0; i < 400 && !own(); i++) { await new Promise(resolve => setTimeout(resolve, 5)); }
  const request = own();
  expect(request).toBeDefined();
  return request!;
}

async function drain(gen: AsyncGenerator<SequencedEvent>): Promise<SequencedEvent[]> {
  return (await pullUntil(gen, () => false)).seen;
}

/** A tool whose execute() blocks until the test releases it, so a run can be
 * deterministically held mid-iteration. */
function gatedTool(name: string): { tool: AgentTool; release: () => void } {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const tool = fakeTool({
    name,
    execute: async () => {
      await gate;
      return { content: 'tool output' };
    },
  });
  return { tool, release };
}

const doneEvent = (e: AgentEvent): e is Extract<AgentEvent, { type: 'done' }> => e.type === 'done';

describe('RunRegistry', () => {
  it('start() returns a record immediately; events replay through done', async () => {
    const { registry } = makeRegistry([response({ text: 'All done.' })], [fakeTool()]);
    const record = registry.start({ objective: 'Say hi.', cwd: tempDir() });
    expect(record.id).toMatch(/^run_/);
    expect(record.status).toBe('running');
    expect(record.pendingApprovals).toEqual([]);
    expect(record.pendingUserInputs).toEqual([]);

    const events = await drain(registry.events(record.id, 0));
    expect(events[0].seq).toBe(1);
    expect(events[0].event).toMatchObject({ type: 'status', status: 'running' });
    const done = events[events.length - 1].event;
    expect(done).toMatchObject({ type: 'done', status: 'completed' });

    const finished = registry.require(record.id);
    expect(finished.status).toBe('completed');
    expect(finished.taskId).toMatch(/^task_/);
    expect(finished.finishedAt).toBeDefined();
    expect(finished.eventCount).toBe(events.length);
  });

  it('replays for late subscribers and resumes from afterSeq', async () => {
    const { registry } = makeRegistry([response({ text: 'All done.' })], [fakeTool()]);
    const record = registry.start({ objective: 'Say hi.', cwd: tempDir() });
    const all = await drain(registry.events(record.id, 0));
    expect(all.length).toBeGreaterThan(2);

    // A subscriber attaching after completion still sees the whole stream.
    const replay = await drain(registry.events(record.id, 0));
    expect(replay).toEqual(all);

    // afterSeq resumes mid-stream without duplicates.
    const tail = await drain(registry.events(record.id, all[0].seq));
    expect(tail).toEqual(all.slice(1));
  });

  it('keeps sudo responses outside event replay, task/model context, and persistent grants', async () => {
    const vault = new SudoCredentials();
    const sudo = vault.create('id -u');
    let executed = false;
    const tool = fakeTool({ name: 'sudo_exec', kind: 'shell',
      assessRisk: () => ({ escalate: true, persistable: false, sudo }),
      execute: async (_input, context) => {
        const password = vault.consume('id -u', context.sudoResponse!);
        expect(password.toString()).toBe('registry-secret-canary');
        password.fill(0);
        executed = true;
        return { content: 'administrator job started' };
      },
    });
    const { registry, engines, grants } = makeRegistry([
      response({ toolCalls: [{ id: 'sudo_call', name: 'sudo_exec', arguments: { command: 'id -u' } }] }),
      response({ text: 'Done.' }),
    ], [tool]);
    const record = registry.start({ objective: 'Run privileged command.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    await pullUntil(stream, e => e.type === 'approval_request');
    expect(() => registry.answerApproval(record.id, 'sudo_call', 'once')).toThrow();
    const encrypted = encryptSudoPassword(sudo, 'registry-secret-canary');
    expect(() => registry.answerApproval(record.id, 'sudo_call', 'always', encrypted)).toThrow();
    registry.answerApproval(record.id, 'sudo_call', 'once', encrypted);
    await drain(stream);
    expect(executed).toBe(true);
    expect(grants).toEqual([]);
    const replay = JSON.stringify(await drain(registry.events(record.id, 0)));
    for (const text of [replay, JSON.stringify(engines.map(e => e.requests)), JSON.stringify(registry.require(record.id))]) {
      expect(text).not.toContain('registry-secret-canary');
      expect(text).not.toContain(encrypted.ciphertext);
    }
  });
  it('parks an ask-gated tool call until a client answers "once"', async () => {
    let executed = 0;
    const tool = fakeTool({
      name: 'write_note',
      kind: 'write',
      execute: async () => { executed += 1; return { content: 'written' }; },
    });
    const { registry } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ text: 'Done.' }),
    ], [tool]);

    const record = registry.start({ objective: 'Write.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;

    expect(registry.require(record.id).pendingApprovals).toMatchObject([{ id: request.id, tool: 'write_note', kind: 'write' }]);
    expect(executed).toBe(0);

    expect(registry.answerApproval(record.id, request.id, 'once')).toEqual({ requestId: request.id, approved: true });
    const { matched: done, seen } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
    expect(executed).toBe(1);
    expect(seen.some(({ event }) => event.type === 'approval_decision' && event.approved && event.source === 'user')).toBe(true);
    expect(registry.require(record.id).pendingApprovals).toEqual([]);
  });

  it('parks ask_user until a client submits every answer, then resumes the run', async () => {
    const { registry, engines } = makeRegistry([
      response({
        toolCalls: [{
          id: 'call_question',
          name: 'ask_user',
          arguments: {
            questions: [{
              id: 'style',
              question: 'What style do you prefer?',
              options: [{ id: 'apple', label: 'Apple' }, { id: 'material', label: 'Material' }],
            }],
          },
        }],
      }),
      response({ text: 'Created the requested style.' }),
    ], [new AskUserTool()]);

    const record = registry.start({ objective: 'Create a design.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, event => event.type === 'user_input_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'user_input_request' }>).request;
    expect(registry.require(record.id).pendingUserInputs).toEqual([request]);

    expect(() => registry.answerUserInput(record.id, request.id, { answers: [] })).toThrow(/Every question/);
    expect(registry.require(record.id).pendingUserInputs).toEqual([request]);
    expect(registry.answerUserInput(record.id, request.id, {
      answers: [{ questionId: 'style', optionId: 'apple' }],
    })).toEqual({ requestId: request.id, accepted: true });

    const { matched: done, seen } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
    expect(seen.some(({ event }) => event.type === 'user_input_response'
      && event.response.answers[0].value === 'Apple')).toBe(true);
    expect(engines[0].requests[1].toolExchange?.[1]).toMatchObject({
      content: expect.stringContaining('style: Apple'),
    });
    expect(registry.require(record.id).pendingUserInputs).toEqual([]);
  });

  it('cancel() while ask_user is pending unblocks the run immediately', async () => {
    const { registry } = makeRegistry([
      response({
        toolCalls: [{
          id: 'call_question',
          name: 'ask_user',
          arguments: {
            questions: [{
              id: 'style',
              question: 'Choose.',
              options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
            }],
          },
        }],
      }),
    ], [new AskUserTool()]);
    const record = registry.start({ objective: 'Create.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    await pullUntil(stream, event => event.type === 'user_input_request');

    registry.cancel(record.id);
    const { matched: done } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'cancelled' });
    expect(registry.require(record.id).pendingUserInputs).toEqual([]);
  });

  it('"always" persists the kind to the profile and auto-approves later calls this run', async () => {
    const { registry, grants } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ toolCalls: [{ id: 'call_1', name: 'write_note', arguments: {} }] }),
      response({ text: 'Done.' }),
    ], [fakeTool({ name: 'write_note', kind: 'write' })]);

    const record = registry.start({ objective: 'Write twice.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;

    registry.answerApproval(record.id, request.id, 'always');
    expect(grants).toEqual([{ profile: 'default', kind: 'write', mode: 'allow' }]);

    // The second call must complete without another client answer: the run's
    // grant layer short-circuits it (a stalled pull here would time out).
    const { matched: done, seen } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
    const results = seen.filter(({ event }) => event.type === 'tool_result');
    expect(results).toHaveLength(2);
  });

  it('refuses persistent trust outside home and requires each external write once', async () => {
    const workspace = tempDir();
    const outside = tempDir();
    const { registry, folders } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_file', arguments: { path: path.join(outside, 'a.txt'), content: 'A' } }] }),
      response({ toolCalls: [{ id: 'call_1', name: 'write_file', arguments: { path: path.join(outside, 'b.txt'), content: 'B' } }] }),
      response({ text: 'Done.' }),
    ], [new WriteFileTool()]);

    const record = registry.start({ objective: 'Write outside.', cwd: workspace });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;
    expect(request.escalated).toBe(true);
    // Approvals report the real destination (macOS temp dirs live under /private).
    expect(request.escalatedPath).toBe(path.join(fs.realpathSync(outside), 'a.txt'));
    expect(request.persistable).toBe(false);

    expect(() => registry.answerApproval(record.id, request.id, 'trust')).toThrow(/one call at a time/);
    registry.answerApproval(record.id, request.id, 'once');
    expect(folders).toEqual([]);

    const { matched: second } = await pullUntil(stream, e => e.type === 'approval_request');
    const secondRequest = (second!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;
    expect(secondRequest.id).toBe('call_1');
    expect(secondRequest.persistable).toBe(false);
    registry.answerApproval(record.id, secondRequest.id, 'once');

    const { matched: done } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
    expect(fs.readFileSync(path.join(outside, 'a.txt'), 'utf-8')).toBe('A');
    expect(fs.readFileSync(path.join(outside, 'b.txt'), 'utf-8')).toBe('B');
  });

  it('a refused trusted folder neither approves the call nor silences later prompts', async () => {
    const homeFile = path.join(os.homedir(), 'notes.txt');
    const escalating = fakeTool({
      name: 'write_note',
      kind: 'write',
      // A run-grant folder the profile layer still refuses to trust.
      assessRisk: () => ({ escalate: true, persistable: true, reason: 'outside', targetPath: homeFile, runGrantFolder: os.homedir() }),
    });
    const { registry, folders } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ toolCalls: [{ id: 'call_1', name: 'write_note', arguments: {} }] }),
      response({ text: 'Done.' }),
    ], [escalating]);

    const record = registry.start({ objective: 'Write notes.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const first = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (first.matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;
    expect(() => registry.answerApproval(record.id, request.id, 'trust')).toThrow(/Refusing to trust/);
    expect(folders).toEqual([]);
    registry.answerApproval(record.id, request.id, 'once');

    // Home was not trusted in memory either, so the next call still prompts.
    const second = await pullUntil(stream, e => e.type === 'approval_request');
    const next = (second.matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;
    expect(next.id).toBe('call_1');
    registry.answerApproval(record.id, next.id, 'once');
    const { matched: done } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
  });

  it('"trust" on a sensitive read persists that root and silences it for the rest of the run', async () => {
    const reader = fakeTool({
      name: 'read_key',
      assessRisk: () => ({ escalate: true, reason: 'credentials', targetPath: '/home/u/.ssh/id', sensitiveGrant: '~/.ssh' }),
    });
    const { registry, sensitive, folders } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'read_key', arguments: {} }] }),
      response({ toolCalls: [{ id: 'call_1', name: 'read_key', arguments: { again: true } }] }),
      response({ text: 'Done.' }),
    ], [reader]);

    const record = registry.start({ objective: 'Read my key.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;
    expect(request.sensitiveGrant).toBe('~/.ssh');
    registry.answerApproval(record.id, request.id, 'trust');
    expect(sensitive).toEqual([{ profile: 'default', grant: '~/.ssh', allowed: true }]);
    expect(folders).toEqual([]); // a read grant never becomes a (shell-writable) trusted folder

    // The second read of the same root is answered by the run's grant: the run
    // completes without another answer.
    const { matched: done } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'completed' });
  });

  it('"trust" without a trustable folder is rejected', async () => {
    const { registry } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ text: 'Done.' }),
    ], [fakeTool({ name: 'write_note', kind: 'write' })]);

    const record = registry.start({ objective: 'Write.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;

    expect(() => registry.answerApproval(record.id, request.id, 'trust'))
      .toThrow(/no folder that can be trusted/);
    // The prompt is still pending; a follow-up answer resolves it.
    registry.answerApproval(record.id, request.id, 'once');
    await drain(stream);
  });

  it('"deny" surfaces a denied decision and an isError tool result', async () => {
    const { registry } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ text: 'Stopped politely.' }),
    ], [fakeTool({ name: 'write_note', kind: 'write' })]);

    const record = registry.start({ objective: 'Write.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    const { matched } = await pullUntil(stream, e => e.type === 'approval_request');
    const request = (matched!.event as Extract<AgentEvent, { type: 'approval_request' }>).request;

    expect(registry.answerApproval(record.id, request.id, 'deny')).toEqual({ requestId: request.id, approved: false });
    const { seen } = await pullUntil(stream, doneEvent);
    expect(seen.some(({ event }) => event.type === 'approval_decision' && !event.approved && event.source === 'user')).toBe(true);
    expect(seen.some(({ event }) => event.type === 'tool_result' && event.isError)).toBe(true);
  });

  it('stops the run when an approval goes unanswered', async () => {
    const { registry, engines } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ text: 'Found another route.' }),
    ], [fakeTool({ name: 'write_note', kind: 'write' })], { approvalTimeoutMs: 30 });

    const record = registry.start({ objective: 'Write.', cwd: tempDir() });
    const events = await drain(registry.events(record.id, 0));
    const done = events.find(({ event }) => event.type === 'done')!.event;
    expect(done).toMatchObject({ status: 'failed' });
    expect(events.some(({ event }) => event.type === 'error' && /went unanswered/.test(event.message))).toBe(true);
    // The model never got another turn to work around the missing approval.
    expect(engines[0].requests).toHaveLength(1);
    expect(registry.require(record.id).pendingApprovals).toEqual([]);
  });

  describe('folder approvals for one run', () => {
    // Simulates a guest file call: escalated, never persistable, grantable.
    const grantable = (name: string, kind: 'read' | 'write') => fakeTool({
      name,
      kind,
      assessRisk: (input) => ({
        escalate: true,
        persistable: false,
        targetPath: String(input.path),
        ...(String(input.path).startsWith('/home/u/docs/') ? { runGrantFolder: '/home/u/docs' } : {}),
      }),
    });
    const calls = (...steps: Array<[string, string]>) => [
      ...steps.map(([name, file], i) => response({ toolCalls: [{ id: `call_${i}`, name, arguments: { path: file } }] })),
      response({ text: 'Done.' }),
    ];

    it('approves later reads in the folder but still asks for writes and other folders', async () => {
      const { registry } = makeRegistry(
        calls(['read_doc', '/home/u/docs/a.md'], ['read_doc', '/home/u/docs/sub/b.md'], ['write_doc', '/home/u/docs/c.md'], ['read_doc', '/home/u/other/d.md']),
        [grantable('read_doc', 'read'), grantable('write_doc', 'write')],
      );
      const record = registry.start({ objective: 'Read.', cwd: tempDir() });
      const prompts: string[] = [];
      for (const action of ['run', 'once', 'once'] as const) {
        const request = await nextPending(registry, record.id);
        prompts.push(String(request.input.path));
        if (action === 'run') { expect(request.runGrant).toEqual({ folder: '/home/u/docs', access: 'read' }); }
        registry.answerApproval(record.id, request.id, action);
      }
      const { matched } = await pullUntil(registry.events(record.id, 0), doneEvent);
      expect(matched!.event).toMatchObject({ status: 'completed' });
      expect(prompts).toEqual(['/home/u/docs/a.md', '/home/u/docs/c.md', '/home/u/other/d.md']);
    });

    it('refuses "run" for a call without a grantable folder', async () => {
      const { registry } = makeRegistry(calls(['read_doc', '/home/u/other/x.md']), [grantable('read_doc', 'read')]);
      const record = registry.start({ objective: 'Read.', cwd: tempDir() });
      const request = await nextPending(registry, record.id);
      expect(() => registry.answerApproval(record.id, request.id, 'run')).toThrow('cannot cover a folder');
      registry.answerApproval(record.id, request.id, 'deny');
    });

    it("keeps a child run's folder approval out of its parent", async () => {
      const { registry } = makeRegistry(
        calls(['read_doc', '/home/u/docs/a.md'], ['read_doc', '/home/u/docs/b.md']),
        [grantable('read_doc', 'read')],
      );
      const execution = { workspaceId: 'w', originDeviceId: 'home', executionDeviceId: 'home' };
      const parent = registry.start({ objective: 'Parent.', cwd: tempDir(), execution });
      const first = await nextPending(registry, parent.id);
      const child = registry.startChild(parent.id, { objective: 'Child.', cwd: tempDir(), execution: { ...execution, executionDeviceId: 'guest' } });
      const childRequest = await nextPending(registry, child.id);
      // Both scripted runs reuse call IDs, so answer the child by its own run.
      registry.answerApproval(child.id, childRequest.id, 'run');
      expect((await pullUntil(registry.events(child.id, 0), doneEvent)).matched!.event).toMatchObject({ status: 'completed' });

      registry.answerApproval(parent.id, first.id, 'once');
      const second = await nextPending(registry, parent.id);
      expect(second.input.path).toBe('/home/u/docs/b.md');
      registry.cancel(parent.id);
    });
  });

  it('cancel() while an approval is pending unblocks the run immediately', async () => {
    const { registry } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'write_note', arguments: {} }] }),
      response({ text: 'unreachable' }),
    ], [fakeTool({ name: 'write_note', kind: 'write' })]);

    const record = registry.start({ objective: 'Write.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    await pullUntil(stream, e => e.type === 'approval_request');

    // Default approval timeout is five minutes — if cancel did not resolve the
    // pending prompt, this drain would hang far past the test timeout.
    expect(registry.cancel(record.id)).toBe('running');
    const { matched: done } = await pullUntil(stream, doneEvent);
    expect(done!.event).toMatchObject({ type: 'done', status: 'cancelled' });
    expect(registry.require(record.id).status).toBe('cancelled');
    expect(registry.cancel(record.id)).toBe('cancelled'); // idempotent
  });

  it('steer() lands in the next iteration and emits a steering event', async () => {
    const { tool, release } = gatedTool('read_note');
    const { registry, engines } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'read_note', arguments: {} }] }),
      response({ text: 'Done with guidance.' }),
    ], [tool]);

    const record = registry.start({ objective: 'Read.', cwd: tempDir() });
    const stream = registry.events(record.id, 0);
    // Steer after iteration 1 is in flight so the note lands on iteration 2.
    const { seen: head } = await pullUntil(stream, e => e.type === 'tool_request');
    const kept = registry.steer(record.id, 'prefer the short answer');
    // A withdrawn note never reaches the model; one already read cannot be withdrawn.
    expect(registry.withdrawSteering(record.id, registry.steer(record.id, 'never mind'))).toBe(true);
    release();

    const events = [...head, ...await drain(stream)];
    const steering = events.filter(({ event }) => event.type === 'steering');
    expect(steering.map(({ event }) => event)).toEqual([expect.objectContaining({ type: 'steering', text: 'prefer the short answer' })]);
    expect(engines[0].requests[1].userContext?.join('\n')).toContain('prefer the short answer');
    expect(engines[0].requests[1].userContext?.join('\n')).not.toContain('never mind');
    expect(registry.withdrawSteering(record.id, kept)).toBe(false);

    expect(() => registry.steer(record.id, 'too late')).toThrow(/already finished/);
  });

  it('enforces the active-run limit', async () => {
    const { tool, release } = gatedTool('read_note');
    const { registry } = makeRegistry([
      response({ toolCalls: [{ id: 'call_0', name: 'read_note', arguments: {} }] }),
      response({ text: 'Done.' }),
    ], [tool], { maxActiveRuns: 1 });

    const record = registry.start({ objective: 'First.', cwd: tempDir() });
    try {
      registry.start({ objective: 'Second.', cwd: tempDir() });
      expect.unreachable('second start should have thrown');
    } catch (error) {
      expect((error as MarifoldError).code).toBe('RUN_LIMIT_EXCEEDED');
    }
    release();
    await drain(registry.events(record.id, 0));
    // With the first run finished, capacity frees up.
    const second = registry.start({ objective: 'Second.', cwd: tempDir() });
    release();
    await drain(registry.events(second.id, 0));
  });

  it('evicts finished runs after the TTL', async () => {
    const { registry } = makeRegistry([response({ text: 'Done.' })], [fakeTool()], { finishedRunTtlMs: 1 });
    const record = registry.start({ objective: 'Quick.', cwd: tempDir() });
    await drain(registry.events(record.id, 0));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(registry.list().some(run => run.id === record.id)).toBe(false);
    expect(registry.get(record.id)).toBeUndefined();
  });

  it('caps the event buffer and replays from firstSeq', async () => {
    const { registry } = makeRegistry([response({ text: 'Done.' })], [fakeTool()], { maxBufferedEvents: 2 });
    const record = registry.start({ objective: 'Quick.', cwd: tempDir() });
    // Wait for completion via polling the record (the live stream would race
    // the cap since early events drop out from under a slow subscriber).
    while (registry.require(record.id).status === 'running') {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    const events = await drain(registry.events(record.id, 0));
    expect(events).toHaveLength(2);
    const total = registry.require(record.id).eventCount;
    expect(events.map(e => e.seq)).toEqual([total - 1, total]);
    expect(events[events.length - 1].event.type).toBe('done');
  });

  it('rejects unknown runs and unknown approvals with typed errors', async () => {
    const { registry } = makeRegistry([response({ text: 'Done.' })], [fakeTool()]);
    const record = registry.start({ objective: 'Quick.', cwd: tempDir() });
    await drain(registry.events(record.id, 0));

    for (const call of [
      () => registry.require('run_nope'),
      () => registry.steer('run_nope', 'x'),
      () => registry.cancel('run_nope'),
      () => registry.answerApproval('run_nope', 'req', 'once'),
      () => registry.answerUserInput('run_nope', 'req', { answers: [] }),
    ]) {
      try {
        call();
        expect.unreachable('should have thrown');
      } catch (error) {
        expect((error as MarifoldError).code).toBe('RUN_NOT_FOUND');
      }
    }

    try {
      registry.answerApproval(record.id, 'req_bogus', 'once');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as MarifoldError).code).toBe('APPROVAL_NOT_FOUND');
    }

    try {
      registry.answerUserInput(record.id, 'req_bogus', { answers: [] });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as MarifoldError).code).toBe('USER_INPUT_NOT_FOUND');
    }
  });
});

describe('a run that cannot start', () => {
  it('reports the marifold error itself, and marks only unexpected failures as such', async () => {
    const codes: Array<[string, string]> = [];
    for (const failure of [new MarifoldError('SESSION_BUSY', 'A task is already running.'), new Error('boom')]) {
      const registry = new RunRegistry({
        runtime: { createAgentRunner: () => { throw failure; }, defaultProfile: () => 'default' },
      } as unknown as RunRegistryOptions);
      registries.push(registry);
      const run = registry.start({ objective: 'hi' });
      for await (const { event } of registry.events(run.id)) {
        if (event.type === 'error') { codes.push([event.code, event.message]); }
      }
    }
    expect(codes).toEqual([['SESSION_BUSY', 'A task is already running.'], ['RUN_PUMP_FAILED', 'Error: boom']]);
  });
});
