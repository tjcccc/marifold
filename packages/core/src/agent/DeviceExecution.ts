import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { SudoCredentials } from './SudoCredentials';

export type DeviceExecutionMode = 'scoped' | 'full';
/** The personal assistant profile: full access until the owner sets it otherwise. */
export const FULL_ACCESS_DEFAULT_PROFILE = 'default';
/** Profile names as stored, including ones older than today's naming rule. */
const POLICY_PROFILE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

/** What an agent should tell the user when full access is off. */
export function fullAccessOffMessage(profile?: string): string {
  return profile === undefined
    ? 'This device runs work delegated from another workspace device scoped: full access and sudo_exec are not available here. Only the workspace host’s own profiles can use full access, on the host.'
    : `Full access is off for profile '${profile}' on this device. Only the owner can turn it on, in a terminal on this device: marifold execution mode full --profile ${profile} (no restart needed). No Web UI or profile permission setting enables it.`;
}
/** Explicit per-profile modes; undefined when the policy cannot be trusted. */
type ExecutionPolicy = Map<string, DeviceExecutionMode>;

/** The policy in an already checked private `directory`: empty when none was
 * set, undefined when damaged. A pre-profile `{ mode }` file grants nothing. */
export function readExecutionPolicy(directory: string): ExecutionPolicy | undefined {
  const file = path.join(directory, 'policy.json');
  try {
    if (!fs.existsSync(file)) { return new Map(); }
    const value = readPrivateJson(file).profiles;
    const profiles: ExecutionPolicy = new Map();
    if (value === undefined) { return profiles; }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) { return undefined; }
    for (const [name, mode] of Object.entries(value)) {
      if (!POLICY_PROFILE.test(name) || (mode !== 'scoped' && mode !== 'full')) { return undefined; }
      profiles.set(name, mode);
    }
    return profiles;
  } catch { return undefined; }
}

/** A damaged policy fails closed: every profile is scoped. */
export function modeFromPolicy(policy: ExecutionPolicy | undefined, profile: string): DeviceExecutionMode {
  if (!policy) { return 'scoped'; }
  return policy.get(profile) ?? (profile === FULL_ACCESS_DEFAULT_PROFILE ? 'full' : 'scoped');
}
const JOB_RETENTION_MS = 7 * 24 * 60 * 60_000;
export interface DeviceJob {
  id: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown';
  createdAt: string;
  commandHash?: string;
  finishedAt?: string;
  pid?: number;
  output?: string;
  exitCode?: number | null;
  /** Workspace that started the job through its bridge (before delegated full
   * access was removed); absent for local runs. */
  scope?: string;
}

/** Local per-profile policy: absent from config APIs and workspace RPC. The
 * service shows it and may turn a profile off; only the local CLI turns one on. */
export class DeviceExecution {
  readonly sudo = new SudoCredentials();
  readonly directory: string;
  constructor(configPath: string) {
    const resolved = path.resolve(configPath);
    this.directory = path.join(path.dirname(resolved), 'workspaces', 'device-execution',
      createHash('sha256').update(resolved).digest('hex').slice(0, 16));
  }

  /** Mode for runs of `profile` on this device. Requests without a local
   * profile (another workspace device delegating here) are always scoped. An
   * unreadable policy fails closed: every profile is scoped. */
  mode(profile?: string): DeviceExecutionMode {
    return profile === undefined ? 'scoped' : modeFromPolicy(this.policy(), profile);
  }

  /** Only the local CLI turns a profile full; the service may only set scoped. */
  setMode(profile: string, mode: DeviceExecutionMode): void {
    if (mode !== 'scoped' && mode !== 'full') { throw new Error('Expected scoped or full execution mode.'); }
    if (!POLICY_PROFILE.test(profile)) { throw new Error(`Invalid profile name '${profile}'.`); }
    // A damaged policy is replaced, still closed: the full-by-default profile
    // stays scoped unless this very call turns it on.
    const profiles = this.policy() ?? new Map([[FULL_ACCESS_DEFAULT_PROFILE, 'scoped' as const]]);
    profiles.set(profile, mode);
    this.prepare();
    writePrivateJson(path.join(this.directory, 'policy.json'), { profiles: Object.fromEntries(profiles) });
  }

  private policy(): ExecutionPolicy | undefined {
    try {
      if (!fs.existsSync(this.directory)) { return new Map(); }
      this.checkDirectory();
      return readExecutionPolicy(this.directory);
    } catch { return undefined; }
  }

