// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../src/api/client';
import { MarifoldApiError } from '../../src/api/client';
import type { ProfileDetail, RunRecord, SessionSummary } from '../../src/api/types';
import { useAgentController } from '../../src/screens/agent/useAgentController';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const profile: ProfileDetail = {
  name: 'prompt-maker',
  displayName: 'Prompt Maker',
  source: 'directory',
  instructionFormat: 'unified',
  legacyInstructionFiles: [],
  settings: { memories: true, mode: 'agent' },
  files: {
    instructions: { content: '' },
    profile: { content: '' },
    rules: { content: '' },
    custom: { content: '' },
    profileToml: { content: 'mode = "agent"' },
  },
};

describe('useAgentController session lifecycle', () => {
  it('blocks an already-open session and does not load its transcript', async () => {
    const request = vi.fn(async (method: string, path: string) => {
      if (path.endsWith('/lease')) {
        if (method === 'DELETE') { return { ok: true }; }
        throw new MarifoldApiError(409, { code: 'SESSION_BUSY', message: 'This session is in use in another page or terminal.' });
      }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path.startsWith('/v1/runs')) { return { runs: [] }; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'occupied' }, navigate, onUnauthorized }));
    await waitFor(() => expect(result.current.sessionBlocked).toBe(true));
    expect(request.mock.calls.some(([, path]) => path === '/v1/sessions/occupied')).toBe(false);
    expect(JSON.stringify(result.current.thread)).toContain('in use');
  });

  it('keeps an open session through transient renewal failures and blocks only when another client takes it', async () => {
    let renewal: 'ok' | 'offline' | 'busy' = 'ok';
    const request = vi.fn(async (method: string, path: string) => {
      if (path.endsWith('/lease')) {
        if (method === 'DELETE' || renewal === 'ok') { return { ok: true }; }
        if (renewal === 'offline') { throw new TypeError('Failed to fetch'); }
        throw new MarifoldApiError(409, { code: 'SESSION_BUSY', message: 'This session is in use in another page or terminal.' });
      }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      if (path === '/v1/sessions/held') { return { session: { turns: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Kept answer' }] } }; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    // Fake the renewal interval from the start; real time still advances for waitFor.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = renderHook(() => useAgentController({ client,
        route: { view: 'agent', profile: 'prompt-maker', session: 'held' }, navigate, onUnauthorized }));
      await waitFor(() => expect(result.current.thread.items).toHaveLength(2));
      renewal = 'offline'; // A network drop or service restart.
      await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
      expect(request.mock.calls.filter(([method, path]) => method === 'POST' && path.endsWith('/lease')).length).toBeGreaterThanOrEqual(2);
      expect(result.current.sessionBlocked).toBe(false);
      expect(result.current.thread.items).toHaveLength(2);
      renewal = 'busy'; // Another client took the expired lease.
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(result.current.sessionBlocked).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes over a session open on another device without releasing the new lease', async () => {
    let takenOver = false;
    const request = vi.fn(async (method: string, path: string, body?: unknown) => {
      if (path.endsWith('/lease')) {
        if (method === 'DELETE') { return { ok: true }; }
        if ((body as { takeover?: boolean } | undefined)?.takeover === true) { takenOver = true; return { ok: true }; }
        if (takenOver) { return { ok: true }; }
        throw new MarifoldApiError(409, { code: 'SESSION_BUSY', message: 'This session is in use in another page or terminal.' });
      }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      if (path === '/v1/sessions/shared') { return { session: { turns: [{ role: 'user', content: 'From the office' }, { role: 'assistant', content: 'Office answer' }] } }; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'shared' }, navigate, onUnauthorized }));
    await waitFor(() => expect(result.current.sessionBlocked).toBe(true));
    await act(async () => { await result.current.takeOverSession(); });
    await waitFor(() => expect(result.current.thread.items).toHaveLength(2));
    expect(result.current.sessionBlocked).toBe(false);
    expect(request).toHaveBeenCalledWith('POST', '/v1/sessions/shared/lease', { takeover: true });
    expect(request.mock.calls.filter(([method]) => method === 'DELETE')).toEqual([]);
  });

  it('reports the upload size until the host has created the run', async () => {
    let createRun!: () => void;
    const run: RunRecord = {
      id: 'run_upload', objective: 'Describe this', profile: 'prompt-maker', sessionId: 'session_upload', status: 'running',
      createdAt: '2026-10-09T00:00:00.000Z', eventCount: 0, pendingApprovals: [], pendingUserInputs: [],
    };
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path.startsWith('/v1/skills?')) { return { skills: [] } as never; }
        if (method === 'GET' && path.startsWith('/v1/sessions?')) { return { sessions: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions/session_upload') { throw new MarifoldApiError(404, { code: 'NOT_FOUND', message: 'new' }); }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/runs') {
          await new Promise<void>(resolve => { createRun = resolve; });
          return { run } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Promise<Response>(() => undefined),
      blob: async () => undefined,
    };
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_upload' }, navigate, onUnauthorized }));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));
    let send!: Promise<void>;
    act(() => { send = result.current.send('Describe this'); });
    await waitFor(() => expect(result.current.sendingBytes).toBe('Describe this'.length));
    act(() => createRun());
    await act(async () => { await send; });
    await waitFor(() => expect(result.current.sendingBytes).toBeUndefined());
  });

  it.each(['success', 'failure'] as const)('shows list loading until requests finish with %s', async outcome => {
    let finishProfiles!: (value: unknown) => void;
    let failProfiles!: (error: Error) => void;
    let finishSessions!: (value: unknown) => void;
    let failSessions!: (error: Error) => void;
    const profiles = new Promise((resolve, reject) => { finishProfiles = resolve; failProfiles = reject; });
    const sessions = new Promise((resolve, reject) => { finishSessions = resolve; failSessions = reject; });
    const request = vi.fn(async (_method: string, path: string) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
      if (path === '/v1/profiles') { return profiles; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return sessions; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker' },
      navigate, onUnauthorized,
    }));
    expect(result.current.profilesLoading).toBe(true);
    expect(result.current.sessionsLoading).toBe(true);
    await waitFor(() => expect(request.mock.calls.some(call => call[1].startsWith('/v1/sessions?'))).toBe(true));
    await act(async () => {
      if (outcome === 'success') { finishProfiles({ profiles: [profile] }); }
      else { failProfiles(new Error('Profiles unavailable')); }
    });
    expect(result.current.profilesLoading).toBe(false);
    expect(result.current.sessionsLoading).toBe(true);
    await act(async () => {
      if (outcome === 'success') { finishSessions({ sessions: [] }); }
      else { failSessions(new Error('Sessions unavailable')); }
    });
    expect(result.current.sessionsLoading).toBe(false);
  });

  it.each(['success', 'error'] as const)('keeps loading the selected session after a stale %s', async outcome => {
    let finishA!: (value: unknown) => void;
    let failA!: (error: Error) => void;
    let finishB!: (value: unknown) => void;
    const pendingA = new Promise((resolve, reject) => { finishA = resolve; failA = reject; });
    const pendingB = new Promise(resolve => { finishB = resolve; });
    const request = vi.fn(async (_method: string, path: string) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      if (path === '/v1/sessions/session-a') { return pendingA; }
      if (path === '/v1/sessions/session-b') { return pendingB; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session-a' },
      navigate, onUnauthorized,
    }));
    expect(result.current.sessionLoading).toBe(true);
    act(() => result.current.selectSession('session-b'));
    await act(async () => {
      if (outcome === 'success') { finishA({ session: { turns: [{ role: 'assistant', content: 'Old conversation' }] } }); }
      else { failA(new Error('Old request failed')); }
    });
    expect(result.current.sessionLoading).toBe(true);
    expect(result.current.thread.items).toEqual([]);
    await act(async () => finishB({ session: { turns: [{ role: 'assistant', content: 'Selected conversation' }] } }));
    expect(result.current.sessionLoading).toBe(false);
    expect(result.current.thread.items).toMatchObject([{ kind: 'assistant', markdown: 'Selected conversation' }]);
  });

  it.each(['empty', 'failure', 'leave'] as const)('clears session loading on %s', async outcome => {
    let resolveSession!: (value: unknown) => void;
    let rejectSession!: (error: Error) => void;
    const pending = new Promise((resolve, reject) => { resolveSession = resolve; rejectSession = reject; });
    const request = vi.fn(async (_method: string, path: string) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      if (path === '/v1/sessions/session-a') { return pending; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session-a' },
      navigate, onUnauthorized,
    }));
    expect(result.current.sessionLoading).toBe(true);
    if (outcome === 'leave') { act(() => result.current.showProfiles()); }
    await act(async () => {
      if (outcome === 'failure') { rejectSession(new Error('Bridge unavailable')); }
      else { resolveSession({ session: { turns: outcome === 'empty' ? [] : [{ role: 'assistant', content: 'Stale' }] } }); }
    });
    expect(result.current.sessionLoading).toBe(false);
    if (outcome === 'failure') { expect(result.current.thread.items).toMatchObject([{ kind: 'notice', text: 'Bridge unavailable' }]); }
    else { expect(result.current.thread.items).toEqual([]); }
  });

  it.each(['', '/v1/workspaces/guest'])('keeps the open %s transcript unchanged until reopened', async (baseUrl) => {
    let turns = [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Original answer' }];
    const request = vi.fn(async (_method: string, path: string) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [{ id: 'session-a' }] }; }
      if (path === '/v1/runs' || path.startsWith('/v1/runs?')) { return { runs: [] }; }
      if (path === '/v1/sessions/session-a') { return { session: { turns } }; }
      if (path === '/v1/sessions/session-b') { return { session: { turns: [] } }; }
      throw new Error(`Unexpected request: ${path}`);
    });
    const client = { baseUrl, request } as unknown as ApiClient;
    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({ client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session-a' },
      navigate, onUnauthorized,
    }));
    await waitFor(() => expect(result.current.thread.items).toHaveLength(2));
    const original = result.current.thread.items;
    const sessionReads = () => request.mock.calls.filter(([, path]) => path === '/v1/sessions/session-a').length;
    const reads = sessionReads();
    turns = [...turns, { role: 'user', content: 'From another device' }];
    for (let i = 0; i < 3; i++) {
      await act(async () => { window.dispatchEvent(new CustomEvent('marifold-workspace-changed', { detail: baseUrl })); });
      expect(result.current.thread.items).toBe(original);
      expect(sessionReads()).toBe(reads);
    }
    vi.useFakeTimers();
    const runReads = request.mock.calls.filter(([, path]) => path === '/v1/runs').length;
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(request.mock.calls.filter(([, path]) => path === '/v1/runs')).toHaveLength(runReads);
      expect(result.current.thread.items).toBe(original);
    } finally {
      vi.useRealTimers();
    }
    act(() => result.current.selectSession('session-b'));
    await waitFor(() => expect(result.current.thread.items).toHaveLength(0));
    act(() => result.current.selectSession('session-a'));
    await waitFor(() => expect(result.current.thread.items).toHaveLength(3));
    expect(result.current.thread.items[2]).toMatchObject({ text: 'From another device' });
  });

  it('restores independent mode and effort choices per conversation and respects profile pins', async () => {
    const { useModelMode } = await import('../../src/screens/agent/useModelMode');
    const { result, rerender } = renderHook(({ session, pinned }) =>
      useModelMode('test-host', 'writer', session, pinned ? { memories: true, provider: 'other', model: 'pin' } : profile.settings, false),
      { initialProps: { session: 'a', pinned: false } });
    act(() => result.current.setModels({
      default: { provider: 'local', model: 'small' }, options: ['local/small', 'cloud/org/large'],
      modes: { dailyDeep: true, workDeep: false, startInWork: false, workModel: 'cloud/org/large' },
    }));
    act(() => result.current.mode.select(true));
    expect(result.current).toMatchObject({ modelChoice: 'cloud/org/large', deep: false });
    act(() => result.current.setDeep(true));
    rerender({ session: 'b', pinned: false });
    expect(result.current.mode).toMatchObject({ work: false, effective: 'local/small' });
    act(() => result.current.mode.select(false));
    rerender({ session: 'a', pinned: false });
    expect(result.current).toMatchObject({ modelChoice: 'cloud/org/large', deep: true });
    act(() => result.current.mode.select(true));
    expect(result.current.deep).toBe(false);
    rerender({ session: 'a', pinned: true });
    expect(result.current.modelChoice).toBeUndefined();
    expect(result.current.mode.effective).toBe('other/pin');
  });

  it('runs /commands against the live controller state', async () => {
    const request = vi.fn(async (method: string, path: string, _body?: unknown) => {
      if (path.endsWith('/lease')) { return { ok: true }; }
      if (path === '/v1/profiles') { return { profiles: [profile] }; }
      if (path === '/v1/models') { return { default: {}, options: [] }; }
      if (path === '/v1/profiles/prompt-maker') { return { profile }; }
      if (path.startsWith('/v1/skills?')) { return { skills: [] }; }
      if (path.startsWith('/v1/sessions?')) { return { sessions: [] }; }
      if (path.startsWith('/v1/runs')) { return { runs: [] }; }
      if (method === 'POST' && path === '/v1/profiles/prompt-maker/memories') { return { memories: [] }; }
      if (method === 'PATCH' && path === '/v1/config') { return { config: { default: { profile: 'default', deep: true } } }; }
      throw new Error(`Unexpected request: ${method} ${path}`);
    });
    const client = { request } as unknown as ApiClient;
    // Stable props, as App passes them: a new onUnauthorized per render would
    // re-run the profile effect.
    const options = { client, route: { view: 'agent' as const, profile: 'prompt-maker' }, navigate: vi.fn(), onUnauthorized: vi.fn() };
    const { result } = renderHook(() => useAgentController(options));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));
    const thread = () => JSON.stringify(result.current.thread);
    act(() => { void result.current.send('/deep'); });
    await waitFor(() => expect(result.current.deep).toBe(true));
    expect(request).not.toHaveBeenCalledWith('PATCH', '/v1/config', expect.anything());
    act(() => { void result.current.send('/model xai/grok-4.5'); });
    await waitFor(() => expect(thread()).toContain('Model set to xai/grok-4.5.'));
    act(() => { void result.current.send('/status'); });
    await waitFor(() => expect(thread()).toContain('Model: xai/grok-4.5'));
    expect(thread()).toContain('Deep on for this conversation.');
    expect(thread()).toContain('Deep: on');
    act(() => { void result.current.send('/remember I prefer tea'); });
    await waitFor(() => expect(thread()).toContain('Saved to memory.'));
    expect(request).toHaveBeenCalledWith('POST', '/v1/profiles/prompt-maker/memories', { text: 'I prefer tea' });
  });

  it('keeps the root Agent route on the profile picker', async () => {
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async () => undefined,
    };
    const navigate = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent' },
      navigate,
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    expect(result.current.profileName).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('creates the first draft session from a profile with no selected session', async () => {
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path.startsWith('/v1/sessions?')) { return { sessions: [] } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async () => undefined,
    };
    const navigate = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker' },
      navigate,
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));
    act(() => result.current.newSession());

    expect(result.current.sessionId).toEqual(expect.any(String));
    expect(navigate).toHaveBeenCalledWith({
      view: 'agent',
      profile: 'prompt-maker',
      session: result.current.sessionId,
    });
  });

  it('creates a draft session when randomUUID is unavailable on an insecure origin', async () => {
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new DOMException('randomUUID is unavailable', 'SecurityError');
    });
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path.startsWith('/v1/sessions?')) { return { sessions: [] } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async () => undefined,
    };
    const navigate = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker' },
      navigate,
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));
    act(() => result.current.newSession());

    expect(result.current.sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(navigate).toHaveBeenCalledWith({
      view: 'agent',
      profile: 'prompt-maker',
      session: result.current.sessionId,
    });
  });

  it('aborts an explicit chat-mode Skill response and closes its partial assistant turn', async () => {
    let streamSignal: AbortSignal | undefined;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path.startsWith('/v1/sessions?')) { return { sessions: [] } as never; }
        if (method === 'POST' && path === '/v1/skills/resolve') {
          return {
            invocation: {
              name: 'legacy-chat',
              userTurn: '$legacy-chat Keep this concise',
              prompt: 'Keep this concise',
              instructions: ['Answer concisely.'],
              mode: 'chat',
              missing: [],
              usage: '$legacy-chat <text>',
            },
          } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async (path, init) => {
        expect(path).toBe('/v1/chat/stream');
        streamSignal = init?.signal;
        return new Promise<Response>((_resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      },
      blob: async () => undefined,
    };
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));

    let send!: Promise<void>;
    act(() => { send = result.current.send('$legacy-chat Keep this concise'); });
    await waitFor(() => expect(result.current.responding).toBe(true));

    let stop!: Promise<boolean>;
    act(() => { stop = result.current.stop(); });
    const stopped = await stop;
    await send;

    expect(stopped).toBe(true);
    expect(streamSignal?.aborted).toBe(true);
    expect(result.current.responding).toBe(false);
    expect(result.current.thread.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'assistant', streaming: false }),
    ]));
    expect(result.current.thread.items).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'notice', tone: 'error' }),
    ]));
  });

  it('cancels the live agent run selected by the composer', async () => {
    const legacyChatProfile: ProfileDetail = {
      ...profile,
      settings: { ...profile.settings, mode: 'chat' },
    };
    let releaseRun!: () => void;
    const runFinished = new Promise<void>(resolve => { releaseRun = resolve; });
    let cancelledPath: string | undefined;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path, body) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [legacyChatProfile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile: legacyChatProfile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path.startsWith('/v1/sessions?')) { return { sessions: [] } as never; }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/runs') {
          const input = body as { objective: string; sessionId: string };
          return {
            run: {
              id: 'run_stop',
              objective: input.objective,
              profile: 'prompt-maker',
              sessionId: input.sessionId,
              status: 'running',
              createdAt: '2026-08-20T00:00:00.000Z',
              eventCount: 0,
              pendingApprovals: [],
              pendingUserInputs: [],
            },
          } as never;
        }
        if (method === 'POST' && path === '/v1/runs/run_stop/cancel') {
          cancelledPath = path;
          releaseRun();
          return { status: 'cancelled' } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async path => {
        expect(path).toBe('/v1/runs/run_stop/events');
        await runFinished;
        return new Response(
          `id: 1\nevent: done\ndata: ${JSON.stringify({ type: 'done', taskId: 'task_stop', status: 'cancelled' })}\n\n`,
          { status: 200 },
        );
      },
      blob: async () => undefined,
    };
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));
    await waitFor(() => expect(result.current.profileDetail?.settings.mode).toBe('chat'));

    let send!: Promise<void>;
    act(() => { send = result.current.send('Run until stopped'); });
    await send;
    await waitFor(() => expect(result.current.responding).toBe(true));
    let stop!: Promise<boolean>;
    act(() => { stop = result.current.stop(); });
    expect(await stop).toBe(true);

    expect(cancelledPath).toBe('/v1/runs/run_stop/cancel');
    await waitFor(() => expect(result.current.responding).toBe(false));
  });

  it('shows a pending new session, then replaces it from the server when the run completes', async () => {
    let releaseStream!: () => void;
    const streamReleased = new Promise<void>(resolve => { releaseStream = resolve; });
    let serverHasSession = false;
    const durable: SessionSummary = {
      id: 'session_new',
      profileName: 'prompt-maker',
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-22T00:00:01.000Z',
      turnCount: 2,
      preview: 'My first prompt',
    };
    const run: RunRecord = {
      id: 'run_1',
      objective: 'My first prompt',
      profile: 'prompt-maker',
      sessionId: 'session_new',
      status: 'running',
      createdAt: '2026-07-22T00:00:00.000Z',
      eventCount: 0,
      pendingApprovals: [],
      pendingUserInputs: [],
    };

    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/status') {
          return { service: 'marifold', apiVersion: 'v1', configPath: '', foundConfig: true, default: { profile: 'prompt-maker' } } as never;
        }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: serverHasSession ? [durable] : [] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_new') {
          throw new MarifoldApiError(404, { code: 'NOT_FOUND', message: 'not persisted yet' });
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/runs') { return { run } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async path => {
        expect(path).toBe('/v1/runs/run_1/events');
        await streamReleased;
        serverHasSession = true;
        const done = { type: 'done', taskId: 'task_1', status: 'completed' };
        return new Response(`id: 1\nevent: done\ndata: ${JSON.stringify(done)}\n\n`, { status: 200 });
      },
      blob: async () => undefined,
    };

    const navigate = vi.fn();
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_new' },
      navigate,
      onUnauthorized,
    }));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));

    act(() => {
      result.current.newSession();
      result.current.newSession();
    });
    expect(result.current.sessionId).toBe('session_new');
    expect(navigate).not.toHaveBeenCalled();

    let send!: Promise<void>;
    act(() => { send = result.current.send('My first prompt'); });
    await send;
    await waitFor(() => expect(result.current.sessions[0]?.id).toBe('session_new'));
    expect(result.current.sessions[0]).toMatchObject({
      id: 'session_new',
      preview: 'My first prompt',
      turnCount: 1,
    });
    act(() => result.current.newSession());
    expect(result.current.sessionId).toBe('session_new');
    expect(navigate).not.toHaveBeenCalled();

    act(() => releaseStream());
    await waitFor(() => expect(result.current.sessions[0]).toEqual(durable));

    act(() => result.current.newSession());
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith({
      view: 'agent',
      profile: 'prompt-maker',
      session: expect.not.stringMatching(/^session_new$/),
    });
  });

  it('resolves a $skill once and starts a lean run with authoritative instructions', async () => {
    let releaseStream!: () => void;
    const streamReleased = new Promise<void>(resolve => { releaseStream = resolve; });
    const run: RunRecord = {
      id: 'run_skill',
      objective: 'summer morning',
      profile: 'prompt-maker',
      sessionId: 'session_skill',
      status: 'running',
      createdAt: '2026-07-24T00:00:00.000Z',
      eventCount: 0,
      pendingApprovals: [],
      pendingUserInputs: [],
    };
    let runBody: Record<string, unknown> | undefined;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path, body) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/status') {
          return { service: 'marifold', apiVersion: 'v1', configPath: '', foundConfig: true, default: { profile: 'prompt-maker' } } as never;
        }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') {
          return { skills: [{ name: 'make-prompt', description: 'Make a prompt', usage: '$make-prompt <text>' }] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: [] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_skill') {
          throw new MarifoldApiError(404, { code: 'NOT_FOUND', message: 'not persisted yet' });
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/skills/resolve') {
          expect(body).toEqual({
            invocation: '$make-prompt "summer morning"',
            profile: 'prompt-maker',
          });
          return {
            invocation: {
              name: 'make-prompt',
              userTurn: '$make-prompt "summer morning"',
              prompt: 'summer morning',
              instructions: [
                'Transform summer morning into a final prompt.',
                'Bundled files are in the profile skill directory.',
              ],
              mode: 'agent',
              missing: [],
              usage: '$make-prompt <text>',
            },
          } as never;
        }
        if (method === 'POST' && path === '/v1/runs') {
          runBody = body as Record<string, unknown>;
          return { run } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async path => {
        expect(path).toBe('/v1/runs/run_skill/events');
        await streamReleased;
        const done = { type: 'done', taskId: 'task_skill', status: 'completed' };
        return new Response(`id: 1\nevent: done\ndata: ${JSON.stringify(done)}\n\n`, { status: 200 });
      },
      blob: async () => undefined,
    };
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_skill' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));

    let send!: Promise<void>;
    act(() => { send = result.current.send('$make-prompt "summer morning"'); });
    await send;

    expect(runBody).toMatchObject({
      objective: 'summer morning',
      userTurn: '$make-prompt "summer morning"',
      instructions: [
        'Transform summer morning into a final prompt.',
        'Bundled files are in the profile skill directory.',
      ],
      lean: true,
      profile: 'prompt-maker',
      sessionId: 'session_skill',
    });
    act(() => releaseStream());
  });

  it('runs a chat-mode skill without replaying earlier session turns', async () => {
    let chatBody: Record<string, unknown> | undefined;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/status') {
          return { service: 'marifold', apiVersion: 'v1', configPath: '', foundConfig: true, default: { profile: 'prompt-maker' } } as never;
        }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: [] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_chat_skill') {
          throw new MarifoldApiError(404, { code: 'NOT_FOUND', message: 'not persisted yet' });
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/skills/resolve') {
          return {
            invocation: {
              name: 'make-short-prompt',
              userTurn: '$make-short-prompt "summer morning"',
              prompt: 'summer morning',
              instructions: ['Return one concise prompt.'],
              mode: 'chat',
              missing: [],
              usage: '$make-short-prompt <text>',
            },
          } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async (path, init) => {
        expect(path).toBe('/v1/chat/stream');
        chatBody = init?.body as Record<string, unknown>;
        return new Response(
          'event: chunk\ndata: {"text":"Concise prompt."}\n\nevent: done\ndata: {}\n\n',
          { status: 200 },
        );
      },
      blob: async () => undefined,
    };
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_chat_skill' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));
    await waitFor(() => expect(result.current.profileDetail?.name).toBe('prompt-maker'));

    let send!: Promise<void>;
    act(() => { send = result.current.send('$make-short-prompt "summer morning"'); });
    await send;

    expect(chatBody).toMatchObject({
      prompt: 'summer morning',
      userTurn: '$make-short-prompt "summer morning"',
      instructions: ['Return one concise prompt.'],
      isolated: true,
      sessionId: 'session_chat_skill',
    });
  });

  it('rehydrates persisted image and inlined file attachments when a session is reopened', async () => {
    const summary: SessionSummary = {
      id: 'session_image',
      profileName: 'prompt-maker',
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-22T00:00:01.000Z',
      turnCount: 2,
      preview: 'Describe this',
    };
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: [summary] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_image') {
          return {
            session: {
              ...summary,
              turns: [
                {
                  role: 'user',
                  content: 'Describe this\n\nAttached file: brief.docx\n```\nProject brief\n```',
                  timestamp: '2026-07-22T00:00:00.000Z',
                  attachments: [{
                    kind: 'image',
                    mediaType: 'image/png',
                    ref: { userTurnIndex: 0, attachmentIndex: 0 },
                  }],
                },
                {
                  role: 'assistant',
                  content: 'A portrait.',
                  timestamp: '2026-07-22T00:00:01.000Z',
                  responseMetrics: {
                    mode: 'chat',
                    provider: 'xai',
                    model: 'grok-4.5',
                    deep: true,
                    startedAt: '2026-07-22T00:00:00.000Z',
                    finishedAt: '2026-07-22T00:00:18.000Z',
                    latencyMs: 18_000,
                    usage: { totalTokens: 7_600 },
                  },
                },
              ],
            },
          } as never;
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async path => path.endsWith('/attachments/0/0')
        ? new Blob(['image-bytes'], { type: 'image/png' })
        : undefined,
    };

    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_image' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.thread.items).toHaveLength(2));
    expect(result.current.thread.items[0]).toMatchObject({
      kind: 'user',
      text: 'Describe this',
      attachments: [
        {
          kind: 'image',
          name: 'Image 1',
          sourcePath: '/v1/sessions/session_image/attachments/0/0',
        },
        {
          kind: 'text',
          name: 'brief.docx',
          content: 'Project brief',
          officeKind: 'word',
        },
      ],
    });
    expect(result.current.thread.items[1]).toMatchObject({
      kind: 'assistant',
      markdown: 'A portrait.',
      responseMeta: {
        startedAt: '2026-07-22T00:00:00.000Z',
        finishedAt: '2026-07-22T00:00:18.000Z',
        latencyMs: 18_000,
        usage: { totalTokens: 7_600 },
      },
    });
  });

  it('updates session actions and leaves a deleted selected session safely', async () => {
    const summary: SessionSummary = {
      id: 'session_actions',
      profileName: 'prompt-maker',
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-22T00:00:01.000Z',
      turnCount: 2,
      preview: 'Original prompt',
    };
    let current = summary;
    let deleted = false;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path, body) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: deleted ? [] : [current] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_actions') {
          return {
            session: {
              ...current,
              turns: [
                { role: 'user', content: 'Original prompt', timestamp: current.createdAt },
                { role: 'assistant', content: 'Original answer', timestamp: current.updatedAt },
              ],
            },
          } as never;
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'PATCH' && path === '/v1/sessions/session_actions') {
          current = { ...current, ...(body as Partial<SessionSummary>) };
          return { session: { ...current, turns: [] } } as never;
        }
        if (method === 'DELETE' && path === '/v1/sessions/session_actions') {
          deleted = true;
          return { deleted: true } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async () => undefined,
    };
    const navigate = vi.fn();
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_actions' },
      navigate,
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    let rename!: Promise<boolean>;
    act(() => { rename = result.current.renameSession('session_actions', 'Renamed session'); });
    expect(await rename).toBe(true);
    await waitFor(() => expect(result.current.sessions[0]?.title).toBe('Renamed session'));

    let pin!: Promise<boolean>;
    act(() => { pin = result.current.setSessionPinned('session_actions', true); });
    expect(await pin).toBe(true);
    await waitFor(() => expect(result.current.sessions[0]?.pinned).toBe(true));

    let remove!: Promise<boolean>;
    act(() => { remove = result.current.deleteSession('session_actions'); });
    expect(await remove).toBe(true);
    await waitFor(() => expect(result.current.sessions).toEqual([]));
    expect(result.current.sessionId).toBeUndefined();
    expect(result.current.thread.items).toEqual([]);
    expect(navigate).toHaveBeenLastCalledWith({ view: 'agent', profile: 'prompt-maker' });
  });

  it('replaces a durable exchange without dropping later turns', async () => {
    const summary: SessionSummary = {
      id: 'session_edit',
      profileName: 'prompt-maker',
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-22T00:00:06.000Z',
      turnCount: 6,
      preview: 'Conversation 1',
    };
    const run: RunRecord = {
      id: 'run_edit',
      objective: 'Updated conversation 2',
      profile: 'prompt-maker',
      sessionId: 'session_edit',
      status: 'running',
      createdAt: '2026-07-22T00:01:00.000Z',
      eventCount: 0,
      pendingApprovals: [],
      pendingUserInputs: [],
    };
    let edited = false;
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path, body) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: [summary] } as never;
        }
        if (method === 'GET' && path === '/v1/sessions/session_edit') {
          return {
            session: {
              ...summary,
              turns: [
                { role: 'user', content: 'Conversation 1', timestamp: '2026-07-22T00:00:00.000Z' },
                { role: 'assistant', content: 'Answer 1', timestamp: '2026-07-22T00:00:01.000Z' },
                {
                  role: 'user',
                  content: edited ? 'Updated conversation 2' : 'Conversation 2',
                  timestamp: '2026-07-22T00:00:02.000Z',
                  attachments: [{ kind: 'image', mediaType: 'image/png', data: 'AAA' }],
                },
                {
                  role: 'assistant',
                  content: edited ? 'Updated answer 2' : 'Answer 2',
                  timestamp: '2026-07-22T00:00:03.000Z',
                },
                { role: 'user', content: 'Conversation 3', timestamp: '2026-07-22T00:00:04.000Z' },
                { role: 'assistant', content: 'Answer 3', timestamp: '2026-07-22T00:00:05.000Z' },
              ],
            },
          } as never;
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [] } as never; }
        if (method === 'POST' && path === '/v1/runs') {
          expect(body).toMatchObject({
            objective: 'Updated conversation 2',
            sessionId: 'session_edit',
            replaceUserTurnIndex: 1,
            images: [{ data: 'AAA', mediaType: 'image/png' }],
          });
          return { run } as never;
        }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async path => {
        expect(path).toBe('/v1/runs/run_edit/events');
        edited = true;
        const done = { type: 'done', taskId: 'task_edit', status: 'completed' };
        return new Response(`id: 1\nevent: done\ndata: ${JSON.stringify(done)}\n\n`, { status: 200 });
      },
      blob: async () => undefined,
    };

    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: 'session_edit' },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));
    await waitFor(() => expect(result.current.thread.items).toHaveLength(6));
    const target = result.current.thread.items.find(
      item => item.kind === 'user' && item.text === 'Conversation 2',
    );
    if (!target) { throw new Error('missing editable turn'); }

    let replacement!: Promise<boolean>;
    act(() => { replacement = result.current.resendEdited(target.id, 'Updated conversation 2'); });
    const replaced = await replacement;

    expect(replaced).toBe(true);
    await waitFor(() => {
      const userTexts = result.current.thread.items.flatMap(item => item.kind === 'user' ? [item.text] : []);
      expect(userTexts).toEqual(['Conversation 1', 'Updated conversation 2', 'Conversation 3']);
      const assistantTexts = result.current.thread.items.flatMap(
        item => item.kind === 'assistant' ? [item.markdown] : [],
      );
      expect(assistantTexts).toEqual(['Answer 1', 'Updated answer 2', 'Answer 3']);
    });
  });

  it('keeps a dismissed catch-up run hidden when the session is reopened', async () => {
    const first: SessionSummary = {
      id: 'session_first',
      profileName: 'prompt-maker',
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-22T00:00:01.000Z',
      turnCount: 2,
      preview: 'First session',
    };
    const second: SessionSummary = {
      ...first,
      id: 'session_second',
      createdAt: '2026-07-22T00:01:00.000Z',
      updatedAt: '2026-07-22T00:01:01.000Z',
      preview: 'Second session',
    };
    const finished: RunRecord = {
      id: 'run_away',
      objective: 'An unmatched run',
      profile: 'prompt-maker',
      sessionId: first.id,
      status: 'completed',
      createdAt: '2026-07-22T00:02:00.000Z',
      finishedAt: '2026-07-22T00:02:05.000Z',
      eventCount: 2,
      pendingApprovals: [],
      pendingUserInputs: [],
    };
    const client: ApiClient = {
      baseUrl: '',
      request: async (method, path) => {
        if (path.endsWith('/lease')) { return { ok: true } as never; }
        if (method === 'GET' && path === '/v1/profiles') { return { profiles: [profile] } as never; }
        if (method === 'GET' && path === '/v1/models') { return { default: {}, options: [] } as never; }
        if (method === 'GET' && path === '/v1/profiles/prompt-maker') { return { profile } as never; }
        if (method === 'GET' && path === '/v1/skills?profile=prompt-maker') { return { skills: [] } as never; }
        if (method === 'GET' && path === '/v1/sessions?limit=100&profile=prompt-maker&archived=false') {
          return { sessions: [first, second] } as never;
        }
        if (method === 'GET' && (path === `/v1/sessions/${first.id}` || path === `/v1/sessions/${second.id}`)) {
          const summary = path.endsWith(first.id) ? first : second;
          return {
            session: {
              ...summary,
              turns: [
                { role: 'user', content: summary.preview, timestamp: summary.createdAt },
                { role: 'assistant', content: 'Done.', timestamp: summary.updatedAt },
              ],
            },
          } as never;
        }
        if (method === 'GET' && (path === '/v1/runs' || path.startsWith('/v1/runs?'))) { return { runs: [finished] } as never; }
        throw new Error(`Unexpected request: ${method} ${path}`);
      },
      stream: async () => new Response(),
      blob: async () => undefined,
    };
    const { result } = renderHook(() => useAgentController({
      client,
      route: { view: 'agent', profile: 'prompt-maker', session: first.id },
      navigate: vi.fn(),
      onUnauthorized: vi.fn(),
    }));

    await waitFor(() => expect(result.current.thread.catchUp.map(run => run.id)).toEqual(['run_away']));
    act(() => result.current.dismissCatchUp());
    expect(result.current.thread.catchUp).toEqual([]);

    act(() => result.current.selectSession(second.id));
    await waitFor(() => expect(result.current.sessionId).toBe(second.id));
    act(() => result.current.selectSession(first.id));
    await waitFor(() => expect(result.current.sessionId).toBe(first.id));
    await waitFor(() => expect(result.current.thread.items).toHaveLength(2));
    expect(result.current.thread.catchUp).toEqual([]);
  });
});
