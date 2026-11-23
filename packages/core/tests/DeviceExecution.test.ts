import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DeviceExecution, writePrivateJson, type DeviceJob } from '../src/agent/DeviceExecution';
import { ShellExecTool } from '../src/agent/tools/ShellExecTool';
import { ShellJobStatusTool } from '../src/agent/tools/ShellJobStatusTool';
import { WorkspaceExecutor } from '../src/workspace/WorkspaceExecutor';
import { resolveAgentConfig } from '../src/agent/ApprovalPolicy';
import type { ToolExecutionResult } from '../src/agent/ToolRegistry';

// Detached workers execute shipped JavaScript, including in this integration test.
// Run the core build first (as in the full repository gate).
const BuiltDeviceExecution: typeof DeviceExecution = require('../dist/agent/DeviceExecution').DeviceExecution;
const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) { fs.rmSync(directory, { recursive: true, force: true }); } });
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marifold-device-execution-'));
  directories.push(directory);
  return { directory, device: new BuiltDeviceExecution(path.join(directory, 'config.toml')) };
}
async function finished(device: DeviceExecution, id: string): Promise<DeviceJob> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const job = device.status(id);
    if (!['running', 'queued'].includes(job.state)) { return job; }
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error('Job did not finish.');
}
const context = { cwd: os.tmpdir(), outputLimit: 1000 };
describe('device-local full execution', () => {
  it('is full for the default profile only, set per profile, and always needs nonpersistent approval', () => {
    const { device } = fixture();
    const own = new ShellExecTool(device, 'default');
    const other = new ShellExecTool(device, 'writer');
    expect(own.assessRisk({ command: 'true', access: 'full' }, context)).toMatchObject({ blocked: false, escalate: true, persistable: false });
    expect(other.assessRisk({ command: 'true', access: 'full' }, context)).toMatchObject({ blocked: true,
      reason: expect.stringContaining('marifold execution mode full --profile writer') });
    expect(own.assessRisk({ command: 'true', access: 'anything' }, context).blocked).toBe(true);
    device.setMode('writer', 'full');
    expect(other.assessRisk({ command: 'true', access: 'full' }, context).blocked).toBe(false);
    device.setMode('default', 'scoped');
    expect(own.assessRisk({ command: 'true', access: 'full' }, context).blocked).toBe(true);
    expect(device.mode('writer')).toBe('full');
    // Full opt-in never turns default shell calls into unrestricted commands.
    expect(other.assessRisk({ command: 'true' }, context).blocked).toBe(true);
    expect(() => device.setMode('../x', 'full')).toThrow('Invalid profile');
  });

  it('rechecks the profile mode at execution and refuses cancelled calls before spawning', async () => {
    const { device } = fixture();
    const tool = new ShellExecTool(device, 'default');
    tool.assessRisk({ command: 'true', access: 'full' }, context);
    device.setMode('default', 'scoped');
    await expect(tool.execute({ command: 'true', access: 'full' }, context)).rejects.toThrow('off for profile');
    device.setMode('default', 'full');
    await expect(tool.execute({ command: 'true', access: 'full' }, { ...context, signal: AbortSignal.abort() })).rejects.toThrow('cancelled');
    expect(device.recent()).toEqual([]);
  });

  it('runs with account permissions and persists completion after caller cancellation and controller recreation', async () => {
    const { directory, device } = fixture();
    const controller = new AbortController();
    const tool = new ShellExecTool(device, 'default');
    const result = await tool.execute({ command: 'sleep 0.2; printf durable > completed.txt; printf complete', access: 'full' },
      { ...context, cwd: directory, signal: controller.signal });
    const job = JSON.parse(result.content) as DeviceJob;
    controller.abort();
    const recovered = new BuiltDeviceExecution(path.join(directory, 'config.toml'));
    expect(await finished(recovered, job.id)).toMatchObject({ state: 'succeeded', output: 'complete', exitCode: 0 });
    expect(fs.readFileSync(path.join(directory, 'completed.txt'), 'utf8')).toBe('durable');
    expect(fs.existsSync(path.join(device.directory, job.id, 'request.json'))).toBe(false);
    expect(JSON.parse((await new ShellJobStatusTool(recovered, 'default').execute({}, context)).content).enable).toBeUndefined();
    device.setMode('default', 'scoped');
    const status = await new ShellJobStatusTool(recovered, 'default').execute({ job_id: job.id }, context);
    expect(JSON.parse(status.content)).toMatchObject({ mode: 'scoped', job: { state: 'succeeded' },
      enable: expect.stringContaining('marifold execution mode full --profile default') });
  });

  it('reports failure and bounded output without retrying the command', async () => {
    const { directory, device } = fixture();
    const job = await device.start('printf x >> count; printf failure >&2; exit 7', directory, process.env, { profile: 'default' });
    expect(await finished(device, job.id)).toMatchObject({ state: 'failed', output: 'failure', exitCode: 7 });
    device.status(job.id);
    expect(fs.readFileSync(path.join(directory, 'count'), 'utf8')).toBe('x');
    await expect(new ShellJobStatusTool(device).execute({ job_id: '../../policy.json' }, context)).rejects.toThrow('Invalid');
  });

  it('fails closed for malformed or symlinked policy, ignores the device-wide format, and isolates configs', () => {
    const { directory, device } = fixture();
    const policy = path.join(device.directory, 'policy.json');
    device.setMode('writer', 'full');
    expect(new DeviceExecution(path.join(directory, 'other.toml')).mode('writer')).toBe('scoped');
    expect(device.mode(undefined)).toBe('scoped');
    fs.writeFileSync(policy, 'bad');
    expect(device.mode('default')).toBe('scoped');
    // Replacing a damaged policy keeps the full-by-default profile closed.
    device.setMode('writer', 'scoped');
    expect(device.mode('default')).toBe('scoped');
    fs.unlinkSync(policy);
    writePrivateJson(policy, { mode: 'full' });
    expect([device.mode('default'), device.mode('writer')]).toEqual(['full', 'scoped']);
    fs.unlinkSync(policy);
    const outside = path.join(directory, 'outside.json');
    fs.writeFileSync(outside, '{"profiles":{"writer":"full"}}', { mode: 0o600 });
    fs.symlinkSync(outside, policy);
    expect([device.mode('default'), device.mode('writer')]).toEqual(['scoped', 'scoped']);
  });

  it('drops job records older than a week when starting a job', async () => {
    const { directory, device } = fixture();
    const fresh = await device.start('printf fresh', directory, process.env, { profile: 'default' });
    await finished(device, fresh.id);
    const oldId = '00000000-0000-4000-8000-000000000000';
    fs.mkdirSync(path.join(device.directory, oldId), { mode: 0o700 });
    writePrivateJson(path.join(device.directory, oldId, 'result.json'), {
      id: oldId, state: 'succeeded', createdAt: new Date(Date.now() - 8 * 24 * 60 * 60_000).toISOString(),
    });
    expect(device.recent().map(job => job.id)).toContain(oldId);
    const next = await device.start('printf next', directory, process.env, { profile: 'default' });
    await finished(device, next.id);
    expect(device.recent().map(job => job.id).sort()).toEqual([fresh.id, next.id].sort());
  });

  it('stops a job and its background children at the time limit and reports it', async () => {
    const { directory, device } = fixture();
    const started = Date.now();
    const job = await device.start('sleep 30 & sleep 30', directory, { ...process.env, MARIFOLD_TEST_DEVICE_JOB_LIMIT_MS: '1000' }, { profile: 'default' });
    const result = await finished(device, job.id);
    expect(result.state).toBe('failed');
    expect(result.output).toContain('exceeded the 1-second limit and was stopped');
    expect(Date.now() - started).toBeLessThan(9000);
  });

  it('never grants full access to another workspace device and hides local jobs from it', async () => {
    const { directory, device } = fixture();
    const remote = { workspaceId: 'workspace', senderDeviceId: 'host', hostDeviceId: 'host' };
    const executor = new WorkspaceExecutor(() => resolveAgentConfig({ approval: { shell: 'allow' } }), path.join(directory, 'runs'), [], undefined, device);
    try {
      device.setMode('default', 'full');
      await executor.handle('executor.prepare', { runId: 'first', cwd: directory }, remote);
      for (const [tool, input] of [['shell_exec', { access: 'full', command: 'true' }], ['sudo_exec', { command: 'true' }]] as const) {
        expect(await executor.handle('executor.assess', { runId: 'first', tool, input }, remote)).toMatchObject({ blocked: true });
      }
      const local = await device.start('printf local', directory, process.env, { profile: 'default' });
      await finished(device, local.id);
      const read = { runId: 'first', tool: 'shell_job_status', input: {} };
      const grant = await executor.handle('executor.assess', read, remote) as { grant: string };
      const status = JSON.parse((await executor.handle('executor.execute', { ...read, grant: grant.grant }, remote) as ToolExecutionResult).content);
      expect(status).toMatchObject({ mode: 'scoped', jobs: [], enable: expect.stringContaining('delegated from another workspace device') });
    } finally { executor.close(); }
  });
});
