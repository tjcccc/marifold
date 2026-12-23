import { SESSION_APP_HEADER, sessionApp } from './SessionOwner';
import { remoteArtifactDownload } from './RemoteArtifactDownload';
import type { ArtifactWebRtc } from '@marifold/core';
import { requestOrigin } from './RequestEnvironment';
import { SSE_HEADERS, writeSse, startSseHeartbeat } from './Sse';
import type { SequencedEvent, RunRecord } from '@marifold/core';
import type { WorkspaceRequestContext } from './WorkspaceRequestContext';
import * as fs from 'node:fs';
import { type ArtifactTickets, artifactHeaders } from './ArtifactTickets';
import type { ArtifactViews } from './ArtifactViews';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createArtifactPreview, artifactPreviewVariant, isPreviewableArtifact, MarifoldError, type RunArtifact, artifactReadLength, type WorkspaceManager, type RunRegistry, type WorkspaceOperationContext, savedBridgeToken, savedBridgeUrl } from '@marifold/core';
import { objectBody, requiredString } from './Validation';

/** Only application resources can traverse the bridge. Device-local configuration
 * and workspace connection management are never forwarded to another workspace. */
export function workspaceApiPath(method: string, raw: string): boolean {
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || raw.length > 2048 || /[\\\x00-\x1f#]/.test(raw)) {
    return false;
  }
  const pathname = raw.split('?')[0];
  if (/%2f|%5c|%2e/i.test(pathname) || pathname.split('/').some((p) => p === '.' || p === '..')) { return false; }
  if (pathname === '/v1/execution-devices' || pathname === '/v1/folders') { return method === 'GET'; }
  // A view ticket is its own capability; ArtifactViews checks the file path.
  if (pathname.startsWith('/v1/artifact-views/')) { return method === 'GET' && /^\/v1\/artifact-views\/[a-f0-9]{48}\/[^?]*$/.test(pathname); }
  // The host's own Web UI may reach /v1/agent-computer through its workspace;
  // AgentComputerRoutes limits other devices to status and profile access.
  return (
    /^\/v1\/(status|changes|ask|config|providers|models|profiles|projects|sessions|skills|apps|app-instances|runs|tasks|schedules|terminal|agent-computer|artifacts|artifact-folders)(?:\/[A-Za-z0-9_%.-]+)*$/.test(
      pathname,
    ) &&
    !pathname.endsWith('/events') &&
    !(pathname === '/v1/config' && !['GET', 'PATCH'].includes(method))
  );
}
/** Shared configuration a paired device may change on the host. */
const SHARED_CONFIG_KEY = /^(default\.|models\.(work_model|daily_deep|work_deep|start_in_work)$|memory\.|agent\.|web_search\.(enabled|max_results|provider|api_key_env|scrape)$)/;

/** Host-device settings that stay with the host even though their routes are
 * shared: provider endpoints, credential references and service settings.
 * Paths are compared without their query string, exactly as Fastify routes them. */
export function workspaceHostOnlyRequest(method: string, raw: string, body: unknown): boolean {
  const pathname = raw.split('?')[0];
  const input = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  if (pathname === '/v1/config') { return method === 'PATCH' && (typeof input.key !== 'string' || !SHARED_CONFIG_KEY.test(input.key)); }
  if (pathname === '/v1/providers' || pathname.startsWith('/v1/providers/')) { return method !== 'GET'; }
  if (pathname === '/v1/models' && method === 'POST') { return ['type', 'baseUrl', 'apiKeyEnv'].some((key) => input[key] !== undefined); }
  return false;
}
/** The workspace execution that produced a run's artifacts, or undefined when
 * they live on this device. A run that executed here stays local after its
 * workspace is removed; a removed workspace's other devices are unreachable,
 * so their artifacts then resolve as missing locally. */
