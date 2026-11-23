import { afterEach, describe, expect, it } from 'vitest';
import { DeviceExecution } from '@marifold/core';
import { createMarifoldService, startMarifoldService } from '../src';
import { cleanupTempDirs, fixtureLoadedConfig, tempDir } from './helpers';

afterEach(() => {
  cleanupTempDirs();
});

describe('MarifoldService security', () => {
  it('shows per-profile execution modes and turns a profile off, never on', async () => {
    const loadedConfig = fixtureLoadedConfig(tempDir());
    const server = createMarifoldService({ loadedConfig, scheduler: false });
    try {
      const device = new DeviceExecution(loadedConfig.configPath);
      const modes = async () => Object.fromEntries((await server.inject({ method: 'GET', url: '/v1/device-execution' })).json().profiles
        .map((entry: { name: string; mode: string }) => [entry.name, entry.mode]));
      expect(await modes()).toMatchObject({ default: 'full' });
      const refused = await server.inject({ method: 'PUT', url: '/v1/device-execution', payload: { profile: 'default', mode: 'full' } });
      expect(refused.statusCode).toBe(400);
      expect(refused.json().error.message).toContain('marifold execution mode full --profile default');
      const unnamed = await server.inject({ method: 'PUT', url: '/v1/device-execution', payload: { mode: 'scoped' } });
      expect(unnamed.statusCode).toBe(400);
      const off = await server.inject({ method: 'PUT', url: '/v1/device-execution', payload: { profile: 'default', mode: 'scoped' } });
      expect(off.statusCode).toBe(200);
      expect(await modes()).toMatchObject({ default: 'scoped' });
      expect(device.mode('default')).toBe('scoped');
    } finally {
      await server.close();
    }
  });

  it('listens on the wildcard host in tokenless private mode', async () => {
    const result = await startMarifoldService({
      loadedConfig: fixtureLoadedConfig(tempDir()),
      host: '0.0.0.0',
      port: 0,
      scheduler: false,
    });
    try {
      expect(result.host).toBe('0.0.0.0');
      const address = result.server.server.address();
      if (!address || typeof address === 'string') { throw new Error('Expected an IP socket address.'); }
      const health = await fetch(`http://127.0.0.1:${address.port}/health`);
      expect(health.status).toBe(200);
    } finally {
      await result.server.close();
    }
  });

  it('allows LAN, link-local, and Tailscale peers while rejecting public source addresses', async () => {
    const server = createMarifoldService({
      loadedConfig: fixtureLoadedConfig(tempDir()),
      host: '0.0.0.0',
      scheduler: false,
    });
    try {
      for (const remoteAddress of [
        '127.0.0.1',
        '10.1.2.3',
        '172.16.1.2',
        '192.168.1.2',
        '169.254.1.2',
        '100.64.1.2',
        '100.127.255.254',
        '::1',
        'fd7a:115c:a1e0::1',
        'fe80::1',
        '::ffff:192.168.1.2',
      ]) {
        const response = await server.inject({
          method: 'GET',
          url: '/v1/status',
          remoteAddress,
          headers: { host: '192.168.1.10:32140' },
        });
        expect(response.statusCode, remoteAddress).toBe(200);
      }

      for (const remoteAddress of ['8.8.8.8', '100.128.0.1', '172.32.0.1', '2001:4860:4860::8888']) {
        const response = await server.inject({
          method: 'GET',
          url: '/v1/status',
          remoteAddress,
          headers: {
            host: '192.168.1.10:32140',
            'x-forwarded-for': '192.168.1.2',
          },
        });
        expect(response.statusCode, remoteAddress).toBe(403);
        expect(response.json().error.code, remoteAddress).toBe('NETWORK_FORBIDDEN');
      }
    } finally {
      await server.close();
    }
  });

  it('rejects DNS-rebinding hosts in tokenless private mode', async () => {
    const server = createMarifoldService({
      loadedConfig: fixtureLoadedConfig(tempDir()),
      host: '0.0.0.0',
      scheduler: false,
    });
    try {
      const rebound = await server.inject({
        method: 'GET',
        url: '/v1/status',
        remoteAddress: '192.168.1.2',
        headers: { host: 'evil.example.com' },
      });
      expect(rebound.statusCode).toBe(403);
      expect(rebound.json().error.code).toBe('ORIGIN_FORBIDDEN');

      for (const host of [
        '100.101.102.103:32140',
        '[fd7a:115c:a1e0::1]:32140',
        'marifold.local:32140',
        'device.tailnet.ts.net:32140',
      ]) {
        const allowed = await server.inject({
          method: 'GET',
          url: '/v1/status',
          remoteAddress: '100.101.102.103',
          headers: { host },
        });
        expect(allowed.statusCode, host).toBe(200);
      }
    } finally {
      await server.close();
    }
  });

  it('does not let bearer authentication widen the private network or Host boundary', async () => {
    const server = createMarifoldService({
      loadedConfig: fixtureLoadedConfig(tempDir(), {
        service: { token: 'sekret-token', corsOrigins: [] },
      }),
      host: '0.0.0.0',
      scheduler: false,
    });
    try {
      const publicPeer = await server.inject({
        method: 'GET',
        url: '/v1/status',
        remoteAddress: '8.8.8.8',
        headers: {
          host: '192.168.1.10:32140',
          authorization: 'Bearer sekret-token',
        },
      });
      expect(publicPeer.statusCode).toBe(403);
      expect(publicPeer.json().error.code).toBe('NETWORK_FORBIDDEN');

      const publicHost = await server.inject({
        method: 'GET',
        url: '/v1/status',
        remoteAddress: '192.168.1.2',
        headers: {
          host: 'public.example.com',
          authorization: 'Bearer sekret-token',
        },
      });
      expect(publicHost.statusCode).toBe(403);
      expect(publicHost.json().error.code).toBe('ORIGIN_FORBIDDEN');
    } finally {
      await server.close();
    }
  });

  it('requires the configured bearer token everywhere except /health', async () => {
    const loadedConfig = fixtureLoadedConfig(tempDir(), {
      service: { token: 'sekret-token', corsOrigins: [] },
    });
    const server = createMarifoldService({ loadedConfig, scheduler: false });
    try {
      const bare = await server.inject({ method: 'GET', url: '/v1/status' });
      expect(bare.statusCode).toBe(401);
      expect(bare.json().error.code).toBe('UNAUTHORIZED');

      const wrong = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { authorization: 'Bearer nope' },
      });
      expect(wrong.statusCode).toBe(401);

      const good = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { authorization: 'Bearer sekret-token' },
      });
      expect(good.statusCode).toBe(200);

      const health = await server.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);

      // Unknown routes are protected too (auth runs before route matching).
      const unknown = await server.inject({ method: 'GET', url: '/v1/nope' });
      expect(unknown.statusCode).toBe(401);
    } finally {
      await server.close();
    }
  });

  it('gates path variants of /v1 on the normalized pathname (fail closed)', async () => {
    const loadedConfig = fixtureLoadedConfig(tempDir(), {
      service: { token: 'sekret-token', corsOrigins: [] },
    });
    const server = createMarifoldService({ loadedConfig, scheduler: false });
    try {
      // Each of these previously missed the raw-URL prefix check and fell
      // through unauthenticated (to a 404); they must now demand the token.
      for (const url of ['//v1/config', '/v1?x=1', '/v1/../v1/config', '/%761/config']) {
        const response = await server.inject({ method: 'GET', url });
        expect(response.statusCode, url).toBe(401);
      }

      // Normalization must not gate the public shell paths.
      const health = await server.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('prefers the explicit auth option over the config token', async () => {
    const loadedConfig = fixtureLoadedConfig(tempDir(), {
      service: { token: 'config-token', corsOrigins: [] },
    });
    const server = createMarifoldService({ loadedConfig, scheduler: false, auth: { token: 'flag-token' } });
    try {
      const viaConfig = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { authorization: 'Bearer config-token' },
      });
      expect(viaConfig.statusCode).toBe(401);

      const viaFlag = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { authorization: 'Bearer flag-token' },
      });
      expect(viaFlag.statusCode).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('reports an environment-resolved bearer token in the sanitized config view', async () => {
    const envName = 'MARIFOLD_TEST_SERVICE_TOKEN';
    process.env[envName] = 'env-token';
    const loadedConfig = fixtureLoadedConfig(tempDir(), {
      service: { tokenEnv: envName, corsOrigins: [] },
    });
    const server = createMarifoldService({ loadedConfig, scheduler: false });
    try {
      const response = await server.inject({
        method: 'GET',
        url: '/v1/config',
        headers: { authorization: 'Bearer env-token' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().config.service).toMatchObject({
        tokenEnv: envName,
        hasToken: true,
      });
      expect(JSON.stringify(response.json())).not.toContain('env-token');
    } finally {
      delete process.env[envName];
      await server.close();
    }
  });

  it('applies the CORS origin allowlist with a preflight short-circuit', async () => {
    const loadedConfig = fixtureLoadedConfig(tempDir(), {
      service: { corsOrigins: ['http://localhost:5173'] },
    });
    const server = createMarifoldService({ loadedConfig, scheduler: false });
    try {
      const preflight = await server.inject({
        method: 'OPTIONS',
        url: '/v1/tasks',
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type, authorization, idempotency-key',
        },
      });
      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(preflight.headers['access-control-allow-methods']).toContain('POST');
      expect(preflight.headers['access-control-allow-headers']).toContain('last-event-id');
      expect(preflight.headers['access-control-allow-headers']).toContain('idempotency-key');

      const allowed = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { origin: 'http://localhost:5173' },
      });
      expect(allowed.statusCode).toBe(200);
      expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

      const denied = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { origin: 'https://evil.example.com' },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error.code).toBe('ORIGIN_FORBIDDEN');

      // Non-browser clients (no Origin header) are unaffected.
      const curlStyle = await server.inject({ method: 'GET', url: '/v1/status' });
      expect(curlStyle.statusCode).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('rejects cross-origin browsers entirely when no origins are allowed', async () => {
    const server = createMarifoldService({ loadedConfig: fixtureLoadedConfig(tempDir()), scheduler: false });
    try {
      const denied = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { origin: 'http://localhost:5173' },
      });
      expect(denied.statusCode).toBe(403);
    } finally {
      await server.close();
    }
  });

  it('rejects non-loopback Host headers (DNS rebinding)', async () => {
    const server = createMarifoldService({ loadedConfig: fixtureLoadedConfig(tempDir()), scheduler: false });
    try {
      const rebound = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { host: 'evil.example.com' },
      });
      expect(rebound.statusCode).toBe(403);
      expect(rebound.json().error.code).toBe('ORIGIN_FORBIDDEN');

      const loopback = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { host: '127.0.0.1:32140' },
      });
      expect(loopback.statusCode).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('accepts authenticated same-origin requests through a remote bind', async () => {
    const server = createMarifoldService({
      loadedConfig: fixtureLoadedConfig(tempDir(), {
        service: { token: 'sekret-token', corsOrigins: [] },
      }),
      host: '0.0.0.0',
      scheduler: false,
    });
    try {
      const unauthenticated = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: { host: '100.101.102.103:32140' },
      });
      expect(unauthenticated.statusCode).toBe(401);

      const sameOrigin = await server.inject({
        method: 'POST',
        url: '/v1/tasks',
        headers: {
          host: '100.101.102.103:32140',
          origin: 'http://100.101.102.103:32140',
          authorization: 'Bearer sekret-token',
          'content-type': 'application/json',
        },
        payload: { objective: 'remote same-origin write' },
      });
      expect(sameOrigin.statusCode).toBe(201);

      const crossOrigin = await server.inject({
        method: 'GET',
        url: '/v1/status',
        headers: {
          host: '100.101.102.103:32140',
          origin: 'https://evil.example.com',
          authorization: 'Bearer sekret-token',
        },
      });
      expect(crossOrigin.statusCode).toBe(403);
      expect(crossOrigin.json().error.code).toBe('ORIGIN_FORBIDDEN');
    } finally {
      await server.close();
    }
  });
});
