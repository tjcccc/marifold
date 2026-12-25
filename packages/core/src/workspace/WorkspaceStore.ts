import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import Database from 'better-sqlite3';
import {
  bridgeOrigin,
  createIdentity,
  digest,
  identifier,
  INVITATION_TTL_MS,
  issueMembership,
  label,
  publicIdentity,
  randomId,
} from '@marifold/workspace-protocol';
import type {
  Invitation,
  MemberAccess,
  PrivateIdentity,
  PublicIdentity,
  SignedMembership,
  WorkspaceSummary,
} from '@marifold/workspace-protocol';
import { MARIFOLD_VERSION } from './MarifoldVersion';
import { bridgeProxy } from './bridge/BridgeProxy';

const REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface WorkspaceConnection extends Omit<WorkspaceSummary, 'online' | 'proxy'> {
  /** Device-local proxy URL (may hold credentials); never sent to the host or bridge. */
  proxy?: string;
  identity: PrivateIdentity;
  certificate: SignedMembership;
  host: PublicIdentity;
  executor: boolean;
}
export class WorkspaceStore {
  readonly directory: string;
  private readonly db: Database.Database;
  private closed = false;
  private readonly lockPath: string;
  private readonly lockValue = JSON.stringify({ pid: process.pid, instance: randomId() });
  private lastPruned = 0;
  constructor(configPath: string) {
    this.directory = path.join(
      path.dirname(path.resolve(configPath)),
      'workspaces',
      digest(path.basename(configPath)).slice(0, 16),
    );
    const parent = path.dirname(this.directory);
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    if (fs.lstatSync(parent).isSymbolicLink()) { throw new Error('Workspace state parent must not be a symlink.'); }
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    if (fs.lstatSync(this.directory).isSymbolicLink()) {
      throw new Error('Workspace state directory must not be a symlink.');
    }
    fs.chmodSync(this.directory, 0o700);
    this.lockPath = path.join(this.directory, 'service.lock');
    this.acquireLock();
    try {
      const dbPath = path.join(this.directory, 'control.db');
      for (const file of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
        try {
          const stat = fs.lstatSync(file);
          if (!stat.isFile() || stat.isSymbolicLink()) {
            throw new Error('Workspace control files must be regular files.');
          }
          fs.chmodSync(file, 0o600);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
        }
      }
      this.db = new Database(dbPath);
      fs.chmodSync(dbPath, 0o600);
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('busy_timeout = 5000');
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS run_records (id TEXT PRIMARY KEY, record TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS run_artifacts (id TEXT PRIMARY KEY, session TEXT, record TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS run_artifacts_session ON run_artifacts(session);
      CREATE TABLE IF NOT EXISTS run_events (run TEXT NOT NULL, seq INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY(run,seq));
      CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS invitations (workspace TEXT PRIMARY KEY, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS devices (workspace TEXT NOT NULL, id TEXT NOT NULL, certificate TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(workspace,id));
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requests (workspace TEXT NOT NULL, sender TEXT NOT NULL, id TEXT NOT NULL, hash TEXT NOT NULL, state TEXT NOT NULL, result TEXT, created INTEGER NOT NULL, PRIMARY KEY(workspace,sender,id));
      CREATE INDEX IF NOT EXISTS requests_created ON requests(created);
      CREATE INDEX IF NOT EXISTS requests_results ON requests(created) WHERE state IN ('complete','failed');
    `);
      const invitationColumns = this.db.prepare('PRAGMA table_info(invitations)').all() as Array<{ name: string }>;
      if (!invitationColumns.some(column => column.name === 'access')) {
        this.db.exec('ALTER TABLE invitations ADD COLUMN access TEXT');
      }
    } catch (error) {
      this.releaseLock();
      throw error;
    }
  }
  private acquireLock(): void {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.writeFileSync(this.lockPath, this.lockValue, { flag: 'wx', mode: 0o600 });
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
      }
      const fd = fs.openSync(this.lockPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      let pid: unknown;
      try {
        if (fs.fstatSync(fd).size > 1024) { throw new Error('Invalid workspace service lock.'); }
        pid = JSON.parse(fs.readFileSync(fd, 'utf8')).pid;
      } finally {
        fs.closeSync(fd);
      }
      if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) {
        throw new Error('Invalid workspace service lock.');
      }
      try {
        process.kill(pid, 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
          fs.unlinkSync(this.lockPath);
          continue;
        }
        throw error;
      }
      throw new Error('This configuration already has an active workspace service.');
    }
    throw new Error('Could not acquire the workspace service lock.');
  }
  private releaseLock(): void {
    try {
      if (fs.readFileSync(this.lockPath, 'utf8') === this.lockValue) { fs.unlinkSync(this.lockPath); }
    } catch {
      /* Already released. */
    }
  }
  close(): void {
    if (!this.closed) {
      this.closed = true;
      try {
        this.db.close();
      } finally {
        this.releaseLock();
      }
    }
  }
  private prune(): void {
    if (Date.now() - this.lastPruned < 60000) { return; }
    this.lastPruned = Date.now();
    this.db
      .prepare('DELETE FROM run_events WHERE run IN (SELECT id FROM run_records WHERE expires < ?)')
      .run(Date.now());
    this.db.prepare('DELETE FROM run_records WHERE expires < ?').run(Date.now());
    // Keep request tombstones: forgetting an old id would authorize its replay.
    this.db
      .prepare("UPDATE requests SET result=NULL,state='expired' WHERE created <= ? AND state IN ('complete','failed')")
      .run(Date.now() - REQUEST_WINDOW_MS);
  }
  readonly runJournal = {
    load: (): Array<{
      record: import('../runs/RunRegistry').RunRecord;
      events: import('../runs/RunRegistry').SequencedEvent[];
    }> => {
      // Preserve deliverable references from older services before live-run expiry.
      this.db.exec(`INSERT OR IGNORE INTO run_artifacts
        SELECT id, json_extract(record, '$.sessionId'), record FROM run_records
        WHERE json_array_length(record, '$.artifacts') > 0 AND json_extract(record, '$.finishedAt') IS NOT NULL`);
      this.db
        .prepare('DELETE FROM run_events WHERE run IN (SELECT id FROM run_records WHERE expires < ?)')
        .run(Date.now());
      this.db.prepare('DELETE FROM run_records WHERE expires < ?').run(Date.now());
      return (
        this.db.prepare('SELECT id,record FROM run_records ORDER BY expires DESC LIMIT 55').all() as {
          id: string;
          record: string;
        }[]
      ).map((row) => ({
        record: JSON.parse(row.record),
        events: (
          this.db.prepare('SELECT seq,event FROM run_events WHERE run=? ORDER BY seq DESC LIMIT 10000').all(row.id) as {
            seq: number;
            event: string;
          }[]
        )
          .reverse()
          .map((e) => ({ seq: e.seq, event: JSON.parse(e.event) })),
      }));
    },
    save: (
      record: import('../runs/RunRegistry').RunRecord,
      event?: import('../runs/RunRegistry').SequencedEvent,
    ): void => {
      if (this.closed) { return; }
      this.prune();
      this.db.transaction(() => {
        this.db
          .prepare(
            'INSERT INTO run_records VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record,expires=excluded.expires',
          )
          .run(record.id, JSON.stringify(record), Date.now() + 86400000);
        if (record.finishedAt && record.artifacts?.length) {
          this.db.prepare('INSERT INTO run_artifacts VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET session=excluded.session,record=excluded.record')
            .run(record.id, record.sessionId ?? null, JSON.stringify({ ...record, pendingApprovals: [], pendingUserInputs: [] }));
        }
        if (event) {
          this.db
            .prepare('INSERT OR REPLACE INTO run_events VALUES (?,?,?)')
            .run(record.id, event.seq, JSON.stringify(event.event));
        }
        this.db.prepare('DELETE FROM run_events WHERE run=? AND seq<=?').run(record.id, record.eventCount - 10000);
      })();
    },
    artifactRun: (runId: string): import('../runs/RunRegistry').RunRecord | undefined => {
      const row = this.db.prepare('SELECT record FROM run_artifacts WHERE id=?').get(runId) as { record: string } | undefined;
      return row ? JSON.parse(row.record) : undefined;
    },
    sessionArtifactRuns: (sessionId: string): import('../runs/RunRegistry').RunRecord[] => {
      const rows = this.db.prepare('SELECT record FROM run_artifacts WHERE session=?').all(sessionId) as { record: string }[];
      return rows.map(row => JSON.parse(row.record));
    },
  };
  list(): WorkspaceConnection[] {
    const rows = this.db.prepare('SELECT id,metadata FROM connections ORDER BY id').all() as {
      id: string;
      metadata: string;
    }[];
    return rows.map((row) => ({ ...JSON.parse(row.metadata), identity: this.readIdentity(row.id) }));
  }
  get(idOrName: string): WorkspaceConnection {
    const matches = this.list().filter((c) => c.id === idOrName || c.name === idOrName);
    if (matches.length !== 1) {
      throw new Error(matches.length ? 'Workspace name is ambiguous; use its ID.' : 'Workspace not found.');
    }
    return matches[0];
  }
  save(connection: WorkspaceConnection): void {
    identifier(connection.id);
    label(connection.name);
    bridgeOrigin(connection.bridgeUrl);
    if (connection.proxy !== undefined) { bridgeProxy(connection.proxy); }
    this.writeIdentity(connection.id, connection.identity);
    const { identity: _identity, ...metadata } = connection;
    this.db
      .prepare('INSERT INTO connections VALUES (?,?) ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata')
      .run(connection.id, JSON.stringify(metadata));
  }
  async create(name: string, bridgeUrl: string, deviceName: string, proxy?: string): Promise<WorkspaceConnection> {
    if (this.list().some((c) => c.role === 'host')) { throw new Error('This configuration already hosts a workspace.'); }
    const identity = await createIdentity();
    const id = randomId();
    const deviceId = randomId();
    const host = publicIdentity(identity);
    const certificate = issueMembership(identity, {
      version: 1,
      workspaceId: id,
      deviceId,
      name: label(deviceName),
      identity: host,
      host,
      issuedAt: Date.now(),
    });
    const connection: WorkspaceConnection = {
      id,
      name: label(name),
      bridgeUrl: bridgeOrigin(bridgeUrl),
      deviceId,
      hostDeviceId: deviceId,
      role: 'host',
      host,
      identity,
      certificate,
      executor: true,
      ...(proxy ? { proxy: bridgeProxy(proxy) } : {}),
    };
    this.save(connection);
    this.addDevice(certificate);
    return connection;
  }
  invite(id: string, access?: MemberAccess): string {
    const c = this.get(id);
    if (c.role !== 'host') { throw new Error('Invitations must be issued by the host.'); }
    if (access !== undefined && access !== 'executor') { throw new Error('Invalid invitation access.'); }
    const secret = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + INVITATION_TTL_MS;
    this.db
      .prepare(
        'INSERT INTO invitations (workspace,verifier,expires,access) VALUES (?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET verifier=excluded.verifier,expires=excluded.expires,access=excluded.access',
      )
      .run(c.id, digest(secret), expiresAt, access ?? null);
    const invitation: Invitation = {
      version: 1,
      appVersion: MARIFOLD_VERSION,
      workspaceId: c.id,
      bridgeUrl: c.bridgeUrl,
      host: c.host,
      secret,
      expiresAt,
      ...(access ? { access } : {}),
    };
    return Buffer.from(JSON.stringify(invitation)).toString('base64url');
  }
  validateInvitation(workspace: string, secret: unknown): void {
    const invitation = this.db.prepare('SELECT verifier,expires FROM invitations WHERE workspace=?').get(workspace) as
      | { verifier: string; expires: number }
      | undefined;
    if (
      typeof secret !== 'string' ||
      secret.length > 100 ||
      !invitation ||
      invitation.expires < Date.now() ||
      !timingSafeEqual(Buffer.from(invitation.verifier), Buffer.from(digest(secret)))
    ) {
      throw new Error('Invitation is invalid or expired.');
    }
  }
  enroll(id: string, secret: string, deviceId: string, name: string, identity: PublicIdentity): SignedMembership {
    const c = this.get(id);
    if (c.role !== 'host') { throw new Error('Only a host may enroll a device.'); }
    return this.db.transaction(() => {
      const invitation = this.db.prepare('SELECT verifier,expires,access FROM invitations WHERE workspace=?').get(c.id) as
        | { verifier: string; expires: number; access: string | null }
        | undefined;
      if (
        !invitation ||
        invitation.expires < Date.now() ||
        !timingSafeEqual(Buffer.from(invitation.verifier), Buffer.from(digest(secret)))
      ) {
        throw new Error('Invitation is invalid or expired.');
      }
      const certificate = issueMembership(c.identity, {
        version: 1,
        workspaceId: c.id,
        deviceId: identifier(deviceId),
        name: label(name),
        identity,
        host: c.host,
        issuedAt: Date.now(),
        // Access comes only from the host's own invitation record, never the join request.
        ...(invitation.access === 'executor' ? { access: 'executor' as const } : {}),
      });
      this.addDevice(certificate);
      this.db.prepare('DELETE FROM invitations WHERE workspace=?').run(c.id);
      return certificate;
    })();
  }
  addDevice(certificate: SignedMembership): void {
    const m = certificate.membership;
    this.db
      .prepare(
        'INSERT INTO devices VALUES (?,?,?,0) ON CONFLICT(workspace,id) DO UPDATE SET certificate=excluded.certificate,revoked=0',
      )
      .run(m.workspaceId, m.deviceId, JSON.stringify(certificate));
  }
  devices(workspace: string): Array<{ certificate: SignedMembership; revoked: boolean }> {
    return (
      this.db.prepare('SELECT certificate,revoked FROM devices WHERE workspace=?').all(workspace) as {
        certificate: string;
        revoked: number;
      }[]
    ).map((r) => ({ certificate: JSON.parse(r.certificate), revoked: Boolean(r.revoked) }));
  }
  revoke(workspace: string, deviceId: string): void {
    if (this.get(workspace).hostDeviceId === deviceId) { throw new Error('Remove the hosted workspace to stop sharing.'); }
    this.db.prepare('UPDATE devices SET revoked=1 WHERE workspace=? AND id=?').run(workspace, deviceId);
  }
  rename(id: string, name: string): void {
    const c = this.get(id);
    this.save({ ...c, name: label(name) });
  }
  remove(id: string): void {
    const c = this.get(id);
    this.db.transaction(() => {
      for (const table of ['devices', 'invitations', 'requests']) {
        this.db.prepare(`DELETE FROM ${table} WHERE workspace=?`).run(c.id);
      }
      this.db.prepare('DELETE FROM connections WHERE id=?').run(c.id);
      if (this.defaultId() === c.id) { this.setDefault('local'); }
    })();
    fs.rmSync(path.join(this.directory, `${c.id}.credentials.json`), { force: true });
  }
  defaultId(): string {
    return (
      (this.db.prepare("SELECT value FROM settings WHERE key='default'").get() as { value: string } | undefined)
        ?.value ?? 'local'
    );
  }
  setDefault(id: string): void {
    const value = id === 'local' ? id : this.get(id).id;
    this.db
      .prepare("INSERT INTO settings VALUES ('default',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(value);
  }
  interruptRequests(): void {
    this.db.prepare("UPDATE requests SET state='interrupted' WHERE state='running'").run();
  }
  async once<T>(
    workspace: string,
    sender: string,
    id: string,
    input: unknown,
    operation: () => Promise<T>,
    validate?: () => void,
  ): Promise<T> {
    identifier(id);
    const hash = digest(JSON.stringify(input));
    const row = this.db
      .prepare('SELECT hash,state,result FROM requests WHERE workspace=? AND sender=? AND id=?')
      .get(workspace, sender, id) as { hash: string; state: string; result: string | null } | undefined;
    if (row) {
      if (row.hash !== hash) { throw new Error('Request ID was reused with different input.'); }
      if (row.state === 'complete') { return JSON.parse(row.result!); }
      if (row.state === 'failed') { throw new Error(JSON.parse(row.result!)); }
      if (row.state === 'expired') {
        throw new Error('The previous request result has expired. The operation will not be repeated.');
      }
      throw new Error(
        row.state === 'running'
          ? 'Request is still running; query its status.'
          : 'Request was interrupted; its outcome is unknown. It will not be repeated.',
      );
    }
    validate?.();
    this.prune();
    // Bound new admissions without counting or discarding historical replay protection.
    const now = Date.now();
    const recent = this.db.prepare('SELECT COUNT(*) AS count FROM requests WHERE created > ?')
      .get(now - REQUEST_WINDOW_MS) as { count: number };
    if (recent.count >= 100_000) {
      throw new Error('Workspace operation limit reached for the last 24 hours. Try again later.');
    }
    this.db
      .prepare('INSERT INTO requests VALUES (?,?,?,?,?,NULL,?)')
      .run(workspace, sender, id, hash, 'running', now);
    try {
      const result = await operation();
      if (!this.closed) {
        const saved = JSON.stringify(result ?? null);
        const retain = Buffer.byteLength(saved) <= 8 * 1024 * 1024;
        this.db
          .prepare('UPDATE requests SET state=?,result=? WHERE workspace=? AND sender=? AND id=?')
          .run(retain ? 'complete' : 'expired', retain ? saved : null, workspace, sender, id);
      }
      return result;
    } catch (error) {
      if (!this.closed) {
        this.db
          .prepare("UPDATE requests SET state='failed',result=? WHERE workspace=? AND sender=? AND id=?")
          .run(JSON.stringify(error instanceof Error ? error.message : 'Operation failed.'), workspace, sender, id);
      }
      throw error;
    }
  }
  private readIdentity(id: string): PrivateIdentity {
    const file = path.join(this.directory, `${identifier(id)}.credentials.json`);
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > 16_384 || (stat.mode & 0o077) !== 0) {
        throw new Error('Workspace credentials must be an owner-only regular file.');
      }
      return JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally {
      fs.closeSync(fd);
    }
  }
  private writeIdentity(id: string, identity: PrivateIdentity): void {
    const target = path.join(this.directory, `${identifier(id)}.credentials.json`);
    const temp = `${target}.${randomId()}.tmp`;
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(identity));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(temp, target);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
}
