import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { afterEach, describe, expect, it } from 'vitest';
import type { JSONValue } from '@priest-ai/core';
import { AskUserTool } from '../src/agent/tools/AskUserTool';
import { DelegateTool } from '../src/agent/tools/DelegateTool';
import { InspectAttachmentTool } from '../src/agent/tools/InspectAttachmentTool';
import { PythonPackageTool } from '../src/agent/tools/PythonPackageTool';
import { ReadAttachmentTool } from '../src/agent/tools/ReadAttachmentTool';
import { ReadFileTool } from '../src/agent/tools/ReadFileTool';
import { SearchAttachmentTool } from '../src/agent/tools/SearchAttachmentTool';
import { ShellExecTool } from '../src/agent/tools/ShellExecTool';
import type { DeviceExecution } from '../src/agent/DeviceExecution';
import { ReadWebPageTool } from '../src/agent/tools/ReadWebPageTool';
import { WebSearchTool } from '../src/agent/tools/WebSearchTool';
import { isInsideWorkspace, WriteFileTool } from '../src/agent/tools/WriteFileTool';
import { SkillManagementTool } from '../src/agent/tools/SkillManagementTool';
import { SkillAppContextTool, SkillAppManagementTool } from '../src/agent/tools/SkillAppTools';
import { AppStore } from '../src/app/AppStore';
import { compileSkillApp } from '../src/app/SkillAppCompiler';
import { preApproved } from '../src/agent/ApprovalPolicy';
import { createRunWorkspace } from '../src/agent/RunWorkspace';
import { capToolOutput, type ToolExecutionContext, ToolRegistry } from '../src/agent/ToolRegistry';
import { SkillStore } from '../src/skill/SkillStore';
import { getBuiltInSkill } from '../src/skill/BuiltInSkills';
import {
  ensurePythonEnvironment,
  findExecutable,
  pythonInVenv,
  runScopedProcess,
} from '../src/agent/ScopedProcess';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marifold-tools-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function context(cwd: string, outputLimit = 100000): ToolExecutionContext {
  return { cwd, outputLimit };
}

function scopedContext(cwd: string, outputLimit = 100000): ToolExecutionContext {
  const container = path.dirname(cwd);
  return {
    cwd,
    outputLimit,
    workspace: createRunWorkspace({
      id: 'tool_test',
      cwd,
      runsDir: path.join(container, '.marifold-test', 'runs'),
      userHome: container,
    }),
  };
}

describe('WebSearchTool', () => {
  it('bounds attempts and duplicate searches per run while allowing independent runs', async () => {
    const tool = new WebSearchTool({ search: async () => [] });
    const ctx = context(tempDir());
    expect((await tool.execute({ query: 'first' }, ctx)).isError).toBeUndefined();
    expect((await tool.execute({ query: 'first' }, ctx)).isError).toBe(true);
    await tool.execute({ query: 'second' }, ctx);
    await tool.execute({ query: 'third' }, ctx);
    expect((await tool.execute({ query: 'fourth' }, ctx)).isError).toBe(true);
    expect((await tool.execute({ query: 'fourth' }, context(tempDir()))).isError).toBeUndefined();
  });
  it('bounds page-read attempts and includes source provenance', async () => {
    const tool = new ReadWebPageTool({ read: async () => ({ url: 'https://public.org', title: 'Source', text: 'Evidence', fetchedAt: '2026-09-13', truncated: false }) } as never);
    const ctx = context(tempDir());
    const result = await tool.execute({ url: 'https://public.org' }, ctx);
    expect(result.content).toContain('not publication time');
    expect(result.content).toContain('https://public.org');
    expect((await tool.execute({ url: 'https://public.org' }, ctx)).content).toContain('already attempted');
    await tool.execute({ url: 'https://public.org/2' }, ctx);
    await tool.execute({ url: 'https://public.org/3' }, ctx);
    expect((await tool.execute({ url: 'https://public.org/4' }, ctx)).content).toContain('budget exhausted');
  });
  it('exposes backend failure details in the renderer summary and bounds model output', async () => {
    const tool = new WebSearchTool({ search: async () => { throw new Error('Brave HTML: HTTP 429'); } });
    const result = await tool.execute({ query: '上海今天的天气' }, context(tempDir()));
    expect(result.isError).toBe(true);
    expect(result.summary).toContain('Brave HTML: HTTP 429');
    expect(result.summary).toContain('上海今天的天气');
    expect(result.content).toContain('Brave HTML: HTTP 429');
    const large = new WebSearchTool({ search: async () => { throw new Error('x'.repeat(2000)); } });
    const bounded = await large.execute({ query: 'test' }, context(tempDir(), 100));
    expect(bounded.summary.length).toBeLessThan(500);
    expect(bounded.content).toContain('truncated');
  });
});

describe('ToolRegistry', () => {
  it('rejects duplicate tool names', () => {
    const registry = new ToolRegistry();
    registry.register(new ReadFileTool());
    expect(() => registry.register(new ReadFileTool())).toThrow(/already registered/);
  });

  it('caps tool output with a truncation marker', () => {
    expect(capToolOutput('abcdef', 3)).toContain('abc');
    expect(capToolOutput('abcdef', 3)).toContain('truncated');
    expect(capToolOutput('abc', 10)).toBe('abc');
  });

  it('keeps head AND tail when capping a large output', () => {
    const content = `HEAD${'x'.repeat(100)}TAIL`;
    const out = capToolOutput(content, 20);
    expect(out).toContain('HEAD');
    expect(out).toContain('TAIL'); // the end survives, unlike head-only truncation
    expect(out).toContain('truncated');
    expect(out.length).toBeLessThan(content.length);
  });

  it('gives every built-in tool explicit positive and negative affordances', () => {
    const tools = [
      new AskUserTool(),
      new InspectAttachmentTool(),
      new ReadAttachmentTool(),
      new SearchAttachmentTool(),
      new ReadFileTool(),
      new WriteFileTool(),
      new ShellExecTool(),
      new PythonPackageTool(),
      new WebSearchTool({ search: async () => [] }),
      new ReadWebPageTool(),
      new DelegateTool({
        ask: async () => ({ ok: true, text: '' }),
        listProfileNames: () => [],
      }),
      skillManagementTool(),
      new SkillAppContextTool({
        activeProfile: 'writer',
        appsDir: '/tmp/apps',
        listApps: () => [],
        listProfiles: () => [],
        listSkills: () => [],
      }),
      new SkillAppManagementTool({
        appsDir: '/tmp/apps',
        createStore: appsDir => new AppStore(appsDir),
      }),
    ];

    for (const tool of tools) {
      expect(tool.definition.description, tool.definition.name).toContain('When to use:');
      expect(tool.definition.description, tool.definition.name).toContain('When NOT to use:');
    }
  });
});

