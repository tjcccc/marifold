import * as os from 'node:os';
import type { FastifyInstance } from 'fastify';
import { type DeviceExecution, MarifoldError } from '@marifold/core';
import { objectBody } from './Validation';

/** This device's per-profile execution modes for its own Web UI. Turning a
 * profile full stays a local command (`marifold execution mode full --profile
 * <name>`), so a page that can reach the API never grants itself account-level
 * commands; turning one off only removes trust. `workspaceApiPath` keeps both
 * routes off the workspace bridge. */
export function registerDeviceExecutionRoutes(server: FastifyInstance, device: DeviceExecution, profiles: () => string[]): void {
  const view = () => ({ ok: true, device: os.hostname(), profiles: profiles().map(name => ({ name, mode: device.mode(name) })) });
  server.get('/v1/device-execution', async () => view());
  server.put('/v1/device-execution', async request => {
    const body = objectBody(request.body);
    if (typeof body.profile !== 'string' || !profiles().includes(body.profile)) {
      throw MarifoldError.configInvalid('Name an existing profile to turn off.');
    }
    if (body.mode !== 'scoped') {
      throw MarifoldError.configInvalid(`Full access can only be turned on locally: run marifold execution mode full --profile ${body.profile} on this device.`);
    }
    device.setMode(body.profile, 'scoped');
    return view();
  });
}
