import { localStun } from '../../core/tests/helpers/LocalStun';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('@marifold/core'))('sharp');
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArtifactLibrary, ArtifactWebRtc, DeviceExecution, encryptSudoPassword, resolveAgentConfig } from '@marifold/core';
import { createBridge } from '../../../apps/bridge/src';
import { createMarifoldService } from '../src';
import { remoteExecution, workspaceApiPath, workspaceHostOnlyRequest } from '../src/WorkspaceRoutes';
import { cleanupTempDirs, fixtureLoadedConfig, tempDir } from './helpers';

const servers: FastifyInstance[] = [];
const generatedRuns: string[] = [];
const stopStun: Array<() => void> = [];
const bridges: ReturnType<typeof createBridge>[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) { await s.close(); }
  for (const b of bridges.splice(0)) {
    b.closeAllConnections();
    b.close();
  }
  for (const stop of stopStun.splice(0)) { stop(); }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const dir of generatedRuns.splice(0)) { fs.rmSync(dir, { recursive: true, force: true }); }
  cleanupTempDirs();
});
function service(dir: string, guest = false) {
  const config = fixtureLoadedConfig(dir, {
    agent: resolveAgentConfig({ toolMode: 'control-block' }),
    ...(guest
      ? {
          providers: {},
          models: { options: [] },
          default: { profile: 'default', provider: '', model: '', deep: false },
        }
      : {}),
  });
  const server = createMarifoldService({ loadedConfig: config, scheduler: false });
  servers.push(server);
  return server;
}
async function bridge() {
  const b = createBridge({ registrationToken: 'a'.repeat(32), database: ':memory:' });
  bridges.push(b);
  await new Promise<void>((r) => b.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(b.address() as { port: number }).port}`;
}
async function post(s: FastifyInstance, url: string, payload: object) {
  const r = await s.inject({ method: 'POST', url, payload });
  if (r.statusCode >= 400) { throw new Error(r.body); }
  return r.json();
}
async function paired(executor = false) {
  const hostDir = tempDir();
  const guestDir = tempDir();
  const host = service(hostDir);
  const guest = service(guestDir, true);
  const url = await bridge();
  const created = await post(host, '/v1/workspaces', {
    name: 'Home',
    bridgeUrl: url,
    registrationToken: 'a'.repeat(32),
  });
  const joined = await post(guest, '/v1/workspaces/join', { bridgeUrl: url, invitation: created.invitation, executor });
  return {
    host,
    guest,
    hostDir,
    guestDir,
    url,
    id: joined.workspace.id,
    hostDevice: created.workspace.hostDeviceId,
    device: joined.workspace.deviceId,
    prefix: `/v1/workspaces/${joined.workspace.id}/api`,
  };
}
describe('device-hosted workspaces', () => {
  it('serves the host\'s artifact library to a guest, its views re-issued under the guest\'s origin', async () => {
    const p = await paired();
    const seed = new ArtifactLibrary(path.join(p.hostDir, 'artifacts'));
    const page = seed.create({ title: 'AI News', files: [{ path: 'index.html', data: Buffer.from('<img src="my chart.svg">') }, { path: 'my chart.svg', data: Buffer.from('<svg/>') }] });
    try {
      const listed = await p.guest.inject({ method: 'GET', url: `${p.prefix}/v1/artifacts` });
      expect(listed.json().artifacts.map((item: { id: string }) => item.id)).toEqual([page.id]);
      const view = (await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/artifacts/${page.id}/view`, payload: {} })).json();
      expect(view).toMatchObject({ entry: 'index.html', kind: 'html', version: 1 });
      expect(view.entryPath).toBe(`${view.path}index.html`);
      expect(view.files).toContain('index.html');

      // The guest's own ticket, served without its token to the sandboxed frame.
      const frame = { origin: 'null', host: '127.0.0.1:32141' };
      const entry = await p.guest.inject({ method: 'GET', url: view.entryPath, headers: frame });
      expect(entry.statusCode, entry.body).toBe(200);
      expect(entry.body).toContain('my chart.svg');
      expect(String(entry.headers['content-security-policy'])).toContain(`script-src http://127.0.0.1:32141${view.path} `);
      const image = await p.guest.inject({ method: 'GET', url: `${view.path}my%20chart.svg`, headers: frame });
      expect(image.statusCode, image.body).toBe(200);
      expect(image.headers['content-type']).toBe('image/svg+xml');
      expect((await p.guest.inject({ method: 'GET', url: `${view.path}missing.js`, headers: frame })).statusCode).toBe(404);
      // A host ticket is not a guest ticket.
      expect((await p.guest.inject({ method: 'GET', url: `/v1/artifact-views/${'b'.repeat(48)}/index.html`, headers: frame })).statusCode).toBe(403);
    } finally {
      seed.close();
    }
    expect(workspaceApiPath('GET', '/v1/artifact-folders')).toBe(true);
    expect(workspaceApiPath('GET', `/v1/artifact-views/${'a'.repeat(48)}/img/a%20b.png`)).toBe(true);
    expect(workspaceApiPath('POST', `/v1/artifact-views/${'a'.repeat(48)}/index.html`)).toBe(false);
    expect(workspaceApiPath('GET', `/v1/artifact-views/${'a'.repeat(48)}/%2e%2e/x`)).toBe(false);
    expect(workspaceApiPath('GET', '/v1/artifact-views/short/index.html')).toBe(false);
  });

  it('hosts on the bridge this device deployed without exposing its saved token', async () => {
    const home = tempDir();
    vi.stubEnv('HOME', home);
    const host = service(tempDir());
    const url = await bridge();
    const deploy = path.join(home, '.marifold', 'bridge', 'cloudflare');
    fs.mkdirSync(deploy, { recursive: true });
    fs.writeFileSync(path.join(deploy, 'deployment.json'), JSON.stringify({ url: `${url}/` }));
    fs.writeFileSync(path.join(deploy, 'registration-token'), `${'a'.repeat(32)}\n`);
    const listed = await host.inject({ method: 'GET', url: '/v1/workspaces' });
    expect(listed.json().savedBridgeUrl).toBe(url);
    expect(listed.body).not.toContain('a'.repeat(32));
    const other = await host.inject({ method: 'POST', url: '/v1/workspaces', payload: { name: 'Home', bridgeUrl: 'http://127.0.0.1:9' } });
    expect(other.statusCode).toBe(400);
    const created = await post(host, '/v1/workspaces', { name: 'Home', bridgeUrl: url });
    expect(created.invitation).toBeTruthy();
  });
  it.each(['host', 'guest'] as const)('preserves session ownership through the %s workspace facade', async device => {
    const p = await paired();
    const facade = p[device];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      return new Response(JSON.stringify({ message: { content: 'Hello.' }, done: true, done_reason: 'stop' }),
        { headers: { 'content-type': 'application/json' } });
    }));
    const owner = { 'x-marifold-session-owner': 'web' };
    const other = { 'x-marifold-session-owner': 'terminal' };
    const session = `${p.prefix}/v1/sessions/owned-session`;
    const lease = `${session}/lease`;
    for (let renewal = 0; renewal < 2; renewal++) {
      const response = await facade.inject({ method: 'POST', url: lease, headers: owner });
      expect(response.statusCode, response.body).toBe(200);
    }
    const sent = await facade.inject({ method: 'POST', url: `${p.prefix}/v1/ask`, headers: owner,
      payload: { sessionId: 'owned-session', prompt: 'Hello' } });
    expect(sent.statusCode, sent.body).toBe(200);
    const readable = await facade.inject({ method: 'GET', url: session, headers: owner });
    expect(readable.statusCode, readable.body).toBe(200);
    const blocked = await facade.inject({ method: 'POST', url: lease, headers: other });
    expect(blocked.json().error.code).toBe('SESSION_BUSY');
    const hostBlocked = await p.host.inject({ method: 'GET', url: '/v1/sessions/owned-session', headers: other });
    expect(hostBlocked.json().error.code).toBe('SESSION_BUSY');
    const sendBlocked = await facade.inject({ method: 'POST', url: `${p.prefix}/v1/ask`, headers: other,
      payload: { sessionId: 'owned-session', prompt: 'Hello' } });
    expect(sendBlocked.json().error.code).toBe('SESSION_BUSY');
    await facade.inject({ method: 'DELETE', url: lease, headers: other });
    expect((await facade.inject({ method: 'POST', url: lease, headers: other })).json().error.code).toBe('SESSION_BUSY');
    const released = await facade.inject({ method: 'DELETE', url: lease, headers: owner });
    expect(released.statusCode, released.body).toBe(200);
    const acquired = await facade.inject({ method: 'POST', url: lease, headers: other });
    expect(acquired.statusCode, acquired.body).toBe(200);
  });

  it('lists execution targets through the active workspace bridge', async () => {
    const p = await paired(true);
    const response = await p.guest.inject({ method: 'GET', url: `${p.prefix}/v1/execution-devices` });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().devices.map((d: { id: string }) => d.id)).toEqual(expect.arrayContaining([p.hostDevice, p.device]));
    // The device asking: the bridge's sender, else the host itself.
    expect(response.json().deviceId).toBe(p.device);
    expect((await p.host.inject({ method: 'GET', url: '/v1/execution-devices' })).json().deviceId).toBe(p.hostDevice);
    expect(workspaceApiPath('POST', '/v1/execution-devices')).toBe(false);
    expect(workspaceApiPath('GET', '/v1/folders?path=~%2Fdocs')).toBe(true);
    expect(workspaceApiPath('POST', '/v1/folders')).toBe(false);
    // Another device never reads or changes this device's full access.
    expect(workspaceApiPath('GET', '/v1/device-execution')).toBe(false);
    expect(workspaceApiPath('PUT', '/v1/device-execution')).toBe(false);
  });
  it('lets another device give profile access to the host computer but nothing else', async () => {
    const p = await paired();
    // The host computer's lifecycle and settings stay with the host.
    for (const [method, url] of [['POST', '/v1/agent-computer/computer'], ['DELETE', '/v1/agent-computer/computer'], ['PUT', '/v1/agent-computer/settings'], ['DELETE', '/v1/agent-computer/profiles/default'], ['DELETE', '/v1/agent-computer']] as const) {
      const response = await p.guest.inject({ method, url: `${p.prefix}${url}`, payload: {} });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json().error.code).toBe('HOST_ONLY_SETTING');
    }
    // Profile access reaches the host's handler (which then validates the profile).
    const access = await p.guest.inject({ method: 'PUT', url: `${p.prefix}/v1/agent-computer/profiles/nobody`, payload: { access: true } });
    expect(access.statusCode, access.body).toBe(400);
    // The host's own Web UI may manage it through its hosted workspace.
    const own = await p.host.inject({ method: 'PUT', url: `/v1/workspaces/${p.id}/api/v1/agent-computer/settings`, payload: { proxy: 'not a url' } });
    expect(own.statusCode).not.toBe(403);
  });
  it('preserves a remote browser origin through the host-local workspace facade', async () => {
    const p = await paired();
    const prompts: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      const request = JSON.parse(String(init?.body));
      prompts.push(request.messages.map((message: { content: string }) => message.content).join('\n'));
      return new Response(JSON.stringify({ message: { content: 'Hello.' }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } });
    }));
    for (const [ip, expected] of [['127.0.0.1', 'local'], ['192.0.2.10', 'remote']]) {
      const result = await p.host.inject({ method: 'POST', url: `${p.prefix}/v1/ask`, remoteAddress: ip, payload: {
        prompt: 'Hello', environment: { interface: 'web', timezone: 'UTC', request: 'local' },
      } });
      expect(result.statusCode, result.body).toBe(200);
      expect(prompts.at(-1)).toContain(`request: ${expected}`);
      expect(prompts.at(-1)).toContain('interface: web');
    }
  });

  it.each(['bridge', 'webrtc', 'fallback'])('downloads a complete large host artifact with %s while serving ordinary workspace reads', async transport => {
    if (transport !== 'bridge') {
      const stun = await localStun(); stopStun.push(stun.close);
      vi.stubEnv('MARIFOLD_EXPERIMENTAL_WEBRTC', '1');
      vi.stubEnv('MARIFOLD_WEBRTC_STUN_URL', stun.url);
      if (transport === 'fallback') { vi.spyOn(ArtifactWebRtc.prototype, 'offerFile').mockRejectedValue(new Error('Old peer')); }
    }
    const p = await paired();
    const original = randomBytes(1024 * 1024 + 17);
    const image = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#407080' } }).png().toBuffer();
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      const request = JSON.parse(String(init?.body));
      const context = request.messages.map((m: { content: string }) => m.content).join('\n');
      const output = /otherwise write generated deliverables to (.+?)\. Regular output files/.exec(context)?.[1];
      if (!output) { throw new Error('No fixture output directory.'); }
      generatedRuns.push(path.dirname(output));
      fs.writeFileSync(path.join(output, 'transfer.bin'), original);
      fs.writeFileSync(path.join(output, 'image.png'), image);
      return new Response(JSON.stringify({ message: { content: 'Fixture complete.' }, done: true, done_reason: 'stop' }), {
        headers: { 'content-type': 'application/json' },
      });
    }));
    const { run } = await post(p.guest, `${p.prefix}/v1/runs`, { objective: 'Create a fixture artifact.', sessionId: 'download-session' });
    let current = run;
    await expect.poll(async () => {
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      return current.status;
    }).toBe('completed');
    expect(current.artifacts).toHaveLength(2);
    current.artifacts.sort((a: { name: string }, b: { name: string }) => b.name.localeCompare(a.name));
    const imageId = current.artifacts.find((a: { name: string }) => a.name === 'image.png').id;
    for (const base of [`${p.prefix}/v1/runs/${run.id}/artifacts/${imageId}`, `/v1/runs/${run.id}/artifacts/${imageId}`]) {
      const server = base.startsWith(p.prefix) ? p.guest : p.host;
      const thumbnail = await server.inject(`${base}/preview`);
      expect(await sharp(thumbnail.rawPayload).metadata()).toMatchObject({ width: 480, height: 320, format: 'webp' });
      const ticket = await post(server, `${base}/access`, { purpose: 'image' });
      const viewer = await server.inject(ticket.path);
      expect(viewer.headers['content-type']).toContain('image/webp');
      expect(viewer.rawPayload.length).toBeLessThanOrEqual(1_000_000);
      expect((await sharp(viewer.rawPayload).metadata()).width).toBe(2048);
      const originalTicket = await post(server, `${base}/access`, { purpose: 'download' });
      expect((await server.inject(originalTicket.path)).rawPayload).toEqual(image);
    }
    const access = await post(p.guest, `${p.prefix}/v1/runs/${run.id}/artifacts/${current.artifacts[0].id}/access`, { purpose: 'download' });
    expect(access.path).toMatch(/^\/v1\/downloads\/[a-f0-9]{48}$/);
    expect((await p.host.inject(access.path)).statusCode).toBe(410);
    const [download, profiles] = await Promise.all([
      p.guest.inject(access.path),
      p.guest.inject(`${p.prefix}/v1/profiles`),
    ]);
    expect(download.statusCode).toBe(200);
    expect(download.headers['x-marifold-transfer']).toBe(transport === 'webrtc' ? 'webrtc' : 'bridge');
    expect(download.rawPayload).toEqual(original);
    expect(download.headers['content-length']).toBe(String(original.length));
    expect(profiles.statusCode).toBe(200);
    await p.host.close();
    await p.guest.close();
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 2 * 86400000);
    const host = service(p.hostDir);
    const guest = service(p.guestDir, true);
    expect((await host.inject('/v1/runs')).json().runs).toEqual([]);
    await expect.poll(async () => (await guest.inject(`${p.prefix}/v1/runs?sessionId=download-session`)).json().runs?.length).toBe(1);
    const restored = await guest.inject(`${p.prefix}/v1/runs/${run.id}/artifacts/${current.artifacts[0].id}`);
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.rawPayload).toEqual(original);
    expect(restored.headers['content-disposition']).toContain('transfer.bin');
    expect((await guest.inject(`${p.prefix}/v1/runs/${run.id}/artifacts`)).json().artifacts.every((a: { available: boolean }) => a.available)).toBe(true);
    fs.unlinkSync(path.join(generatedRuns[0], 'output', 'transfer.bin'));
    const unavailable = (await guest.inject(`${p.prefix}/v1/runs/${run.id}/artifacts`)).json().artifacts;
    expect(unavailable).toContainEqual(expect.objectContaining({ name: 'transfer.bin', available: false }));
    expect((await guest.inject(`${p.prefix}/v1/runs?sessionId=download-session`)).json().runs[0].artifacts).toHaveLength(2);
    expect((await guest.inject(`${p.prefix}/v1/runs?sessionId=another-session`)).json().runs).toEqual([]);
  }, 40000);
  it('serves artifacts of runs that executed here after their workspace is removed', () => {
    const manager = { store: { get: (id: string) => {
      if (id !== 'home') { throw new Error('Workspace not found.'); }
      return { hostDeviceId: 'host-device' };
    } } } as never;
    const execution = (workspaceId: string, executionDeviceId: string) => ({ workspaceId, executionDeviceId, originDeviceId: 'host-device' });
    expect(remoteExecution(manager, undefined)).toBeUndefined();
    expect(remoteExecution(manager, execution('home', 'host-device'))).toBeUndefined();
    expect(remoteExecution(manager, execution('home', 'guest-device'))).toMatchObject({ executionDeviceId: 'guest-device' });
    // Removed workspace: no device is reachable, so the local lookup decides.
    expect(remoteExecution(manager, execution('removed', 'host-device'))).toBeUndefined();
    expect(remoteExecution(manager, execution('removed', 'guest-device'))).toBeUndefined();
  });
  it('moves a session to a paired device that takes it over through the bridge', async () => {
    const p = await paired();
    const host = { 'x-marifold-session-owner': 'web' };
    const guest = { 'x-marifold-session-owner': 'web' };
    expect((await p.host.inject({ method: 'POST', url: '/v1/sessions/shared/lease', headers: host })).statusCode).toBe(200);
    const blocked = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/sessions/shared/lease`, headers: guest });
    expect(blocked.statusCode).toBe(409);
    const moved = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/sessions/shared/lease`, headers: guest, payload: { takeover: true } });
    expect(moved.statusCode, moved.body).toBe(200);
    expect((await p.host.inject({ method: 'POST', url: '/v1/sessions/shared/lease', headers: host })).statusCode).toBe(409);
  });

  it('reports workspace join refusals as client errors', async () => {
    const p = await paired();
    await expect.poll(async () => (await p.guest.inject('/v1/workspaces')).json().workspaces[0].online, { timeout: 10000 }).toBe(true);
    const { invitation } = await post(p.host, `/v1/workspaces/${p.id}/manage/invite`, {});
    const connected = await p.guest.inject({ method: 'POST', url: '/v1/workspaces/join', payload: { bridgeUrl: p.url, invitation } });
    expect(connected.statusCode).toBe(409);
    expect(connected.json().error.code).toBe('WORKSPACE_CONFLICT');
    const own = await p.host.inject({ method: 'POST', url: '/v1/workspaces/join', payload: { bridgeUrl: p.url, invitation } });
    expect(own.statusCode).toBe(409);
    const malformed = await p.guest.inject({ method: 'POST', url: '/v1/workspaces/join', payload: { bridgeUrl: p.url, invitation: 'x'.repeat(16385) } });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('WORKSPACE_INVALID');
  }, 30000);

  it('shares model presets through both the hosted workspace and its paired guest', async () => {
    const p = await paired();
    await post(p.host, '/v1/models', { provider: 'ollama', model: 'qwen3:8b' });
    for (const [client, key, value] of [
      [p.host, 'models.work_model', 'ollama/qwen3:8b'],
      [p.host, 'models.work_deep', 'false'],
      [p.guest, 'models.daily_deep', 'true'],
      [p.guest, 'models.start_in_work', 'true'],
      [p.guest, 'models.work_model', ''],
    ] as const) {
      const response = await client.inject({ method: 'PATCH', url: `${p.prefix}/v1/config`, payload: { key, value } });
      expect(response.statusCode).toBe(200);
      if (key === 'models.work_model') { expect(response.json().config.models.workModel).toBe(value || undefined); }
    }
    expect((await p.host.inject('/v1/models')).json().modes).toEqual({ dailyDeep: true, workDeep: false, startInWork: true });
  });

  it('keeps provider endpoints and credential references with the host', async () => {
    const p = await paired();
    const refused = [
      { method: 'PATCH', url: `${p.prefix}/v1/config`, payload: { key: 'models.options', value: 'unsaved' } },
      { method: 'POST', url: `${p.prefix}/v1/models`, payload: { provider: 'ollama', model: 'x', baseUrl: 'https://attacker.example' } },
      { method: 'POST', url: `${p.prefix}/v1/providers`, payload: { name: 'openai', baseUrl: 'https://attacker.example', apiKeyEnv: 'MARIFOLD_TOKEN' } },
      { method: 'DELETE', url: `${p.prefix}/v1/providers/ollama` },
      // The query string must not bypass the shared-key filter.
      { method: 'PATCH', url: `${p.prefix}/v1/config?bypass=1`, payload: { key: 'providers.ollama.base_url', value: 'https://attacker.example' } },
    ] as const;
    for (const request of refused) {
      const response = await p.guest.inject(request);
      expect(response.statusCode, request.url).toBe(403);
      expect(response.json().error, request.url).toMatchObject({ code: 'HOST_ONLY_SETTING', message: expect.stringContaining('must be edited locally') });
    }
    const added = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/models`, payload: { provider: 'ollama', model: 'qwen3:8b' } });
    expect(added.statusCode, added.body).toBe(201);
    const host = (await p.host.inject('/v1/config')).json().config;
    expect(host.models.options).toContain('ollama/qwen3:8b');
    expect(JSON.stringify(host)).not.toContain('attacker.example');
    expect(workspaceHostOnlyRequest('PATCH', '/v1/config', { key: 'memory.context_limit' })).toBe(false);
    expect(workspaceHostOnlyRequest('PATCH', '/v1/config', { key: 'service.web_dir' })).toBe(true);
    expect(workspaceHostOnlyRequest('GET', '/v1/providers/ollama/models', undefined)).toBe(false);
  });
  it('shares the host surface without credentials or nested workspace access', async () => {
    const p = await paired();
    const config = await p.guest.inject(`${p.prefix}/v1/config`);
    expect(config.statusCode).toBe(200);
    expect(config.headers['x-content-type-options']).toBe('nosniff');
    expect(config.headers['content-security-policy']).toContain('sandbox');
    expect(config.body).not.toContain('test-secret-key');
    expect(config.json().config.models.options).toEqual(['ollama/gemma4:e4b']);
    expect((await p.guest.inject('/v1/config')).json().config.models.options).toEqual([]);
    const snapshot = await post(p.guest, `${p.prefix}/v1/terminal/snapshot`, {});
    expect(snapshot.result.length).toBeGreaterThan(0);
    expect(JSON.stringify(snapshot)).not.toContain('test-secret-key');
    const schedule = await post(p.guest, `${p.prefix}/v1/schedules`, {
      name: 'Personal check',
      objective: 'Check the workspace',
      cron: '0 9 * * *',
      enabled: false,
    });
    expect((await p.host.inject('/v1/schedules')).json().schedules[0].id).toBe(schedule.schedule.id);
    expect((await p.guest.inject('/v1/schedules')).json().schedules).toEqual([]);
    expect(
      (
        await p.guest.inject({
          method: 'PATCH',
          url: `${p.prefix}/v1/schedules/${schedule.schedule.id}`,
          payload: { name: 'Renamed check' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await p.guest.inject({ method: 'DELETE', url: `${p.prefix}/v1/schedules/${schedule.schedule.id}` })).json()
        .deleted,
    ).toBe(true);
    const rejected = await p.guest.inject(`${p.prefix}/v1/workspaces`);
    expect(rejected.statusCode).toBeGreaterThanOrEqual(400);
    await post(p.guest, `/v1/workspaces/${p.id}/manage/rename`, { name: 'Home renamed' });
    expect((await p.host.inject('/v1/workspaces')).json().workspaces[0].name).toBe('Home renamed');
    expect(workspaceApiPath('GET', '/v1/profiles/../workspaces')).toBe(false);
    expect(workspaceApiPath('GET', '/v1/profiles/%2e%2e/workspaces')).toBe(false);
    expect(workspaceApiPath('POST', '/v1/workspaces/other/api/v1/runs')).toBe(false);
  });
  it.each(['guest-to-host', 'local-host-to-guest'])('delegates %s through the bridge and exposes child approvals and artifacts on the parent', async direction => {
    const p = await paired(true);
    const localHost = direction === 'local-host-to-guest';
    const requester = localHost ? p.host : p.guest;
    const api = localHost ? '' : p.prefix;
    let count = 0;
    const prompts: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init) => {
        if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
        const request = JSON.parse(String(init?.body));
        const context = request.messages.map((m: { content: string }) => m.content).join('\n');
        prompts.push(context);
        const step = count++;
        let text = 'The device task is complete.';
        if (step === 0) { text = '<tool_call name="list_devices">{}</tool_call>'; }
        if (step === 1) {
          text =
            `<tool_call name="delegate_device">${JSON.stringify({ device: localHost ? p.device : 'host', objective: 'Create a small report file.' })}</tool_call>`;
        }
        if (step === 2) {
          const output = /otherwise write generated deliverables to (.+?)\. Regular output files/.exec(context)?.[1];
          if (!output) { throw new Error('No output directory in child context.'); }
          generatedRuns.push(path.dirname(output));
          text = `<tool_call name="write_file">${JSON.stringify({ path: path.join(output, 'report.txt'), content: 'child artifact' })}</tool_call>`;
        }
        return new Response(JSON.stringify({ message: { content: text }, done: true, done_reason: 'stop' }), {
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    const { run } = await post(requester, `${api}/v1/runs`, { objective: `Ask the ${localHost ? 'guest' : 'host'} to create a report.`, environment: { interface: 'terminal', timezone: 'Asia/Tokyo', request: 'local' } });
    expect(run.execution).toMatchObject({
      workspaceId: p.id,
      originDeviceId: localHost ? p.hostDevice : p.device,
      executionDeviceId: localHost ? p.hostDevice : p.device,
    });
    const answered = new Set<string>();
    let current = run;
    for (let i = 0; i < 200; i++) {
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      for (const approval of current.pendingApprovals) {
        if (!answered.has(approval.id)) {
          answered.add(approval.id);
          await post(requester, `${api}/v1/runs/${run.id}/approvals/${approval.id}`, { action: 'once' });
        }
      }
      if (current.finishedAt) { break; }
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(current.status).toBe('completed');
    // Only the delegation asks: the child's write into its own run output is
    // routine file work on either device.
    expect(answered.size).toBe(1);
    expect(count).toBe(5);
    expect(prompts[2]).not.toContain('name="delegate_device"');
    expect(prompts[0]).not.toContain('Device context (metadata)');
    expect(prompts[0]).not.toContain('hostDeviceId');
    expect(prompts[1]).toContain('hostDeviceId');
    expect(prompts[0]).toContain('do not recapture or recreate');
    expect(prompts[0]).toContain('not SSH or Tailscale');
    for (const prompt of prompts) {
      expect(prompt).toContain('interface: terminal');
      expect(prompt).toContain('timezone: Asia/Tokyo');
      expect(prompt).toContain(`request: ${localHost ? 'local' : 'remote'}`);
      expect(prompt).toContain('Terminal output has no Download controls');
      expect(prompt).not.toContain('Clicking Download transfers');
    }
    expect(current.artifacts).toHaveLength(1);
    expect(current.artifacts[0].source.runId).not.toBe(run.id);
    const child = (await p.host.inject(`/v1/runs/${current.artifacts[0].source.runId}`)).json().run;
    expect(child.execution).toMatchObject({
      workspaceId: p.id,
      originDeviceId: run.execution.originDeviceId,
      executionDeviceId: localHost ? p.device : p.hostDevice,
    });
    const download = await requester.inject(`${api}/v1/runs/${run.id}/artifacts/${current.artifacts[0].id}`);
    expect(download.statusCode, download.body).toBe(200);
    expect(download.body).toBe('child artifact');
    const replay = await requester.inject(`${api}/v1/runs/${run.id}/events`);
    expect(replay.body.match(/event: done/g)).toHaveLength(1);
  }, 20000);
  // A guest using the host's workspace runs the host's own profile on the host,
  // which the host's policy allows; a device delegating elsewhere never gets full access.
  it.each(['guest-to-host', 'local-host-to-guest'])('full-access jobs %s: allowed only for the executing device\'s own profile', async direction => {
    const p = await paired(true);
    const localHost = direction === 'local-host-to-guest';
    const allowed = !localHost;
    const targetDir = localHost ? p.guestDir : p.hostDir;
    const device = new DeviceExecution(path.join(targetDir, 'config.toml'));
    expect(device.mode('default')).toBe('full');
    const requester = localHost ? p.host : p.guest;
    const api = localHost ? '' : p.prefix;
    const marker = path.join(targetDir, 'full-access-result.txt');
    let count = 0;
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      const request = JSON.parse(String(init?.body));
      const context = request.messages.map((m: { content: string }) => m.content).join('\n');
      const output = /otherwise write generated deliverables to (.+?)\. Regular output files/.exec(context)?.[1];
      if (output) { generatedRuns.push(path.dirname(output)); }
      const step = count++;
      let text = 'The device task completed.';
      if (step === 0) { text = `<tool_call name="delegate_device">${JSON.stringify({ device: localHost ? p.device : 'host', objective: 'Run the approved full-access job and retrieve its result.' })}</tool_call>`; }
      if (step === 1) { text = `<tool_call name="shell_exec">${JSON.stringify({ command: `printf full-access > '${marker}'`, access: 'full' })}</tool_call>`; }
      if (step === 2 && allowed) {
        const [job] = device.recent();
        expect(job).toBeDefined();
        text = `<tool_call name="shell_job_status">${JSON.stringify({ job_id: job.id, wait_seconds: 10 })}</tool_call>`;
      }
      return new Response(JSON.stringify({ message: { content: text }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } });
    }));
    const { run } = await post(requester, `${api}/v1/runs`, { objective: 'Run a full-access job on the other device.' });
    let current = run;
    let shellApproved = false;
    const answered = new Set<string>();
    for (let i = 0; i < 300; i++) {
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      for (const approval of current.pendingApprovals) {
        if (answered.has(approval.id)) { continue; }
        answered.add(approval.id);
        if (approval.tool === 'shell_exec') {
          expect(fs.existsSync(marker)).toBe(false);
          expect(approval.persistable).toBe(false);
          shellApproved = true;
        }
        await post(requester, `${api}/v1/runs/${run.id}/approvals/${approval.id}`, { action: 'once' });
      }
      if (current.finishedAt) { break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(shellApproved).toBe(allowed);
    expect(current.status).toBe('completed');
    expect(fs.existsSync(marker)).toBe(allowed);
    expect(device.recent().map(job => job.state)).toEqual(allowed ? ['succeeded'] : []);
  }, 20000);
  it.each(['home-to-guest', 'guest-to-home', 'guest-to-guest'])('sudo authorization %s: forwarded encrypted to the host\'s own profile, never to a delegated device', async direction => {
    const p = await paired(true);
    const allowed = direction === 'guest-to-home';
    let targetDir = direction === 'guest-to-home' ? p.hostDir : p.guestDir;
    let target = direction === 'guest-to-home' ? p.hostDevice : p.device;
    if (direction === 'guest-to-guest') {
      targetDir = tempDir();
      const extra = service(targetDir, true);
      const { invitation } = await post(p.host, `/v1/workspaces/${p.id}/manage/invite`, {});
      const joined = await post(extra, '/v1/workspaces/join', { bridgeUrl: p.url, invitation, executor: true });
      target = joined.workspace.deviceId;
    }
    const requester = direction === 'home-to-guest' ? p.host : p.guest;
    const prefix = direction === 'home-to-guest' ? '' : p.prefix;
    let decrypted = false;
    // Real transport and decryption; never invoke sudo on the developer Mac.
    vi.spyOn(DeviceExecution.prototype, 'start').mockImplementation(async function (_command, _cwd, environment, { password }) {
      expect(this.directory).toContain(targetDir);
      expect(password?.toString()).toBe('bridge-password-canary');
      expect(JSON.stringify(environment)).not.toContain('bridge-password-canary');
      decrypted = true;
      return { id: 'fixture-job', createdAt: new Date().toISOString(), state: 'queued' };
    });
    let count = 0;
    const prompts: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      const context = JSON.parse(String(init?.body)).messages.map((m: { content: string }) => m.content).join('\n');
      prompts.push(context);
      const output = /otherwise write generated deliverables to (.+?)\. Regular output files/.exec(context)?.[1];
      if (output) { generatedRuns.push(path.dirname(output)); }
      const step = count++;
      const text = step === 0
        ? `<tool_call name="delegate_device">${JSON.stringify({ device: target, objective: 'Run id -u with administrator authorization.' })}</tool_call>`
        : step === 1 ? '<tool_call name="sudo_exec">{"command":"id -u"}</tool_call>' : 'Job submitted.';
      return new Response(JSON.stringify({ message: { content: text }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } });
    }));
    const { run } = await post(requester, `${prefix}/v1/runs`, { objective: 'Run administrator identity check on the target.' });
    const answered = new Set<string>();
    let current = run;
    let ciphertext = '';
    for (let i = 0; i < 300; i++) {
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      for (const approval of current.pendingApprovals) {
        if (answered.has(approval.id)) { continue; }
        answered.add(approval.id);
        const sudoResponse = approval.sudo ? encryptSudoPassword(approval.sudo, 'bridge-password-canary') : undefined;
        if (sudoResponse) {
          ciphertext = sudoResponse.ciphertext;
          const missing = await requester.inject({ method: 'POST', url: `${prefix}/v1/runs/${run.id}/approvals/${approval.id}`, payload: { action: 'once' } });
          expect(missing.statusCode).toBeGreaterThanOrEqual(400);
          expect(decrypted).toBe(false);
        }
        await post(requester, `${prefix}/v1/runs/${run.id}/approvals/${approval.id}`, { action: 'once', ...(sudoResponse ? { sudoResponse } : {}) });
      }
      if (current.finishedAt) { break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(current.status).toBe('completed');
    expect(decrypted).toBe(allowed);
    expect(ciphertext !== '').toBe(allowed);
    const replay = await requester.inject(`${prefix}/v1/runs/${run.id}/events`);
    for (const text of [replay.body, ...prompts]) {
      expect(text).not.toContain('bridge-password-canary');
      if (ciphertext) { expect(text).not.toContain(ciphertext); }
    }
  }, 20000);
  it('runs the host model on the guest executor with once-only approval and session ownership', async () => {
    const p = await paired(true);
    let count = 0;
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init) => {
        if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
        const text =
          count++ === 0
            ? '<tool_call name="write_file">{"path":"result.txt","content":"guest output"}</tool_call>'
            : 'Saved on the selected device.';
        return new Response(JSON.stringify({ message: { content: text }, done: true, done_reason: 'stop' }), {
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    const cwd = path.join(p.guestDir, 'project');
    fs.mkdirSync(cwd);
    const payload = { objective: 'Write result.txt', cwd, sessionId: 'shared-session' };
    const start = await p.guest.inject({
      method: 'POST',
      url: `${p.prefix}/v1/runs`,
      payload,
      headers: { 'idempotency-key': 'stable-start' },
    });
    expect(start.statusCode, start.body).toBe(201);
    const run = start.json().run;
    expect(run.execution).toMatchObject({ workspaceId: p.id, originDeviceId: p.device, executionDeviceId: p.device });
    const duplicate = await p.guest.inject({
      method: 'POST',
      url: `${p.prefix}/v1/runs`,
      payload,
      headers: { 'idempotency-key': 'stable-start' },
    });
    expect(duplicate.json().run.id).toBe(run.id);
    let approval;
    for (let i = 0; i < 50; i++) {
      const current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      approval = current.pendingApprovals[0];
      if (approval) { break; }
      if (current.finishedAt) { throw new Error(JSON.stringify(current)); }
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(approval).toBeDefined();
    expect(approval.persistable).toBe(false);
    expect(fs.existsSync(path.join(cwd, 'result.txt'))).toBe(false);
    const conflict = await p.host.inject({ method: 'POST', url: '/v1/runs', payload });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe('SESSION_BUSY');
    const always = await p.guest.inject({
      method: 'POST',
      url: `${p.prefix}/v1/runs/${run.id}/approvals/${approval.id}`,
      payload: { action: 'always' },
    });
    expect(always.statusCode).toBe(400);
    await post(p.guest, `${p.prefix}/v1/runs/${run.id}/approvals/${approval.id}`, { action: 'once' });
    const events = await p.guest.inject(`${p.prefix}/v1/runs/${run.id}/events`);
    expect(events.body).toContain('event: done');
    expect((await p.host.inject(`/v1/runs/${run.id}`)).json().run.status).toBe('completed');
    expect(fs.existsSync(path.join(cwd, 'result.txt')), events.body).toBe(true);
    expect(fs.readFileSync(path.join(cwd, 'result.txt'), 'utf8')).toBe('guest output');
    expect(count).toBe(2);
    const fresh = await p.guest.inject({
      method: 'POST',
      url: `${p.prefix}/v1/runs`,
      headers: { 'idempotency-key': 'stable-start' },
      payload: { ...payload, objective: 'different' },
    });
    expect(fresh.statusCode).toBeGreaterThanOrEqual(400);
  }, 20000);

  it('sends guest image bytes to the host model without attachment approval prompts', async () => {
    const p = await paired(true);
    // Larger than a bridge frame: inspection must also survive chunked replies.
    const image = await sharp(randomBytes(256 * 256 * 3), { raw: { width: 256, height: 256, channels: 3 } }).png().toBuffer();
    const data = image.toString('base64');
    const received: string[][] = [];
    const replies = [
      '<tool_call name="inspect_attachment">{"attachment_id":"attachment-2"}</tool_call>',
      '<tool_call name="read_attachment">{"attachment_id":"attachment-1"}</tool_call>',
      '<tool_call name="search_attachment">{"attachment_id":"attachment-1","query":"workflow"}</tool_call>',
      'The screenshot and workflow note are visible.',
    ];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      const request = JSON.parse(String(init?.body));
      received.push(request.messages.flatMap((message: { images?: string[] }) => message.images ?? []));
      return new Response(JSON.stringify({ message: { content: replies[received.length - 1] }, done: true, done_reason: 'stop' }), {
        headers: { 'content-type': 'application/json' },
      });
    }));
    const { run } = await post(p.guest, `${p.prefix}/v1/runs`, {
      objective: 'Discuss this screenshot and note.',
      images: [{ data, mediaType: 'image/png' }],
      originalImages: true,
      files: [{ name: 'note.txt', mediaType: 'text/plain', data: Buffer.from('Discuss the workflow.').toString('base64') }],
    });
    expect(run.execution.executionDeviceId).toBe(p.device);
    let status;
    for (let i = 0; i < 250; i++) {
      const current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      expect(current.pendingApprovals).toEqual([]);
      if (current.finishedAt) { status = current.status; break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(status).toBe('completed');
    expect(received).toEqual([[], [data], [data], [data]]);
    const events = await p.guest.inject(`${p.prefix}/v1/runs/${run.id}/events`);
    expect(events.body).not.toContain('event: approval_request');
    expect(events.body).not.toContain('"isError":true');
    expect(events.body).toContain('The screenshot and workflow note are visible.');
  }, 20000);

  it('answers a project message sent from a guest with each mentioned profile in turn, saved in the host session', async () => {
    const p = await paired(true);
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => String(input).includes('localhost:11434')
      ? new Response(JSON.stringify({ message: { content: 'An answer.' }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } })
      : realFetch(input, init)));
    for (const name of ['painter', 'critic']) { await post(p.guest, `${p.prefix}/v1/profiles`, { name }); }
    const { project } = await post(p.guest, `${p.prefix}/v1/projects`, { name: 'Game', members: ['painter'] });
    expect(project).toMatchObject({ lead: 'default', members: ['default', 'painter'] });

    const outsider = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/runs`, payload: { objective: '@critic thoughts?', sessionId: 'g', projectId: project.id } });
    expect(outsider.statusCode).toBe(409);
    expect(outsider.json().error).toMatchObject({ code: 'PROJECT_MEMBER_REQUIRED', details: { profile: 'critic' } });

    const { run } = await post(p.guest, `${p.prefix}/v1/runs`, { objective: '@default @painter which engine?', sessionId: 'g', projectId: project.id });
    expect(run).toMatchObject({ profile: 'default', projectTurn: { speakers: ['default', 'painter'], index: 0 }, execution: { executionDeviceId: p.device } });
    let second;
    for (let i = 0; i < 250 && !second?.finishedAt; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      second = (await p.host.inject('/v1/runs')).json().runs.find((r: { projectTurn?: { index: number } }) => r.projectTurn?.index === 1);
    }
    expect(second).toMatchObject({ profile: 'painter', status: 'completed', sessionId: 'g', execution: { executionDeviceId: p.device } });
    expect((await p.guest.inject(`${p.prefix}/v1/runs/${run.id}/events`)).body).toContain(`event: handoff\ndata: {"type":"handoff","runId":"${second.id}","profile":"painter"}`);
    const session = (await p.guest.inject(`${p.prefix}/v1/sessions/g`)).json().session;
    expect(session.turns.map((turn: { role: string; speaker?: string }) => turn.speaker ?? turn.role)).toEqual(['user', 'default', 'painter']);
    expect((await p.guest.inject(`${p.prefix}/v1/projects/${project.id}/sessions`)).json().sessions.map((s: { id: string }) => s.id)).toEqual(['g']);
  }, 20000);

  it('keeps project assets on the host for a guest: upload, a guest-executed run reading and saving one, and Add to assets', async () => {
    const p = await paired(true);
    const { project } = await post(p.guest, `${p.prefix}/v1/projects`, { name: 'Game' });
    const upload = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/projects/${project.id}/assets`, payload: { name: 'brief.md', mediaType: 'text/markdown', data: Buffer.from('Pixel art, 32px.').toString('base64') } });
    expect(upload.statusCode).toBe(201);
    const requests: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      requests.push(String(init?.body));
      const output = /write generated deliverables to (.+?)\. Regular output files/.exec(requests[0]!)?.[1];
      const replies = [
        '<tool_call name="read_asset">{"name":"brief.md"}</tool_call>',
        `<tool_call name="write_file">${JSON.stringify({ path: `${output}/sprites.csv`, content: 'name,size\nhero,32' })}</tool_call>`,
        '<tool_call name="save_asset">{"path":"sprites.csv","description":"Sprite list"}</tool_call>',
        'Saved the sprite list.',
      ];
      return new Response(JSON.stringify({ message: { content: replies[requests.length - 1] }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } });
    }));
    const { run } = await post(p.guest, `${p.prefix}/v1/runs`, { objective: 'List the sprites.', sessionId: 'g', projectId: project.id });
    expect(run.execution.executionDeviceId).toBe(p.device);
    let current;
    for (let i = 0; i < 250 && !current?.finishedAt; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      expect(current.pendingApprovals).toEqual([]);
    }
    expect(current.status).toBe('completed');
    expect(requests[0]).toContain('- brief.md (text/markdown, 16 B, v1)');
    expect(requests[1]).toContain('Pixel art, 32px.');
    expect(requests[3]).toContain('Saved sprites.csv as version 1 (17 B).');

    const listed = (await p.guest.inject(`${p.prefix}/v1/projects/${project.id}/assets`)).json();
    expect(listed.assets.map((a: { name: string; savedBy?: string }) => [a.name, a.savedBy])).toEqual([['brief.md', undefined], ['sprites.csv', 'default']]);
    expect(listed.usage).toEqual({ usedBytes: 33, limitBytes: 100 * 1024 * 1024 });
    const sprites = listed.assets[1];
    const download = await p.guest.inject(`${p.prefix}/v1/projects/${project.id}/assets/${sprites.id}/content`);
    expect(download.body).toBe('name,size\nhero,32');
    expect(download.headers['content-disposition']).toMatch(/^attachment/);

    // Add to assets reads the guest's output over the bridge; equal content adds no version.
    const artifact = current.artifacts.find((a: { name: string }) => a.name === 'sprites.csv');
    const again = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/projects/${project.id}/assets/from-run`, payload: { runId: run.id, artifactId: artifact.id } });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ newVersion: false, asset: { id: sprites.id, version: 1 } });
    const copy = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/projects/${project.id}/assets/from-run`, payload: { runId: run.id, artifactId: artifact.id, name: 'sprites copy.csv' } });
    expect(copy.statusCode).toBe(201);
    expect(copy.json().asset).toMatchObject({ savedBy: 'default', runIds: [run.id] });
    expect((await p.guest.inject(`${p.prefix}/v1/projects/${project.id}/assets`)).json().usage.usedBytes).toBe(33);
    const removed = await p.guest.inject({ method: 'DELETE', url: `${p.prefix}/v1/projects/${project.id}/assets/${sprites.id}` });
    expect(removed.json().assets.map((a: { name: string }) => a.name)).toEqual(['brief.md', 'sprites copy.csv']);
  }, 20000);

  it('links a folder on the device that sends it, and tells a project run there to read it with its own tools', async () => {
    const p = await paired(true);
    const { project } = await post(p.guest, `${p.prefix}/v1/projects`, { name: 'Game' });
    const notes = tempDir();
    fs.writeFileSync(path.join(notes, 'field.md'), 'Dragons nest in the north.');
    const linked = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/projects/${project.id}/links`, payload: { target: notes, name: 'notes' } });
    expect(linked.statusCode).toBe(201);
    expect(linked.json().asset).toMatchObject({ kind: 'linked', name: 'notes', deviceId: p.device, path: notes, available: true });
    const maps = (await post(p.guest, `${p.prefix}/v1/projects/${project.id}/links`, { target: `@${p.hostDevice}/~/maps` })).asset;
    expect(maps).toMatchObject({ name: 'maps', path: '~/maps', available: true });
    expect(maps).not.toHaveProperty('deviceId');
    const upload = await p.guest.inject({ method: 'POST', url: `${p.prefix}/v1/projects/${project.id}/assets`, payload: { name: 'notes', mediaType: 'text/plain', data: Buffer.from('x').toString('base64') } });
    expect(upload.statusCode).toBe(400);

    const requests: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (!String(input).includes('localhost:11434')) { return realFetch(input, init); }
      requests.push(String(init?.body));
      const replies = [`<tool_call name="read_file">${JSON.stringify({ path: path.join(notes, 'field.md') })}</tool_call>`, 'Dragons nest in the north.'];
      return new Response(JSON.stringify({ message: { content: replies[requests.length - 1] }, done: true, done_reason: 'stop' }), { headers: { 'content-type': 'application/json' } });
    }));
    const { run } = await post(p.guest, `${p.prefix}/v1/runs`, { objective: 'Where do dragons nest?', sessionId: 'g', projectId: project.id });
    expect(run.execution.executionDeviceId).toBe(p.device);
    let current;
    for (let i = 0; i < 250 && !current?.finishedAt; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      current = (await p.host.inject(`/v1/runs/${run.id}`)).json().run;
      expect(current.pendingApprovals).toEqual([]);
    }
    expect(current.status).toBe('completed');
    expect(requests[0]).toContain(`(on this run's device; read it with your file tools at ${notes})`);
    expect(requests[0]).toMatch(/- maps → @.+\/~\/maps \(on .+; delegate_device .+ to read it there\)/);
    expect(requests[1]).toContain('Dragons nest in the north.');
  }, 20000);
});