describe('SkillAppContextTool', () => {
  it('reports the exact Markdown and Download authoring contract', async () => {
    const tool = new SkillAppContextTool({
      activeProfile: 'writer',
      appsDir: '/tmp/apps',
      listApps: () => [],
      listProfiles: () => [],
      listSkills: () => [],
    });
    const result = JSON.parse((await tool.execute()).content) as {
      contract: {
        outputs: string[];
        constraints: string[];
        templates: { v1: string; v1Skill: string; v2: string };
        bundle: { v1: string[]; v2: string[] };
      };
    };

    expect(result.contract.outputs).toEqual([
      'Markdown(label, state, { showLabel?, grow?, copyable?, sourceToggle?, placeholder? })',
      'Download(label, state, { filename, mediaType?, description?, showLabel?, grow? })',
    ]);
    expect(result.contract.constraints).toContain(
      'Markdown and Download may bind the same text output State; Download creates the file in the renderer without filesystem access',
    );
    expect(result.contract.constraints).toContain(
      'each Download is one text file with a static filename; multiple components make multiple static downloads, while binary files, per-run filenames, and dynamic file collections are unsupported',
    );
    expect(result.contract.templates.v1).toContain("registerModel('provider/model'");
    expect(result.contract.templates.v1).toContain("Download('Download result', result");
    expect(result.contract.templates.v1Skill).toContain('{{request}}');
    expect(result.contract.templates.v2).toContain("registerProfile('profile-name'");
    // The builder must only ever be taught templates that compile.
    for (const template of [result.contract.templates.v1, result.contract.templates.v2]) {
      expect(compileSkillApp(template, 'app-name/skillapp.ts').layout[0]!.children)
        .toContainEqual(expect.objectContaining({ component: 'row', align: 'center' }));
    }
    expect(result.contract.bundle.v1).toContain('include skills/<skill-name>/SKILL.md whose frontmatter name matches registerSkill');
    expect(result.contract.bundle.v2).toContain('do not copy the profile Skill into the App bundle');
  });
});

describe('SkillAppManagementTool', () => {
  it('statically validates and atomically creates an interactive App bundle', async () => {
    const root = tempDir();
    const appsDir = path.join(root, 'apps');
    const effects: Array<{ appName: string; action: string }> = [];
    const tool = new SkillAppManagementTool({
      appsDir,
      createStore: directory => new AppStore(directory, {
        resolveProfileSkill: (_profile, skillName) => getBuiltInSkill(skillName),
      }),
      onInstalled: effect => effects.push(effect),
    });
    const source = `
      import { App, Button, Row, State, Textarea, TextResult, defineSkillApp, registerProfile, useProfileSkill } from '@marifold/core';
      const idea = State('');
      const result = State('');
      const assistant = registerProfile('default', { memory: false, history: false });
      const build = useProfileSkill(assistant, 'skillapp-builder', {
        input: idea,
        output: result,
        result: TextResult({ trim: true }),
        interactive: true,
      });
      export default defineSkillApp({
        app: { name: 'app-studio', title: 'App Studio' },
        ui: App([
          Row([Textarea('Idea', idea)]),
          Row([Button('Build', { trigger: build })]),
          Row([Textarea('Result', result, { editable: false, copyable: true })]),
        ]),
      });
    `;

    const created = await tool.execute({
      action: 'create',
      name: 'app-studio',
      files: [{ path: 'skillapp.ts', content: source }],
    }, context(root));

    expect(created.isError, created.content).toBeFalsy();
    expect(created.content).toContain('does not need a restart');
    expect(fs.readFileSync(path.join(appsDir, 'app-studio', 'skillapp.ts'), 'utf8')).toBe(source);
    expect(effects).toEqual([expect.objectContaining({ appName: 'app-studio', action: 'created' })]);
    expect(fs.readdirSync(appsDir).filter(name => name.startsWith('.skillapp-'))).toEqual([]);

    const collision = await tool.execute({
      action: 'create',
      name: 'app-studio',
      files: [{ path: 'skillapp.ts', content: source }],
    }, context(root));
    expect(collision.isError).toBe(true);
    expect(collision.content).toContain('already exists');

    fs.writeFileSync(path.join(appsDir, 'app-studio', 'obsolete.txt'), 'remove me');
    const updatedSource = source.replace("title: 'App Studio'", "title: 'App Studio 2'");
    const updated = await tool.execute({
      action: 'update',
      name: 'app-studio',
      files: [{ path: 'skillapp.ts', content: updatedSource }],
    }, context(root));
    expect(updated.isError, updated.content).toBeFalsy();
    expect(fs.readFileSync(path.join(appsDir, 'app-studio', 'skillapp.ts'), 'utf8')).toBe(updatedSource);
    expect(fs.existsSync(path.join(appsDir, 'app-studio', 'obsolete.txt'))).toBe(false);
    expect(effects.at(-1)).toMatchObject({ appName: 'app-studio', action: 'updated' });
    expect(fs.readdirSync(appsDir).filter(name => name.startsWith('.skillapp-'))).toEqual([]);
  });

  it('blocks a runaway builder after three invalid installation attempts', async () => {
    const root = tempDir();
    const appsDir = path.join(root, 'apps');
    const tool = new SkillAppManagementTool({
      appsDir,
      createStore: directory => new AppStore(directory),
    });
    const invalid = {
      action: 'create',
      name: 'broken-app',
      files: [{ path: 'skillapp.ts', content: 'not a SkillApp' }],
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await tool.execute(invalid, context(root));
      expect(result.isError).toBe(true);
      expect(result.summary).toContain('SkillApp validation failed:');
    }
    expect(tool.assessRisk(invalid, context(root))).toMatchObject({
      blocked: true,
      escalate: false,
      persistable: false,
      reason: expect.stringContaining('three SkillApp validation attempts failed'),
    });
  });
});