export function remoteExecution(manager: WorkspaceManager, execution: RunRecord['execution']): RunRecord['execution'] {
  if (!execution) { return undefined; }
  let hostDeviceId: string;
  try {
    hostDeviceId = manager.store.get(execution.workspaceId).hostDeviceId;
  } catch {
    return undefined;
  }
  return execution.executionDeviceId === hostDeviceId ? undefined : execution;
}
function forbidden(code: string, message: string): { status: number; contentType: string; body: string } {
  return {
    status: 403,
    contentType: 'application/json; charset=utf-8',
    body: Buffer.from(JSON.stringify({ ok: false, error: { code, message } })).toString('base64'),
  };
}
export function registerWorkspaceRoutes(
  server: FastifyInstance,
  manager: WorkspaceManager,
  registry: RunRegistry,
  contextStore: WorkspaceRequestContext,
  executor: (operation: string, input: unknown, context: WorkspaceOperationContext) => Promise<unknown>,
  token?: string,
  cancelExecution?: (workspaceId: string) => void,
  tickets?: ArtifactTickets,
  transfers?: ArtifactWebRtc,
  views?: ArtifactViews,
): void {
  const application = async (
    operation: string,
    input: unknown,
    context: WorkspaceOperationContext,
  ): Promise<unknown> => {
    const body = objectBody(input);
    if (operation === 'run.events') {
      const runId = requiredString(body.runId, 'runId');
      const run = registry.require(runId);
      const after =
        typeof body.after === 'number' && Number.isSafeInteger(body.after) && body.after >= 0 ? body.after : 0;
      const events: unknown[] = [];
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 1000);
      try {
        for await (const event of registry.events(runId, after, stop.signal)) {
          events.push(event);
          if (events.length >= 128) { break; }
        }
      } finally {
        clearTimeout(timer);
      }
      return { run, events };
    }
    if (operation === 'artifact.read') {
      const runId = requiredString(body.runId, 'runId');
      const artifactId = requiredString(body.artifactId, 'artifactId');
      const run = registry.require(runId);
      const origin = registry.artifactOrigin(runId, artifactId);
      const e = remoteExecution(manager, origin.run.execution);
      if (!run.artifacts?.some((a) => a.id === artifactId)) { throw new Error('Artifact not found.'); }
      if (body.offer !== undefined) {
        if (!transfers?.enabled) { throw new Error('Direct downloads unavailable.'); }
        if (e) { return manager.execute(e.workspaceId, e.executionDeviceId, 'executor.artifact', { runId: origin.run.id, artifactId: origin.artifactId, offer: body.offer }); }
        return transfers.offerFile(registry.requireArtifact(runId, artifactId), body.offer, context.workspaceId);
      }
      if (body.preview === true) {
        if (e) { return manager.execute(e.workspaceId, e.executionDeviceId, 'executor.artifact', { runId: origin.run.id, artifactId: origin.artifactId, preview: true, variant: artifactPreviewVariant(body.variant) }); }
        return { data: (await createArtifactPreview(registry.requireArtifact(runId, artifactId), artifactPreviewVariant(body.variant))).toString('base64') };
      }
      const offset = body.offset;
      if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('Invalid artifact offset.');
      }
      const length = artifactReadLength(body.length);
      if (e) {
        return manager.execute(e.workspaceId, e.executionDeviceId, 'executor.artifact', {
          runId: origin.run.id,
          artifactId: origin.artifactId,
          offset,
          length,
        });
      }
      const artifact = registry.requireArtifact(runId, artifactId);
      if (offset > artifact.size) { throw new Error('Invalid artifact offset.'); }
      const fd = fs.openSync(artifact.path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      try {
        const bytes = Buffer.alloc(Math.min(length, artifact.size - offset));
        const n = fs.readSync(fd, bytes, 0, bytes.length, offset);
        return { data: bytes.subarray(0, n).toString('base64'), size: artifact.size };
      } finally {
        fs.closeSync(fd);
      }
    }
    if (operation !== 'api') { throw new Error('Unsupported workspace operation.'); }
    const method = requiredString(body.method, 'method');
    const url = requiredString(body.path, 'path');
    // Policy refusals travel back as ordinary API responses, so the requesting
    // device can show a 403 instead of a bridge failure.
    if (!workspaceApiPath(method, url)) {
      return forbidden('WORKSPACE_FORBIDDEN', 'This operation is not available through a workspace bridge.');
    }
    if (workspaceHostOnlyRequest(method, url, body.body)) {
      return forbidden('HOST_ONLY_SETTING', 'This setting belongs to the host device and must be edited locally.');
    }
    const response = await contextStore.inject({ ...context, remoteRequest: body.remoteRequest === true }, (provenance) =>
      server.inject({
        method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url,
        headers: {
          ...provenance,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          // The guest forwards only its client's app name; the owner is derived
          // here from the bridge-authenticated device (see SessionOwner).
          ...(typeof body.sessionOwner === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(body.sessionOwner)
            ? { [SESSION_APP_HEADER]: body.sessionOwner } : {}),
          ...(body.body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(body.body !== undefined ? { payload: JSON.stringify(body.body) } : {}),
      }),
    );
    const contentType = response.headers['content-type'] as string | undefined;
    return {
      status: response.statusCode,
      contentType,
      disposition: response.headers['content-disposition'],
      body: response.rawPayload.toString('base64'),
    };
  };
  manager.start(application, executor);
  server.get('/v1/workspaces', async () => ({
    ok: true,
    workspaces: manager.list(),
    defaultId: manager.store.defaultId(),
    // The URL only; the saved registration token never leaves the service.
    ...(savedBridgeUrl() ? { savedBridgeUrl: savedBridgeUrl() } : {}),
  }));
  // A device-local bridge proxy; omitted, null or empty means direct.
  const proxyField = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === '') { return undefined; }
    if (typeof value !== 'string') { throw new Error('proxy must be a string.'); }
    return value;
  };
  server.post('/v1/workspaces', async (request) => {
    const b = objectBody(request.body);
    const bridgeUrl = requiredString(b.bridgeUrl, 'bridgeUrl');
    // Empty means the token saved when this device deployed that bridge.
    const token = b.registrationToken === undefined || b.registrationToken === '' ? savedBridgeToken(bridgeUrl) : b.registrationToken;
    return {
      ok: true,
      ...(await manager.create(
        requiredString(b.name, 'name'),
        bridgeUrl,
        requiredString(token, 'registrationToken'),
        proxyField(b.proxy),
      )),
    };
  });
  server.post('/v1/workspaces/join', async (request) => {
    const b = objectBody(request.body);
    return {
      ok: true,
      workspace: await manager.add(
        requiredString(b.bridgeUrl, 'bridgeUrl'),
        requiredString(b.invitation, 'invitation'),
        b.executor === true,
        proxyField(b.proxy),
      ),
    };
  });
  server.put('/v1/workspaces/default', async (request) => {
    const b = objectBody(request.body);
    manager.store.setDefault(requiredString(b.id, 'id'));
    return { ok: true, defaultId: manager.store.defaultId() };
  });
  server.put<{ Params: { id: string } }>('/v1/workspaces/:id/executor', async (request) => {
    const body = objectBody(request.body);
    if (typeof body.enabled !== 'boolean') { throw new Error('enabled must be a boolean.'); }
    const id = manager.store.get(request.params.id).id;
    if (!body.enabled) { cancelExecution?.(id); }
    await manager.setExecutor(id, body.enabled);
    return { ok: true, enabled: body.enabled };
  });
  server.put<{ Params: { id: string } }>('/v1/workspaces/:id/proxy', async (request) => {
    const body = objectBody(request.body);
    return { ok: true, workspace: manager.setProxy(manager.store.get(request.params.id).id, proxyField(body.proxy)) };
  });
  server.delete<{ Params: { id: string } }>('/v1/workspaces/:id', async (request) => {
    const id = manager.store.get(request.params.id).id;
    cancelExecution?.(id);
    await manager.remove(id);
    return { ok: true };
  });
  server.post<{ Params: { id: string; operation: string } }>(
    '/v1/workspaces/:id/manage/:operation',
    async (request) => {
      if (!['rename', 'invite', 'devices', 'revoke'].includes(request.params.operation)) {
        throw new Error('Unknown workspace operation.');
      }
      return {
        ok: true,
        ...((await manager.request(request.params.id, request.params.operation, request.body ?? {})) as object),
      };
    },
  );
  server.get<{ Params: { id: string; runId: string }; Querystring: { after?: string } }>(
    '/v1/workspaces/:id/run-events/:runId',
    async (request) => ({
      ok: true,
      ...((await manager.request(request.params.id, 'run.events', {
        runId: request.params.runId,
        after: Number(request.query.after ?? 0),
      })) as object),
    }),
  );
  server.get<{ Params: { id: string; runId: string }; Querystring: { after?: string } }>(
    '/v1/workspaces/:id/api/v1/runs/:runId/events',
    async (request, reply) => {
      let after = Number(request.headers['last-event-id'] ?? request.query.after ?? 0);
      if (!Number.isSafeInteger(after) || after < 0) { throw new Error('Invalid event cursor.'); }
      const poll = () =>
        manager.request(request.params.id, 'run.events', { runId: request.params.runId, after }) as Promise<{
          run: RunRecord;
          events: SequencedEvent[];
        }>;
      let batch = await poll();
      let closed = false;
      reply.hijack();
      reply.raw.on('close', () => {
        closed = true;
      });
      reply.raw.writeHead(200, SSE_HEADERS);
      const stop = startSseHeartbeat(reply);
      try {
        while (!closed) {
          for (const { seq, event } of batch.events) {
            if (seq <= after) { continue; }
            writeSse(reply, event.type, event, seq);
            after = seq;
          }
          if (batch.run.finishedAt && after >= batch.run.eventCount) { break; }
          batch = await poll();
        }
      } catch {
        /* Closing preserves the client's last sequence for reconnect. */
      } finally {
        stop();
        if (!closed) { reply.raw.end(); }
      }
    },
  );
  const remoteArtifact = async (workspaceId: string, runId: string, artifactId: string): Promise<RunArtifact> => {
    const response = await manager.request(workspaceId, 'api', {
      method: 'GET', path: `/v1/runs/${runId}/artifacts`,
    }) as { status: number; body: string };
    if (response.status !== 200) { throw new Error('Could not check the file on its source device.'); }
    const result = JSON.parse(Buffer.from(response.body, 'base64').toString('utf8'));
    const item = result.artifacts?.find((a: RunArtifact) => a.id === artifactId) as RunArtifact | undefined;
    if (!item || item.available === false) { throw MarifoldError.artifactNotFound(runId, artifactId); }
    return item;
  };
  const sendRemoteArtifact = async (workspaceId: string, runId: string, artifactId: string, reply: FastifyReply, inline = false) => {
    const item = await remoteArtifact(workspaceId, runId, artifactId);
    artifactHeaders(reply, item, inline);
    return remoteArtifactDownload(reply, transfers, item.size, workspaceId, input =>
      manager.request(workspaceId, 'artifact.read', { runId, artifactId, ...input }));
  };
  // The host's view ticket is served by the host's service, which this
  // device's browser may not reach. Re-issue it here, under this origin's policy.
  const remoteView = (workspaceId: string, payload: Buffer, reply: FastifyReply) => {
    const view = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
    const { path: hostPath, entry } = view;
    if (typeof hostPath !== 'string' || !/^\/v1\/artifact-views\/[a-f0-9]{48}\/$/.test(hostPath) || typeof entry !== 'string') {
      throw new Error('The workspace host returned an invalid artifact view.');
    }
    const local = views!.issueRemote(entry, async file => {
      const response = await manager.request(workspaceId, 'api', { method: 'GET', path: hostPath + file.split('/').map(encodeURIComponent).join('/') }) as { status: number; body: string };
      return { status: response.status, body: Buffer.from(response.body, 'base64') };
    });
    reply.header('cache-control', 'no-store');
    return { ...view, ...local, entryPath: `${local.path}${entry.split('/').map(encodeURIComponent).join('/')}` };
  };
  server.all<{ Params: { id: string; '*': string } }>('/v1/workspaces/:id/api/*', async (request, reply) => {
    const suffix = request.url.slice(request.url.indexOf('/api/') + 4);
    if (!workspaceApiPath(request.method, suffix)) { throw new Error('Unsupported workspace application route.'); }
    const artifact = /^\/v1\/runs\/([^/]+)\/artifacts\/([^/?]+)(?:\/(access|preview))?$/.exec(suffix.split('?')[0]);
    if (artifact) {
      const [, runId, artifactId, action] = artifact;
      const workspaceId = request.params.id;
      if (request.method === 'GET' && !action) { return sendRemoteArtifact(workspaceId, runId, artifactId, reply); }
      if (request.method === 'GET' && action === 'preview') {
        const result = await manager.request(workspaceId, 'artifact.read', { runId, artifactId, preview: true, variant: artifactPreviewVariant(new URLSearchParams(suffix.split('?')[1]).get('variant') ?? undefined) }) as { data: string };
        return reply.type('image/webp').header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').send(Buffer.from(result.data, 'base64'));
      }
      if (request.method === 'POST' && action === 'access' && tickets) {
        const purpose = objectBody(request.body).purpose;
        if (purpose !== 'download' && purpose !== 'image') { throw MarifoldError.configInvalid('Invalid file access purpose.'); }
        const item = await remoteArtifact(workspaceId, runId, artifactId);
        if (purpose === 'image' && !isPreviewableArtifact(item.mediaType)) { throw MarifoldError.configInvalid('This file is not a previewable image.'); }
        reply.header('cache-control', 'no-store');
        return { ok: true, ...tickets.issue(async response => {
          if (purpose === 'download') { return sendRemoteArtifact(workspaceId, runId, artifactId, response); }
          const result = await manager.request(workspaceId, 'artifact.read', { runId, artifactId, preview: true, variant: 'viewer' }) as { data: string };
          return response.type('image/webp').header('x-content-type-options', 'nosniff').send(Buffer.from(result.data, 'base64'));
        }) };
      }
    }
    const result = (await manager.request(
      request.params.id,
      'api',
      { method: request.method, path: suffix, remoteRequest: requestOrigin(request) === 'remote',
        ...(sessionApp(request) ? { sessionOwner: sessionApp(request) } : {}),
        ...(request.body !== undefined ? { body: request.body } : {}) },
      typeof request.headers['idempotency-key'] === 'string' ? request.headers['idempotency-key'] : undefined,
    )) as { status: number; contentType?: string; disposition?: string; body: string };
    if (views && result.status === 200 && request.method === 'POST' && /^\/v1\/artifacts\/[a-z2-7]{10}\/view$/.test(suffix)) {
      return remoteView(request.params.id, Buffer.from(result.body, 'base64'), reply);
    }
    reply.code(result.status);
    if (result.disposition) { reply.header('content-disposition', result.disposition); }
    if (result.contentType) { reply.type(result.contentType); }
    // The host chooses these bytes and their type. Never let a browser render
    // them as a document on this service's origin.
    reply.header('x-content-type-options', 'nosniff');
    reply.header('content-security-policy', "sandbox; default-src 'none'");
    return reply.send(Buffer.from(result.body, 'base64'));
  });
  server.addHook('onClose', async () => manager.close());
}
