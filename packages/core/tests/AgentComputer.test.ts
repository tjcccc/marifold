import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunWorkspace } from '../src/agent/RunWorkspace';
import type { AgentEvent } from '../src/agent/AgentEvents';
import { AgentComputer, upstreamFor } from '../src/computer/AgentComputer';
import { accountNameProblem, nextAccountUid, reconcileInput } from '../src/computer/AgentComputerAccounts';
import { agentComputerTools, ComputerExecTool, ComputerPutTool, mentionsAgentComputer } from '../src/computer/ComputerTools';
import { choosePlatform, parseImageReference } from '../src/computer/ImageDownload';
import { newProfileNameProblem } from '../src/profiles/ProfileName';
import { DeviceDelegateTool } from '../src/workspace/DeviceDelegateTool';

// The real build copies compiled files that only exist in dist.
const imageBuild = vi.hoisted(() => ({ run: async (_docker: unknown, _tag: string) => {} }));
vi.mock('../src/computer/AgentComputerImage', async importOriginal => ({
  ...await importOriginal<object>(),
  buildComputerImage: (docker: unknown, tag: string) => imageBuild.run(docker, tag),
  imageRecipe: () => 'r1',
}));

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) { fs.rmSync(dir, { recursive: true, force: true }); } });
function tempDir(): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'marifold-agent-computer-')));
  dirs.push(dir);
  return dir;
}