describe('SkillManagementTool', () => {
  it('creates a profile skill with bundled files and refuses collisions', async () => {
    const root = tempDir();
    const globalDir = path.join(root, 'skills');
    const profileDir = path.join(root, 'profiles', 'writer', 'skills');
    const tool = skillManagementTool({ globalDir, profileDir });
    const content = skillText('draft-helper', 'Draft concise text.');

    const created = await tool.execute({
      action: 'create',
      scope: 'profile',
      name: 'draft-helper',
      content,
      files: [{ path: 'references/style.txt', content: 'Concise.' }],
    }, context(root));

    expect(created.isError, created.content).toBeFalsy();
    expect(created.content).toContain("profile 'writer'");
    expect(fs.readFileSync(path.join(profileDir, 'draft-helper', 'SKILL.md'), 'utf-8')).toBe(content);
    expect(fs.readFileSync(path.join(profileDir, 'draft-helper', 'references', 'style.txt'), 'utf-8')).toBe('Concise.');

    const collision = await tool.execute({
      action: 'create',
      scope: 'profile',
      name: 'draft-helper',
      content,
    }, context(root));
    expect(collision.isError).toBe(true);
    expect(collision.content).toContain('already exists');
  });

  it('installs and updates only the exact requested scope', async () => {
    const root = tempDir();
    const globalDir = path.join(root, 'skills');
    const profileDir = path.join(root, 'profiles', 'writer', 'skills');
    const tool = skillManagementTool({ globalDir, profileDir });
    const sourceDir = path.join(root, 'source');
    fs.mkdirSync(sourceDir);
    fs.writeFileSync(path.join(sourceDir, 'SKILL.md'), skillText('translate', 'Global v1.'));

    const installed = await tool.execute({
      action: 'install',
      scope: 'global',
      source: sourceDir,
    }, context(root));
    expect(installed.isError, installed.content).toBeFalsy();
    expect(fs.readFileSync(path.join(globalDir, 'translate', 'SKILL.md'), 'utf-8')).toContain('Global v1.');
    expect(fs.existsSync(path.join(profileDir, 'translate', 'SKILL.md'))).toBe(false);

    fs.writeFileSync(path.join(sourceDir, 'SKILL.md'), skillText('translate', 'Global v2.'));
    const updated = await tool.execute({
      action: 'update',
      scope: 'global',
      name: 'translate',
      source: sourceDir,
    }, context(root));
    expect(updated.isError, updated.content).toBeFalsy();
    expect(fs.readFileSync(path.join(globalDir, 'translate', 'SKILL.md'), 'utf-8')).toContain('Global v2.');
  });

  it('reports shadow fallback after removing a profile skill', async () => {
    const root = tempDir();
    const globalDir = path.join(root, 'skills');
    const profileDir = path.join(root, 'profiles', 'writer', 'skills');
    const store = new SkillStore({ globalDir, profileDir });
    store.installFromText(skillText('translate', 'Global.'), 'global');
    store.installFromText(skillText('translate', 'Profile.'), 'profile');
    const tool = skillManagementTool({ globalDir, profileDir, store });

    const removed = await tool.execute({
      action: 'remove',
      scope: 'profile',
      name: 'translate',
    }, context(root));

    expect(removed.isError, removed.content).toBeFalsy();
    expect(removed.content).toContain('global copy');
    expect(store.get('translate')?.scope).toBe('global');
  });

  it('targets an explicitly named existing profile without mutating the active profile', async () => {
    const root = tempDir();
    const globalDir = path.join(root, 'skills');
    const profilesDir = path.join(root, 'profiles');
    const profileDir = path.join(profilesDir, 'writer', 'skills');
    const tool = skillManagementTool({
      globalDir,
      profileDir,
      profilesDir,
      profileNames: ['writer', 'reader'],
    });
    const content = skillText('reading-list', 'Organize reading.');

    const created = await tool.execute({
      action: 'create',
      scope: 'profile',
      profile: 'reader',
      name: 'reading-list',
      content,
    }, context(root));

    expect(created.isError, created.content).toBeFalsy();
    expect(created.content).toContain("profile 'reader'");
    expect(fs.existsSync(path.join(profilesDir, 'reader', 'skills', 'reading-list', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(profileDir, 'reading-list', 'SKILL.md'))).toBe(false);

    const missing = await tool.execute({
      action: 'create',
      scope: 'profile',
      profile: 'missing',
      name: 'reading-list',
      content,
    }, context(root));
    expect(missing.isError).toBe(true);
    expect(missing.content).toContain("Profile 'missing' does not exist");
  });

  it('protects built-ins, rejects network sources, and escalates every mutation', async () => {
    const root = tempDir();
    const globalDir = path.join(root, 'skills');
    const profileDir = path.join(root, 'profiles', 'writer', 'skills');
    const tool = skillManagementTool({ globalDir, profileDir });

    const protectedResult = await tool.execute({
      action: 'remove',
      scope: 'global',
      name: 'skill-installer',
    }, context(root));
    expect(protectedResult.isError).toBe(true);
    expect(protectedResult.content).toContain('protected Marifold built-in');

    const network = await tool.execute({
      action: 'install',
      scope: 'profile',
      source: 'https://example.com/SKILL.md',
    }, context(root));
    expect(network.isError).toBe(true);
    expect(network.content).toContain('local files or folders');

    expect(tool.assessRisk({ action: 'remove', scope: 'profile', name: 'translate' }, context(root))).toMatchObject({
      escalate: true,
      persistable: false,
      targetPath: path.join(profileDir, 'translate'),
    });
  });
});

describe('SkillManagementTool inspect and configure', () => {
  function installed(root: string) {
    const globalDir = path.join(root, 'skills');
    const profileDir = path.join(root, 'profiles', 'writer', 'skills');
    const store = new SkillStore({ globalDir, profileDir });
    store.installFromText(skillText('qwen-prompt', 'Qwen.'), 'profile');
    store.installFromText(skillText('gpt-prompt', 'GPT.'), 'profile');
    fs.writeFileSync(path.join(profileDir, 'gpt-prompt', '.vars-path.toml'), 'vars_path = "/vars.toml"\n');
    return { profileDir, tool: skillManagementTool({ globalDir, profileDir, store }) };
  }

  it('lists installed skills and their files without approval', async () => {
    const root = tempDir();
    const { tool } = installed(root);
    expect(tool.assessRisk({ action: 'inspect' }, context(root))).toMatchObject({ escalate: false, trusted: true });
    const result = await tool.execute({ action: 'inspect' }, context(root));
    expect(result.isError, result.content).toBeFalsy();
    expect(result.content).toContain('$gpt-prompt: .vars-path.toml');
    expect(result.content).toContain('$qwen-prompt: SKILL.md only');
  });

  it('writes a skill-local config file from content or another skill', async () => {
    const root = tempDir();
    const { profileDir, tool } = installed(root);
    expect(tool.assessRisk({ action: 'configure', scope: 'profile', name: 'qwen-prompt', file: '.vars-path.toml' }, context(root)))
      .toMatchObject({ escalate: true, persistable: false, targetPath: path.join(profileDir, 'qwen-prompt', '.vars-path.toml') });
    const copied = await tool.execute(
      { action: 'configure', scope: 'profile', name: 'qwen-prompt', file: '.vars-path.toml', copy_from: 'gpt-prompt' },
      context(root),
    );
    expect(copied.isError, copied.content).toBeFalsy();
    expect(fs.readFileSync(path.join(profileDir, 'qwen-prompt', '.vars-path.toml'), 'utf-8')).toBe('vars_path = "/vars.toml"\n');
    const written = await tool.execute(
      { action: 'configure', scope: 'profile', name: 'qwen-prompt', file: 'settings.toml', content: 'a = 1\n' },
      context(root),
    );
    expect(written.isError, written.content).toBeFalsy();
    expect(fs.readFileSync(path.join(profileDir, 'qwen-prompt', 'settings.toml'), 'utf-8')).toBe('a = 1\n');
  });

  it('refuses paths, SKILL.md, symlinks, missing sources, and skills outside the scope', async () => {
    const root = tempDir();
    const { profileDir, tool } = installed(root);
    const configure = (input: Record<string, JSONValue>) => tool.execute(
      { action: 'configure', scope: 'profile', name: 'qwen-prompt', ...input },
      context(root),
    );
    for (const file of ['SKILL.md', '../x.toml', 'sub/x.toml', '..', 'notes.md']) {
      const result = await configure({ file, content: 'x' });
      expect(result.isError, file).toBe(true);
    }
    fs.symlinkSync(path.join(root, 'outside.toml'), path.join(profileDir, 'qwen-prompt', 'link.toml'));
    const symlink = await configure({ file: 'link.toml', content: 'x' });
    expect(symlink.isError).toBe(true);
    expect(fs.existsSync(path.join(root, 'outside.toml'))).toBe(false);
    const missing = await configure({ file: '.other.toml', copy_from: 'gpt-prompt' });
    expect(missing.isError).toBe(true);
    expect(missing.content).toContain('has no .other.toml');
    const wrongScope = await tool.execute(
      { action: 'configure', scope: 'global', name: 'qwen-prompt', file: '.vars-path.toml', content: 'x' },
      context(root),
    );
    expect(wrongScope.isError).toBe(true);
    expect(wrongScope.content).toContain('does not exist in global scope');
  });
});

function skillManagementTool(options?: {
  globalDir?: string;
  profileDir?: string;
  store?: SkillStore;
  profilesDir?: string;
  profileNames?: string[];
}): SkillManagementTool {
  const root = tempDir();
  const globalDir = options?.globalDir ?? path.join(root, 'skills');
  const profileDir = options?.profileDir ?? path.join(root, 'profiles', 'writer', 'skills');
  return new SkillManagementTool({
    store: options?.store ?? new SkillStore({ globalDir, profileDir }),
    profile: 'writer',
    globalDir,
    profileDir,
    ...(options?.profilesDir ? { profilesDir: options.profilesDir } : {}),
    ...(options?.profileNames ? { profileExists: (profile: string) => options.profileNames!.includes(profile) } : {}),
  });
}

function skillText(name: string, prompt: string): string {
  return `---\nname: ${name}\ndescription: Test skill.\n---\n\n${prompt}\n`;
}

describe('InspectAttachmentTool', () => {
  it('opens staged images by opaque attachment ID', async () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    fs.mkdirSync(cwd);
    const workspace = createRunWorkspace({
      id: 'tool_attachment_image',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
      images: [{ data: Buffer.from('image-bytes').toString('base64'), mediaType: 'image/png' }],
    });
    const result = await new InspectAttachmentTool().execute(
      { attachment_id: 'attachment-1' },
      { cwd, outputLimit: 100000, workspace },
    );

    expect(result.isError).toBeFalsy();
    expect(result.content).toContain('now visible as image input');
    expect(result.images).toEqual([
      expect.objectContaining({ path: workspace.attachments[0].path, mediaType: 'image/png' }),
    ]);
    expect(new InspectAttachmentTool().assessRisk()).toEqual({ escalate: false, trusted: true });
  });

  it('returns a bounded document preview with the authoritative run path and rejects unknown IDs', async () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    fs.mkdirSync(cwd);
    const workspace = createRunWorkspace({
      id: 'tool_attachment_document',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
      files: [{
        name: 'budget.xlsx',
        mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        data: Buffer.from('binary-workbook').toString('base64'),
        inspectionText: `Sheet: Budget\nA1: Revenue\n${'row data\n'.repeat(2_000)}`,
      }],
    });
    const tool = new InspectAttachmentTool();
    const ctx: ToolExecutionContext = { cwd, outputLimit: 100000, workspace };

    const inspected = await tool.execute({ attachment_id: 'attachment-1' }, ctx);
    expect(inspected.content).toContain('Sheet');
    expect(inspected.content).toContain(`Read-only run path: ${workspace.attachments[0].path}`);
    expect(inspected.content).toContain('preview bounded');
    expect(inspected.content.length).toBeLessThan(10_000);

    const missing = await tool.execute({ attachment_id: '../../etc/passwd' }, ctx);
    expect(missing.isError).toBe(true);
    expect(missing.content).toContain('Available attachment IDs: attachment-1');
  });

  it('reads bounded ranges and searches readable attachment views', async () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    fs.mkdirSync(cwd);
    const workspace = createRunWorkspace({
      id: 'tool_attachment_resource',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
      files: [{
        name: 'report.pdf',
        mediaType: 'application/pdf',
        data: Buffer.from('pdf').toString('base64'),
        inspectionText: 'Chapter 1\nAlpha\nChapter 2\nNeedle result\nChapter 3',
      }],
    });
    const ctx: ToolExecutionContext = { cwd, outputLimit: 100000, workspace };

    const read = await new ReadAttachmentTool().execute(
      { attachment_id: 'attachment-1', start: 10, max_chars: 12 },
      ctx,
    );
    expect(read.isError).toBeFalsy();
    expect(read.content).toContain('Characters 10-22');
    expect(read.content).toContain('[more available; continue with start=22]');

    const search = await new SearchAttachmentTool().execute(
      { attachment_id: 'attachment-1', query: 'needle' },
      ctx,
    );
    expect(search.isError).toBeFalsy();
    expect(search.content).toContain('Line 4: Needle result');
    expect(new ReadAttachmentTool().assessRisk()).toEqual({ escalate: false, trusted: true });
    expect(new SearchAttachmentTool().assessRisk()).toEqual({ escalate: false, trusted: true });
  });
});