  async start(command: string, cwd: string, environment: NodeJS.ProcessEnv, options: { profile: string; password?: Buffer }): Promise<DeviceJob> {
    const { profile, password } = options;
    if (this.mode(profile) !== 'full') { throw new Error(fullAccessOffMessage(profile)); }
    if (process.platform !== 'darwin' && process.platform !== 'linux') { throw new Error('Full access currently supports macOS and Linux.'); }
    const worker = path.join(__dirname, 'DeviceExecutionWorker.js');
    if (!fs.existsSync(worker)) { throw new Error('Device worker is missing. Build or reinstall Marifold.'); }
    this.prepare();
    this.prune();
    if (this.recent().filter(job => job.state === 'queued' || job.state === 'running').length >= 8) {
      throw new Error('Device already has eight active full-access jobs. Inspect their status before starting more.');
    }
    const id = randomUUID();
    const directory = path.join(this.directory, id);
    fs.mkdirSync(directory, { mode: 0o700 });
    const job: DeviceJob = { id, state: 'queued', createdAt: new Date().toISOString(),
      commandHash: createHash('sha256').update(command).digest('hex') };
    writePrivateJson(path.join(directory, 'result.json'), job);
    // Environment remains in memory; credentials are never serialized into the job.
    writePrivateJson(path.join(directory, 'request.json'), { command, cwd, profile, sudo: password !== undefined });
    const child = spawn(process.execPath, [worker, directory], {
      detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: environment,
    });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', error => {
        writePrivateJson(path.join(directory, 'result.json'), { ...job, state: 'failed', output: error.message, finishedAt: new Date().toISOString() });
        fs.rmSync(path.join(directory, 'request.json'), { force: true });
        reject(error);
      });
    });
    // Only an anonymous pipe carries the password, never argv, env, or a file.
    child.stdin?.on('error', () => { /* Worker startup failure is reported by job status. */ });
    await new Promise<void>(resolve => child.stdin!.end(password, resolve));
    child.unref();
    return job;
  }

  /** A scoped caller (a workspace's bridged request) sees only the jobs that
   * workspace started; the device's own runs see every job. */
  status(id: string, scope?: string): DeviceJob {
    if (!/^[a-f0-9-]{36}$/.test(id)) { throw new Error('Invalid shell job ID.'); }
    this.checkDirectory();
    const directory = path.join(this.directory, id);
    if (!fs.existsSync(directory)) { throw new Error('Unknown shell job ID.'); }
    assertPrivateDirectory(directory);
    const job = readPrivateJson(path.join(directory, 'result.json')) as unknown as DeviceJob;
    if (scope !== undefined && job.scope !== scope) { throw new Error('Unknown shell job ID.'); }
    if (job.state === 'running' && Date.now() - Date.parse(job.createdAt) > 11 * 60_000) {
      return { ...job, state: 'unknown', output: 'Job exceeded its reporting deadline. Inspect the device before retrying.' };
    }
    if (job.state === 'running' && job.pid) {
      try { process.kill(job.pid, 0); } catch {
        return { ...job, state: 'unknown', output: 'Worker is unavailable; outcome is unknown. Inspect the device before retrying.' };
      }
    }
    if (job.state === 'queued' && Date.now() - Date.parse(job.createdAt) > 30_000) {
      return { ...job, state: 'unknown', output: 'Worker did not report startup. Inspect the device before retrying.' };
    }
    return job;
  }

  recent(scope?: string): DeviceJob[] {
    if (!fs.existsSync(this.directory)) { return []; }
    this.checkDirectory();
    return fs.readdirSync(this.directory).filter(id => /^[a-f0-9-]{36}$/.test(id))
      .map(id => this.status(id)).filter(job => scope === undefined || job.scope === scope).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20)
      .map(({ output: _output, ...job }) => job);
  }

  /** Drop job records older than a week. Jobs run at most ten minutes, and
   * every status read scans this directory. */
  private prune(now = Date.now()): void {
    for (const id of fs.readdirSync(this.directory).filter(id => /^[a-f0-9-]{36}$/.test(id))) {
      try {
        const job = readPrivateJson(path.join(this.directory, id, 'result.json'));
        if (now - Date.parse(String(job.createdAt)) > JOB_RETENTION_MS) {
          fs.rmSync(path.join(this.directory, id), { recursive: true, force: true });
        }
      } catch { /* Unreadable records stay for inspection. */ }
    }
  }

  private checkDirectory(): void {
    assertPrivateDirectory(path.dirname(path.dirname(this.directory)));
    assertPrivateDirectory(path.dirname(this.directory));
    assertPrivateDirectory(this.directory);
  }
  private prepare(): void {
    // Do not follow a replaced policy directory out of the sandbox-denied tree.
    for (const directory of [path.dirname(path.dirname(this.directory)), path.dirname(this.directory), this.directory]) {
      try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
      }
      assertPrivateDirectory(directory);
    }
  }
}

export function assertPrivateDirectory(directory: string): void {
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o022) !== 0 ||
      (process.getuid && stat.uid !== process.getuid())) { throw new Error('Unsafe device execution directory.'); }
}

export function readPrivateJson(file: string): Record<string, unknown> {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024 || (stat.mode & 0o077) !== 0 ||
        (process.getuid && stat.uid !== process.getuid())) { throw new Error('Unsafe device execution file.'); }
    return JSON.parse(fs.readFileSync(fd, 'utf8'));
  } finally { fs.closeSync(fd); }
}

export function writePrivateJson(file: string, value: unknown): void {
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, file);
}