describe('agent computer', () => {
  it('maps the user proxy to an address the egress container can reach', () => {
    expect(upstreamFor('http://127.0.0.1:7890')).toBe('host.docker.internal:7890');
    expect(upstreamFor('http://localhost:7890/')).toBe('host.docker.internal:7890');
    expect(upstreamFor('http://192.168.50.5:7890')).toBe('192.168.50.5:7890');
    for (const bad of ['socks5://127.0.0.1:7890', 'http://u:p@127.0.0.1:7890', 'http://127.0.0.1', '127.0.0.1:7890', 'http://127.0.0.1:7890/path']) {
      expect(() => upstreamFor(bad), bad).toThrow();
    }
  });

  it('offers its tools only to profiles with access to an existing computer', () => {
    const configDir = tempDir();
    const computer = new AgentComputer(path.join(configDir, 'config.toml'), '/nonexistent/docker');
    const state = (value: object) => fs.writeFileSync(path.join(configDir, 'agent-computer.json'), JSON.stringify(value));
    const accounts = { writer: { uid: 2000, access: true, createdAt: 1 }, painter: { uid: 2001, access: false, createdAt: 1 } };
    state({ settings: {}, accounts });
    expect(agentComputerTools(computer, 'writer')).toEqual([]);
    state({ settings: {}, computer: { createdAt: 1 }, accounts });
    expect(agentComputerTools(computer, 'writer').map(tool => tool.definition.name)).toEqual(['computer_exec', 'computer_write_file', 'computer_put', 'computer_get']);
    expect(agentComputerTools(computer, 'painter')).toEqual([]);
    // Per-profile computers from before 0.90 grant nothing.
    state({ settings: {}, computers: { writer: { createdAt: 1 } } });
    expect(agentComputerTools(computer, 'writer')).toEqual([]);
  });

  it('does not call a recorded computer missing when Docker cannot be asked', async () => {
    const dir = tempDir();
    const computer = new AgentComputer(path.join(dir, 'config.toml'), '/nonexistent/docker');
    expect((await computer.status([])).computer.state).toBe('missing');
    fs.writeFileSync(path.join(dir, 'agent-computer.json'), JSON.stringify({ settings: {}, computer: { createdAt: 1 }, accounts: {}, pendingRemovals: [] }));
    expect((await computer.status([])).computer.state).toBe('unknown');
  });

  it('finds its computer after the configuration moves, once the computer has answered', async () => {
    const docker = path.join(tempDir(), 'docker');
    const fakeDocker = (inspectExit: number) => fs.writeFileSync(docker, `#!/bin/sh\n[ "$1" = inspect ] && { echo 'id true'; exit ${inspectExit}; }\nexit 0\n`, { mode: 0o755 });
    const oldDir = tempDir();
    const stateFile = path.join(oldDir, 'agent-computer.json');
    const account = { uid: 2000, access: true, createdAt: 1 };
    fs.writeFileSync(stateFile, JSON.stringify({ settings: {}, computer: { createdAt: 1 }, accounts: { default: account, writer: { ...account, uid: 2001 }, painter: { ...account, uid: 2002 } } }));
    const original = new AgentComputer(path.join(oldDir, 'config.toml'), docker);

    // No container under this ID: it may be the wrong one, so it is not recorded.
    fakeDocker(1);
    await original.removeAccount('writer');
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8'))).not.toHaveProperty('instance');
    fakeDocker(0);
    await original.removeAccount('painter');

    const newDir = tempDir();
    fs.copyFileSync(stateFile, path.join(newDir, 'agent-computer.json'));
    const moved = new AgentComputer(path.join(newDir, 'config.toml'), docker);
    expect(moved.containerName).toBe(original.containerName);
    // Removing the computer keeps the ID, which names the image that stays.
    await moved.remove();
    expect(new AgentComputer(path.join(newDir, 'config.toml'), docker).imageTag).toBe(original.imageTag);
    expect(new AgentComputer(path.join(tempDir(), 'config.toml'), docker).instance).not.toBe(original.instance);
  });

  it('builds a missing image once and tells each waiting command why', async () => {
    const dir = tempDir();
    const docker = path.join(dir, 'docker');
    const built = path.join(dir, 'built');
    // Everything succeeds except inspecting the image before it is built.
    fs.writeFileSync(docker, `#!/bin/sh\ncase "$*" in "image inspect"*) [ -f '${built}' ]; exit $?;; inspect*) echo 'id true';; esac\nexit 0\n`, { mode: 0o755 });
    const computer = new AgentComputer(path.join(dir, 'config.toml'), docker);
    let builds = 0;
    let finish = () => {};
    imageBuild.run = () => new Promise<void>(resolve => { builds += 1; finish = () => { fs.writeFileSync(built, ''); resolve(); }; });

    await computer.prepareImage();
    expect(builds).toBe(0);
    fs.writeFileSync(path.join(dir, 'agent-computer.json'), JSON.stringify({ settings: {}, computer: { createdAt: 1 }, accounts: { writer: { uid: 2000, access: true, createdAt: 1 } } }));
    const background = computer.prepareImage();
    await vi.waitFor(() => expect(builds).toBe(1));
    const events: AgentEvent[] = [];
    const exec = new ComputerExecTool(computer, 'writer').execute({ command: 'true' }, { cwd: dir, outputLimit: 1000, callId: 'c1', emitEvent: event => { events.push(event); } });
    let waiting = 0;
    const ready = computer.ready('writer', () => { waiting += 1; });
    await vi.waitFor(() => expect([events.length, waiting]).toEqual([1, 1]));
    expect(events[0]).toMatchObject({ type: 'tool_progress', callId: 'c1' });
    finish();
    await Promise.all([background, exec, ready]);
    expect(builds).toBe(1);

    // With the image there, nothing is announced.
    await computer.ready('writer', () => { waiting += 1; });
    expect(waiting).toBe(1);
  });

  it('reuses an image with the same recipe instead of building', async () => {
    const dir = tempDir();
    const docker = path.join(dir, 'docker');
    const log = path.join(dir, 'log');
    // The version's own tag is missing; an older image carries recipe r1.
    fs.writeFileSync(docker, `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in "image inspect"*) exit 1;; "images -q"*label=dev.marifold.computer.recipe=r1) echo old123;; esac\nexit 0\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'agent-computer.json'), JSON.stringify({ settings: {}, computer: { createdAt: 1 }, accounts: {} }));
    const computer = new AgentComputer(path.join(dir, 'config.toml'), docker);
    let builds = 0;
    imageBuild.run = async () => { builds += 1; };

    await computer.prepareImage();
    expect(builds).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toContain(`tag old123 ${computer.imageTag}\n`);
  });

  it('changes the image recipe with the base image or the egress proxy', async () => {
    const { imageRecipe } = await vi.importActual<typeof import('../src/computer/AgentComputerImage')>('../src/computer/AgentComputerImage');
    const dir = tempDir();
    const write = (proxy: string) => { fs.writeFileSync(path.join(dir, 'EgressFilter.js'), 'f'); fs.writeFileSync(path.join(dir, 'EgressProxy.js'), proxy); };
    write('p1');
    const first = imageRecipe('ubuntu:24.04', dir);
    expect(imageRecipe('ubuntu:24.04', dir)).toBe(first);
    expect(imageRecipe('mirror/ubuntu:24.04', dir)).not.toBe(first);
    write('p2');
    expect(imageRecipe('ubuntu:24.04', dir)).not.toBe(first);
  });

  it('accepts only new profile names that can be account names', () => {
    for (const name of ['writer', 'dev_test', 'x-runner', `a${'b'.repeat(31)}`]) { expect(newProfileNameProblem(name), name).toBeUndefined(); }
    for (const name of ['Writer', '1writer', '-x', `a${'b'.repeat(32)}`, 'root', 'ubuntu', 'marifold-agents']) { expect(newProfileNameProblem(name), name).toBeDefined(); }
    expect(accountNameProblem('MyBot')).toContain('marifold profile rename MyBot');
    expect(newProfileNameProblem('marifold')).toBeDefined();
    expect(reconcileInput({ default: { uid: 2000, access: true, createdAt: 1 }, writer: { uid: 2001, access: false, createdAt: 1 } }, [{ uid: 2002, name: 'gone' }]))
      .toBe('rm 2002 gone\nadd 2000 marifold\nadd 2001 writer\n');
    expect(nextAccountUid({ a: { uid: 2004, access: true, createdAt: 1 } }, [{ uid: 2007, name: 'gone' }])).toBe(2008);
    expect(nextAccountUid({}, [])).toBe(2000);
  });

  it('recognizes requests about the agent computer, not the user\'s', () => {
    for (const text of ['install ffmpeg on your computer', 'use your own linux machine to build it', 'run it on the agent computer', 'in your sandbox', '用你的电脑跑一下', '在你自己的虚拟机里安装']) {
      expect(mentionsAgentComputer(text), text).toBe(true);
    }
    for (const text of ['restart tailscale on my computer', 'computer science homework', 'check the office computer', '我的电脑']) {
      expect(mentionsAgentComputer(text), text).toBe(false);
    }
  });

  it('never sends credentials or Marifold state, even with approval', () => {
    const home = tempDir();
    const workspace = { userHome: home, rootDir: path.join(home, '.marifold', 'runs', 'r1'), deniedRoots: [], readRoots: [], readOnlyFiles: [], cwd: home } as unknown as RunWorkspace;
    for (const dir of ['.ssh', '.marifold/runs/r1', 'Documents/brief']) { fs.mkdirSync(path.join(home, dir), { recursive: true }); }
    const put = new ComputerPutTool({} as AgentComputer, 'writer');
    const assess = (source: string) => put.assessRisk({ source }, { cwd: home, outputLimit: 1000, workspace });
    for (const source of ['~/.ssh', '~/.ssh/id_ed25519', '~/.marifold', '~', '~/.config/gh/hosts.yml']) {
      expect(assess(source), source).toMatchObject({ blocked: true });
    }
    expect(assess('~/Documents/brief')).toMatchObject({ escalate: true });
    expect(assess(path.join(workspace.rootDir, 'out.txt'))).not.toMatchObject({ blocked: true });
  });

  it('names images the way Docker does when downloading them through the proxy', () => {
    expect(parseImageReference('ubuntu:24.04')).toEqual({ registry: 'registry-1.docker.io', repository: 'library/ubuntu', reference: '24.04', name: 'docker.io/library/ubuntu:24.04' });
    expect(parseImageReference('someone/tool')).toMatchObject({ repository: 'someone/tool', reference: 'latest' });
    expect(parseImageReference('mirror.example.com:5000/library/ubuntu:24.04')).toMatchObject({ registry: 'mirror.example.com:5000', repository: 'library/ubuntu', reference: '24.04' });
    const digest = `sha256:${'a'.repeat(64)}`;
    expect(parseImageReference(`ubuntu@${digest}`)).toMatchObject({ repository: 'library/ubuntu', reference: digest });
    const manifests = [
      { mediaType: 'm', digest: 'amd', size: 1, platform: { os: 'linux', architecture: 'amd64' } },
      { mediaType: 'm', digest: 'v7', size: 1, platform: { os: 'linux', architecture: 'arm', variant: 'v7' } },
      { mediaType: 'm', digest: 'arm64', size: 1, platform: { os: 'linux', architecture: 'arm64', variant: 'v8' } },
    ];
    expect(choosePlatform(manifests, 'linux/arm64')?.digest).toBe('arm64');
    expect(choosePlatform(manifests, 'linux/amd64')?.digest).toBe('amd');
    expect(choosePlatform(manifests, 'linux/riscv64')).toBeUndefined();
  });

  it('warns in delegate approvals when the run can also use the agent computer', () => {
    const start = async () => { throw new Error('not used'); };
    expect(new DeviceDelegateTool(start).assessRisk().reason).not.toContain('agent computer');
    expect(new DeviceDelegateTool(start, () => true).assessRisk()).toMatchObject({ escalate: true, persistable: false, reason: expect.stringContaining('agent computer') });
    // Delegating to the device the run already executes on is refused without a prompt.
    const current = (device: string) => device === 'studio' ? 'studio' : undefined;
    expect(new DeviceDelegateTool(start, () => false, current).assessRisk({ device: 'studio', objective: 'pwd' }))
      .toMatchObject({ blocked: true, reason: expect.stringContaining('already executes on studio') });
    expect(new DeviceDelegateTool(start, () => false, current).assessRisk({ device: 'host', objective: 'pwd' })).toMatchObject({ escalate: true });
  });
});