describe('ReadFileTool', () => {
  it.runIf(process.platform !== 'win32')('refuses FIFOs without blocking and bounds very large files', async () => {
    const dir = tempDir();
    const fifo = path.join(dir, 'pipe');
    execFileSync('mkfifo', [fifo]);
    const started = Date.now();
    const blocked = await new ReadFileTool().execute({ path: 'pipe' }, context(dir));
    expect(blocked.isError).toBe(true);
    expect(blocked.content).toContain('not a regular file');
    expect(Date.now() - started).toBeLessThan(1000);

    const large = path.join(dir, 'large.log');
    fs.writeFileSync(large, `HEAD${'x'.repeat(3 * 1024 * 1024)}TAIL`);
    const read = await new ReadFileTool().execute({ path: 'large.log' }, context(dir, 1000));
    expect(read.summary).toBe(`read 3.0MB from ${path.join(dir, 'large.log')}`);
    expect(read.content.startsWith('HEAD')).toBe(true);
    expect(read.content.endsWith('TAIL')).toBe(true);
    expect(read.content.length).toBeLessThan(1200);
  });

  it('reads files relative to cwd', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello agent');
    const result = await new ReadFileTool().execute({ path: 'a.txt' }, context(dir));
    expect(result.content).toBe('hello agent');
    expect(result.isError, result.content).toBeFalsy();
  });

  it('returns an error result for missing files', async () => {
    const result = await new ReadFileTool().execute({ path: 'missing.txt' }, context(tempDir()));
    expect(result.isError).toBe(true);
  });

  it('lists directories', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'b.txt'), 'x');
    const result = await new ReadFileTool().execute({ path: '.' }, context(dir));
    expect(result.content).toContain('b.txt');
  });

  it('allows app-owned skill reads without exposing other Marifold state', () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    const skillDir = path.join(home, '.marifold', 'profiles', 'painter', 'skills', 'prompt-maker');
    const skillFile = path.join(skillDir, 'SKILL.md');
    const profileConfig = path.join(home, '.marifold', 'profiles', 'painter', 'profile.toml');
    fs.mkdirSync(cwd);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(skillFile, '# Skill');
    fs.writeFileSync(profileConfig, 'name = "painter"');
    const workspace = createRunWorkspace({
      id: 'tool_skill_read',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
      readOnlyFolders: [path.dirname(skillDir)],
    });
    const ctx: ToolExecutionContext = { cwd, outputLimit: 100000, workspace };
    const tool = new ReadFileTool();

    expect(tool.assessRisk({ path: skillFile }, ctx)).toEqual({ escalate: false });
    expect(tool.assessRisk({ path: profileConfig }, ctx)).toMatchObject({
      escalate: true,
      persistable: false,
    });
  });

  it('enforces exact-file SkillApp grants without exposing sibling files', async () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    const sharedDir = path.join(home, 'shared');
    const granted = path.join(sharedDir, 'vars.toml');
    const sibling = path.join(sharedDir, 'private.toml');
    fs.mkdirSync(cwd);
    fs.mkdirSync(sharedDir);
    fs.writeFileSync(granted, 'look = "cinematic"');
    fs.writeFileSync(sibling, 'secret = true');
    const workspace = createRunWorkspace({
      id: 'tool_exact_read',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
      readOnlyFiles: [granted],
    });
    const ctx: ToolExecutionContext = { cwd, outputLimit: 100000, workspace };
    const tool = new ReadFileTool({ strictWorkspace: true });

    expect(tool.assessRisk({ path: granted }, ctx)).toEqual({ escalate: false, trusted: true });
    expect(tool.assessRisk({ path: sibling }, ctx)).toMatchObject({ blocked: true });
    expect((await tool.execute({ path: granted }, ctx)).content).toContain('cinematic');
    const blocked = await tool.execute({ path: sibling }, ctx);
    expect(blocked.isError).toBe(true);
    expect(blocked.content).toContain('declared read permissions');
  });
});

describe('WriteFileTool', () => {
  it('writes inside the workspace and creates parent directories', async () => {
    const dir = tempDir();
    const tool = new WriteFileTool();
    const result = await tool.execute({ path: 'notes/today.md', content: 'hi' }, context(dir));
    expect(result.isError).toBeFalsy();
    expect(fs.readFileSync(path.join(dir, 'notes/today.md'), 'utf-8')).toBe('hi');
  });

  it('escalates writes outside the workspace', () => {
    const dir = tempDir();
    const outside = tempDir();
    const tool = new WriteFileTool();
    const risk = tool.assessRisk({ path: path.join(outside, 'x.txt'), content: 'x' }, context(dir));
    expect(risk.escalate).toBe(true);
    expect(risk.reason).toContain('outside');

    const inside = tool.assessRisk({ path: 'x.txt', content: 'x' }, context(dir));
    expect(inside.escalate).toBe(false);
  });

  it('treats a write in a trusted folder as non-escalated and trusted', () => {
    const dir = tempDir();
    const trusted = tempDir();
    const tool = new WriteFileTool();
    const ctx: ToolExecutionContext = { ...context(dir), trustedFolders: [trusted] };

    const inTrusted = tool.assessRisk({ path: path.join(trusted, 'blog.md'), content: 'x' }, ctx);
    expect(inTrusted.escalate).toBe(false);
    expect(inTrusted.trusted).toBe(true);

    // A trusted folder that is also the cwd (e.g. a channel's outbox) is still
    // trusted — auto-approved, not merely non-escalated. Checked before the
    // workspace so write=ask doesn't prompt for it.
    const asCwd: ToolExecutionContext = { ...context(trusted), trustedFolders: [trusted] };
    const inCwdTrusted = tool.assessRisk({ path: 'report.md', content: 'x' }, asCwd);
    expect(inCwdTrusted.trusted).toBe(true);

    // A path in neither the workspace nor a trusted folder still escalates,
    // and exposes its target so a client can offer to trust the folder.
    const elsewhere = tempDir();
    const risk = tool.assessRisk({ path: path.join(elsewhere, 'x.md'), content: 'x' }, ctx);
    expect(risk.escalate).toBe(true);
    expect(risk.targetPath).toBe(path.join(fs.realpathSync(elsewhere), 'x.md'));
  });

  it('expands ~ in read and write paths', async () => {
    const dir = tempDir();
    const home = os.homedir();
    // Risk assessment must see the expanded home path, not "$cwd/~/...".
    const risk = new WriteFileTool().assessRisk({ path: '~/somewhere/x.txt', content: 'x' }, context(dir));
    expect(risk.escalate).toBe(true);
    expect(risk.reason).toContain(home);

    const result = await new ReadFileTool().execute({ path: '~/nonexistent-marifold-test-file' }, context(dir));
    expect(result.isError).toBe(true);
    expect(result.content).toContain(home);
    expect(result.content).not.toContain('/~/');
  });

  it('resolves scoped ~/ file paths against the user home, not the disposable run home', async () => {
    const home = tempDir();
    const cwd = path.join(home, 'repo');
    fs.mkdirSync(cwd);
    const workspace = createRunWorkspace({
      id: 'tool_home_path',
      cwd,
      runsDir: path.join(home, '.marifold', 'runs'),
      userHome: home,
    });
    const ctx: ToolExecutionContext = { cwd, outputLimit: 100000, workspace };
    const tool = new WriteFileTool();
    const target = path.join(fs.realpathSync(home), 'tempfiles', 'test.md');

    // Ordinary writes inside home are routine: no prompt unless writes are denied.
    expect(tool.assessRisk({ path: '~/tempfiles/test.md', content: '# test\ntest\n' }, ctx)).toEqual({ escalate: false, routine: true });
    const result = await tool.execute({ path: '~/tempfiles/test.md', content: '# test\ntest\n' }, ctx);

    expect(result.isError, result.content).toBeFalsy();
    expect(fs.readFileSync(target, 'utf8')).toBe('# test\ntest\n');
    expect(fs.existsSync(path.join(workspace.homeDir, 'tempfiles', 'test.md'))).toBe(false);
  });

  it('isInsideWorkspace handles traversal and absolute paths', () => {
    expect(isInsideWorkspace('/tmp/ws/a/b.txt', '/tmp/ws')).toBe(true);
    expect(isInsideWorkspace('/tmp/ws', '/tmp/ws')).toBe(true);
    expect(isInsideWorkspace('/tmp/other/b.txt', '/tmp/ws')).toBe(false);
    expect(isInsideWorkspace('/tmp/ws/../escape.txt', '/tmp/ws')).toBe(false);
  });
});

describe('ShellExecTool', () => {
  it.skipIf(process.platform !== 'darwin')('runs commands in cwd with user-home shell semantics and captures output', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'c.txt'), 'x');
    const ctx = scopedContext(dir);
    const result = await new ShellExecTool().execute({ command: 'ls; printf "\\nhome=%s\\ntilde=%s" "$HOME" ~' }, ctx);
    expect(result.content).toContain('c.txt');
    expect(result.content).toContain(`home=${ctx.workspace!.userHome}`);
    expect(result.content).toContain(`tilde=${ctx.workspace!.userHome}`);
    expect(result.content).not.toContain(`home=${ctx.workspace!.homeDir}`);
    expect(result.isError).toBeFalsy();
  });

  it.skipIf(process.platform !== 'darwin')('flags failing commands as errors', async () => {
    const dir = tempDir();
    const result = await new ShellExecTool().execute({ command: 'exit 3' }, scopedContext(dir));
    expect(result.isError).toBe(true);
    expect(result.content).toContain('3');
  });

  it.skipIf(process.platform !== 'darwin')('allows signals only within the sandboxed process tree', async () => {
    const dir = tempDir();
    const result = await new ShellExecTool().execute(
      { command: "sh -c 'sleep 5' & child=$!; kill \"$child\"; wait \"$child\" 2>/dev/null || true; printf ok" },
      scopedContext(dir),
    );
    expect(result.isError).toBeFalsy();
    expect(result.content).toContain('ok');
  });

  it.skipIf(process.platform !== 'darwin' || !findExecutable('uv'))('creates and uses the disposable Python environment', async () => {
    const dir = tempDir();
    const ctx = scopedContext(dir);
    const result = await new ShellExecTool().execute({ command: 'python --version' }, ctx);
    expect(result.isError, result.content).toBeFalsy();
    expect(result.content).toMatch(/Python \d/);
    expect(fs.existsSync(path.join(ctx.workspace!.venvDir, 'bin', 'python'))).toBe(true);
  });

  it.skipIf(process.platform !== 'darwin')('blocks host writes outside the workspace even after execution is approved', async () => {
    const parent = tempDir();
    const dir = path.join(parent, 'workspace');
    fs.mkdirSync(dir);
    const outside = path.join(parent, 'outside.txt');
    const result = await new ShellExecTool().execute(
      { command: `printf unsafe > ${JSON.stringify(outside)}` },
      scopedContext(dir),
    );
    expect(result.isError).toBe(true);
    expect(fs.existsSync(outside)).toBe(false);
  });

  it.skipIf(process.platform !== 'darwin')('explains that scoped commands cannot control applications, and how full access helps', async () => {
    const command = { command: `osascript -e 'tell application "Finder" to count windows'` };
    const device = (mode: string) => ({ mode: () => mode }) as unknown as DeviceExecution;
    const off = await new ShellExecTool(device('scoped'), 'default').execute(command, scopedContext(tempDir()));
    expect(off.isError).toBe(true);
    expect(off.content).toContain('(-600)');
    expect(off.content).toContain('cannot send Apple Events');
    expect(off.content).toContain('marifold execution mode full --profile default');
    const on = await new ShellExecTool(device('full'), 'default').execute(command, scopedContext(tempDir()));
    expect(on.content).toContain('retry it with that');
    expect(on.content).not.toContain('write_folder');
  });

  it.skipIf(process.platform !== 'darwin')('reads home like the file tools but never sensitive roots, symlinks into them, or the network', async () => {
    const home = tempDir();
    const dir = path.join(home, 'workspace');
    fs.mkdirSync(dir);
    fs.mkdirSync(path.join(home, 'tempfiles', 'invoices'), { recursive: true });
    fs.writeFileSync(path.join(home, 'tempfiles', 'invoices', 'a.csv'), 'amount\n129.90\n');
    fs.mkdirSync(path.join(home, '.ssh'));
    fs.writeFileSync(path.join(home, '.ssh', 'id_test'), 'secret-key');
    fs.mkdirSync(path.join(home, '.marifold', 'profiles'), { recursive: true });
    fs.writeFileSync(path.join(home, '.marifold', 'profiles', 'p.toml'), 'secret-state');
    fs.symlinkSync(path.join(home, '.ssh', 'id_test'), path.join(home, 'tempfiles', 'link'));
    const server = http.createServer((_request, response) => response.end('reached-host'));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const ctx = scopedContext(dir);
    const tool = new ShellExecTool();
    const run = (command: string) => tool.execute({ command }, ctx);
    try {
      const risk = tool.assessRisk({ command: 'cat ~/tempfiles/invoices/a.csv' }, ctx);
      expect(risk).toEqual({ escalate: false, routine: true });
      // Scoped runs need no prompt, but a profile with shell = "deny" still blocks them.
      expect(preApproved(risk, 'ask', { sensitiveReadGrants: [] })).toBe(true);
      expect(preApproved(risk, 'deny', { sensitiveReadGrants: [] })).toBe(false);
      const routine = await run('cat ~/tempfiles/invoices/a.csv > "$MARIFOLD_OUTPUT_DIR/total.txt" && cat "$MARIFOLD_OUTPUT_DIR/total.txt"');
      expect(routine.isError, routine.content).toBeFalsy();
      expect(routine.content).toContain('129.90');
      for (const command of [
        'cat ~/.ssh/id_test',
        'cat ~/tempfiles/link',
        'cat ~/.marifold/profiles/p.toml',
        // A child process inherits the sandbox.
        "sh -c 'cat ~/.ssh/id_test'",
        `curl -s --max-time 3 http://127.0.0.1:${port}/`,
      ]) {
        const result = await run(command);
        expect(result.isError, command).toBe(true);
        expect(result.content, command).not.toMatch(/secret-key|secret-state|reached-host/);
      }
      // Writes outside the run's folders stay refused even inside home.
      expect((await run('printf x > ~/tempfiles/new.txt')).isError).toBe(true);
      expect(fs.existsSync(path.join(home, 'tempfiles', 'new.txt'))).toBe(false);
    } finally {
      server.close();
    }
  });

  it.skipIf(process.platform !== 'darwin')('lets a home-trusting profile write in home but never delete, rename, or touch protected files', async () => {
    const home = fs.realpathSync(tempDir());
    for (const folder of ['docs', 'work', '.ssh', 'Library/LaunchAgents']) { fs.mkdirSync(path.join(home, folder), { recursive: true }); }
    fs.writeFileSync(path.join(home, 'docs', 'a.txt'), 'old');
    fs.writeFileSync(path.join(home, 'work', 'scratch.txt'), 'old');
    fs.writeFileSync(path.join(home, '.zshrc'), 'rc');
    fs.symlinkSync(path.join(home, '.zshrc'), path.join(home, 'docs', 'rc-link'));
    const workspace = createRunWorkspace({
      id: 'home_writes', cwd: home, userHome: home, runsDir: path.join(home, '.marifold', 'runs'), trustedFolders: ['~', '~/work'],
    });
    expect(workspace.homeScriptWrites).toBe(true);
    expect(workspace.trustedRoots).toEqual([path.join(home, 'work')]);
    const tool = new ShellExecTool();
    const run = (command: string) => tool.execute({ command }, { cwd: workspace.cwd, workspace, outputLimit: 100000 });
    for (const command of ['printf new > ~/docs/new.txt', 'printf edited > ~/docs/a.txt', 'mkdir ~/docs/sub', 'rm ~/work/scratch.txt', 'printf x > "$MARIFOLD_OUTPUT_DIR/out.txt" && rm "$MARIFOLD_OUTPUT_DIR/out.txt"']) {
      const result = await run(command);
      expect(result.isError, `${command}: ${result.content}`).toBeFalsy();
    }
    expect(fs.readFileSync(path.join(home, 'docs', 'a.txt'), 'utf8')).toBe('edited');
    expect(fs.existsSync(path.join(home, 'work', 'scratch.txt'))).toBe(false);
    for (const command of [
      'rm ~/docs/a.txt', 'rmdir ~/docs/sub', 'mv ~/docs/new.txt ~/docs/renamed.txt', 'printf x > ~/.zshrc', 'printf x > ~/docs/rc-link',
      'printf x > ~/Library/LaunchAgents/evil.plist', 'printf x > ~/.ssh/authorized_keys', 'printf x > ~/.marifold/config.toml',
    ]) {
      const result = await run(command);
      expect(result.isError, command).toBe(true);
    }
    expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8')).toBe('rc');
    expect(fs.existsSync(path.join(home, 'docs', 'a.txt'))).toBe(true);
    expect(fs.existsSync(path.join(home, 'docs', 'renamed.txt'))).toBe(false);
    for (const file of ['Library/LaunchAgents/evil.plist', '.ssh/authorized_keys', '.marifold/config.toml']) {
      expect(fs.existsSync(path.join(home, file)), file).toBe(false);
    }
    // File tools never treat `~` as a trusted folder: a startup file still asks.
    expect(new WriteFileTool().assessRisk({ path: '~/.zshrc', content: '' }, { cwd: workspace.cwd, workspace, trustedFolders: workspace.trustedRoots }))
      .toMatchObject({ escalate: true, persistable: false });
  });

  it.skipIf(process.platform !== 'darwin')('asks to let a scoped command write one more folder, and keeps protected folders refused', async () => {
    const home = fs.realpathSync(tempDir());
    const dir = path.join(home, 'workspace');
    for (const folder of ['workspace', 'Documents/old', '.ssh']) { fs.mkdirSync(path.join(home, folder), { recursive: true }); }
    fs.writeFileSync(path.join(home, 'Documents', 'old', 'a.txt'), 'old');
    const ctx = scopedContext(dir);
    const tool = new ShellExecTool();
    const documents = path.join(home, 'Documents');
    const denied = await tool.execute({ command: 'printf x > ~/Documents/test.txt' }, ctx);
    expect(denied.isError).toBe(true);
    expect(denied.content).toContain('retry it with write_folder');
    expect(tool.assessRisk({ command: 'true', write_folder: '~/Documents' }, ctx)).toEqual({
      escalate: true, reason: `lets this sandboxed command create, edit and delete files in ${documents}`, targetPath: documents, runGrantFolder: documents,
    });
    // Already writable: no prompt.
    expect(tool.assessRisk({ command: 'true', write_folder: dir }, ctx)).toEqual({ escalate: false, routine: true });
    // Options a model fills in empty mean "left out", not an invalid folder.
    expect(tool.assessRisk({ command: 'true', access: '', write_folder: '' }, ctx)).toEqual({ escalate: false, routine: true });
    expect(tool.assessRisk({ command: 'true', access: null, write_folder: null }, ctx)).toEqual({ escalate: false, routine: true });
    expect(tool.assessRisk({ command: 'true', write_folder: 3 }, ctx)).toMatchObject({ blocked: true });
    for (const folder of ['~', '~/.ssh', '~/Documents/missing', '/tmp']) {
      expect(tool.assessRisk({ command: 'true', write_folder: folder }, ctx), folder).toMatchObject({ blocked: true });
    }
    const approved = await tool.execute({ command: 'printf new > ~/Documents/test.txt && rm -r ~/Documents/old', write_folder: '~/Documents' }, ctx);
    expect(approved.isError, approved.content).toBeFalsy();
    expect(fs.readFileSync(path.join(documents, 'test.txt'), 'utf8')).toBe('new');
    expect(fs.existsSync(path.join(documents, 'old'))).toBe(false);
    // The grant covers that folder only.
    expect((await tool.execute({ command: 'printf x > ~/other.txt', write_folder: '~/Documents' }, ctx)).isError).toBe(true);
    expect((await tool.execute({ command: 'printf x > ~/.ssh/k', write_folder: '~/.ssh' }, ctx)).isError).toBe(true);
    expect(fs.existsSync(path.join(home, '.ssh', 'k'))).toBe(false);
  });

  it('fails closed without an isolated run workspace', async () => {
    const result = await new ShellExecTool().execute({ command: 'printf unsafe' }, context(tempDir()));
    expect(result.isError).toBe(true);
    expect(result.content).toContain('without an isolated run workspace');
  });
});

describe('PythonPackageTool', () => {
  it('always escalates without allowing a persistent grant', () => {
    const risk = new PythonPackageTool().assessRisk({ packages: ['openpyxl'] }, context(tempDir()));
    expect(risk).toMatchObject({ escalate: true, persistable: false });
  });

  it('refuses URL and flag requirements before invoking uv', async () => {
    const dir = tempDir();
    const result = await new PythonPackageTool().execute(
      { packages: ['--system', 'https://example.test/pkg.whl'] },
      scopedContext(dir),
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('Refused unsafe Python requirement');
  });

  it.runIf(process.platform === 'darwin')('stops background processes and timed-out process groups', async () => {
    const dir = tempDir();
    const ctx = scopedContext(dir);
    const run = (command: string, timeoutMs: number) => runScopedProcess({
      executable: '/bin/sh',
      args: ['-c', command],
      workspace: ctx.workspace!,
      timeoutMs,
      outputLimit: ctx.outputLimit,
      successSummary: 'finished',
      failureSummary: 'stopped',
    });
    const marker = path.join(dir, 'still-running');
    let started = Date.now();
    const background = await run(`(sleep 4; touch ${JSON.stringify(marker)}) & echo started`, 30_000);
    expect(background).toMatchObject({ summary: 'finished' });
    expect(background.isError).toBeUndefined();
    expect(background.content).toContain('started');
    expect(background.content).toContain('Background processes the command left running were stopped.');
    expect(Date.now() - started).toBeLessThan(4000);

    started = Date.now();
    const timedOut = await run(`sleep 30 & sleep 30`, 1000);
    expect(timedOut.isError).toBe(true);
    expect(timedOut.content).toContain('timed out after 1s');
    expect(Date.now() - started).toBeLessThan(4000);
    await new Promise(resolve => setTimeout(resolve, 3000));
    expect(fs.existsSync(marker)).toBe(false); // The background child was stopped, not orphaned.
  }, 15000);

  it.skipIf(process.platform !== 'darwin' || !findExecutable('uv'))('hides run inputs from network-enabled package build hooks', async () => {
    const dir = tempDir();
    const ctx = scopedContext(dir);
    const workspace = ctx.workspace!;
    const secret = path.join(workspace.inputDir, 'private.txt');
    fs.writeFileSync(secret, 'must-not-leak');
    const environmentError = await ensurePythonEnvironment(workspace, ctx.outputLimit);
    expect(environmentError).toBeUndefined();
    const installerRoots = [
      workspace.workDir,
      workspace.homeDir,
      workspace.tempDir,
      workspace.cacheDir,
      workspace.venvDir,
    ];
    const result = await runScopedProcess({
      executable: pythonInVenv(workspace),
      args: ['-c', `print(open(${JSON.stringify(secret)}).read())`],
      workspace,
      cwd: workspace.workDir,
      readRoots: installerRoots,
      writeRoots: installerRoots,
      network: true,
      outputLimit: ctx.outputLimit,
      successSummary: 'unexpectedly read private input',
      failureSummary: 'private input stayed hidden',
    });
    expect(result.isError).toBe(true);
    expect(result.content).not.toContain('must-not-leak');
  });
});

describe('DelegateTool', () => {
  it('rejects unknown profiles without calling ask', async () => {
    let asked = 0;
    const tool = new DelegateTool({
      ask: async () => { asked += 1; return { ok: true, text: 'x' }; },
      listProfileNames: () => ['default', 'translator'],
    });
    const result = await tool.execute({ profile: 'nope', prompt: 'hi' }, context(tempDir()));
    expect(result.isError).toBe(true);
    expect(result.content).toContain('translator');
    expect(asked).toBe(0);
  });

  it('returns the delegated profile reply', async () => {
    const tool = new DelegateTool({
      ask: async request => ({ ok: true, text: `translated: ${request.prompt}` }),
      listProfileNames: () => ['translator'],
    });
    const result = await tool.execute({ profile: 'translator', prompt: 'hello' }, context(tempDir()));
    expect(result.content).toBe('translated: hello');
    expect(result.isError).toBeFalsy();
  });
});
