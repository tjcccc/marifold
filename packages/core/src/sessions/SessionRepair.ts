import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { MarifoldError } from '../errors/MarifoldError';

/** The database and the files SQLite keeps beside it. */
const SUFFIXES = ['', '-wal', '-shm', '-journal'];

export interface SessionRepairOptions {
  /** Start empty instead of recovering rows. */
  reset?: boolean;
  /** The `sqlite3` program; without a working one, rows are copied in-process. */
  sqlite3?: string;
  now?: () => Date;
}

export interface SessionRepair {
  /** `healthy` and `missing` leave nothing to apply; `failed` must not be applied. */
  status: 'healthy' | 'missing' | 'rebuilt' | 'reset' | 'failed';
  /** Untouched copy of the database as it was found. */
  backupDir?: string;
  method?: 'sqlite3' | 'salvage';
  sessions?: number;
  turns?: number;
  /** Rows sqlite3 found but could not put back in their table. */
  orphans?: number;
  error?: string;
  /** Put the result in place. Refuses if the database changed meanwhile. */
  apply(): void;
}

/** True while a terminal, page or run holds a session. */
export function hasLiveSessionClaims(sessionsDb: string, now = Date.now()): boolean {
  const file = `${sessionsDb}.leases`;
  if (!fs.existsSync(file)) { return false; }
  const db = new Database(file, { fileMustExist: true, timeout: 5000 });
  try {
    return ['leases', 'runs'].some(table => {
      const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
      return Boolean(exists && db.prepare(`SELECT 1 FROM ${table} WHERE expires_at > ?`).get(now));
    });
  } finally { db.close(); }
}

/**
 * Back up the session database, then build its replacement beside the backup.
 * The original is never opened: opening a damaged database can change it.
 * Nothing replaces it until `apply()`.
 */
export function prepareSessionRepair(sessionsDb: string, options: SessionRepairOptions = {}): SessionRepair {
  const nothing = (): void => {};
  if (!fs.existsSync(sessionsDb)) { return { status: 'missing', apply: nothing }; }
  const file = fs.realpathSync(sessionsDb);
  const found = fingerprint(file);
  const stamp = (options.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.dirname(file), `sessions-backup-${stamp}`);
  fs.mkdirSync(backupDir, { mode: 0o700 });
  copyDatabase(file, path.join(backupDir, 'sessions.db'));

  const swap = (replacement?: string): void => {
    if (fingerprint(file) !== found) {
      throw new MarifoldError('SESSION_BUSY', 'The session database changed during the repair. Close everything using marifold and run it again.');
    }
    // The old journal files belong to the old database and would damage the new one.
    for (const suffix of SUFFIXES.slice(1)) { fs.rmSync(`${file}${suffix}`, { force: true }); }
    if (replacement) {
      fs.chmodSync(replacement, fs.statSync(file).mode);
      fs.renameSync(replacement, file);
    } else {
      fs.rmSync(file);
    }
  };

  if (options.reset) { return { status: 'reset', backupDir, apply: () => swap() }; }

  const work = path.join(backupDir, 'work');
  fs.mkdirSync(work);
  const source = path.join(work, 'sessions.db');
  copyDatabase(file, source);
  if (inspect(source).ok) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    return { status: 'healthy', apply: nothing };
  }

  const rebuilt = path.join(backupDir, 'rebuilt.db');
  const failures: string[] = [];
  const methods = [
    ['sqlite3', () => recoverWithCli(options.sqlite3 ?? 'sqlite3', source, rebuilt, work)],
    ['salvage', () => salvage(source, rebuilt)],
  ] as const;
  for (const [method, build] of methods) {
    for (const suffix of SUFFIXES) { fs.rmSync(`${rebuilt}${suffix}`, { force: true }); }
    try {
      build();
      const result = inspect(rebuilt);
      if (result.ok) {
        fs.rmSync(work, { recursive: true, force: true });
        const { ok: _, ...counts } = result;
        return { status: 'rebuilt', backupDir, method, ...counts, apply: () => swap(rebuilt) };
      }
      failures.push(`${method}: ${result.error}`);
    } catch (error) {
      failures.push(`${method}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const suffix of SUFFIXES) { fs.rmSync(`${rebuilt}${suffix}`, { force: true }); }
  fs.rmSync(work, { recursive: true, force: true });
  return {
    status: 'failed',
    backupDir,
    error: failures.join('; '),
    apply: () => { throw new MarifoldError('CONFIG_INVALID', 'There is no repaired database to apply.'); },
  };
}

function copyDatabase(from: string, to: string): void {
  for (const suffix of SUFFIXES) {
    if (fs.existsSync(`${from}${suffix}`)) { fs.copyFileSync(`${from}${suffix}`, `${to}${suffix}`); }
  }
}

function fingerprint(file: string): string {
  return ['', '-wal'].map(suffix => {
    const stat = fs.statSync(`${file}${suffix}`, { throwIfNoEntry: false });
    return stat ? `${stat.size}:${stat.mtimeMs}` : '';
  }).join('|');
}

/** Healthy means SQLite's own check passes and both session tables are there. */
function inspect(file: string): { ok: boolean; error?: string; sessions?: number; turns?: number; orphans?: number } {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { fileMustExist: true });
    const rows = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (rows.length !== 1 || rows[0]?.integrity_check !== 'ok') {
      return { ok: false, error: rows.slice(0, 3).map(row => row.integrity_check).join('; ') };
    }
    const count = (table: string): number => (db!.prepare(`SELECT count(*) AS c FROM "${table}"`).get() as { c: number }).c;
    const lost = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'lost_and_found'").get();
    return { ok: true, sessions: count('sessions'), turns: count('turns'), ...(lost ? { orphans: count('lost_and_found') } : {}) };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    db?.close();
  }
}

/** `sqlite3 .recover` reads damaged pages the library cannot; both steps go through a file. */
function recoverWithCli(program: string, source: string, target: string, work: string): void {
  const script = path.join(work, 'recovered.sql');
  const run = (args: string[], stdin: number | 'ignore', stdout: number | 'ignore'): void => {
    const result = spawnSync(program, args, { stdio: [stdin, stdout, 'pipe'] });
    if (result.error) { throw result.error; }
    if (result.status !== 0) { throw new Error(String(result.stderr).trim().slice(0, 300) || `exit ${result.status}`); }
  };
  const out = fs.openSync(script, 'w', 0o600);
  try { run([source, '.recover'], 'ignore', out); }
  finally { fs.closeSync(out); }
  const input = fs.openSync(script, 'r');
  try { run(['-bail', target], input, 'ignore'); }
  finally { fs.closeSync(input); }
}

/** Copy every readable row. Each table is read from both ends, to get past a bad page in the middle. */
function salvage(source: string, target: string): void {
  const from = new Database(source, { fileMustExist: true });
  let to: Database.Database | undefined;
  try {
    const schema = from.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ type: string; name: string; sql: string }>;
    to = new Database(target);
    to.pragma('foreign_keys = OFF');
    for (const table of schema.filter(entry => entry.type === 'table')) {
      to.exec(table.sql);
      const name = `"${table.name.replaceAll('"', '""')}"`;
      const orders = /WITHOUT\s+ROWID/i.test(table.sql) ? [''] : [' ORDER BY rowid ASC', ' ORDER BY rowid DESC'];
      for (const order of orders) {
        try {
          let insert: Database.Statement | undefined;
          for (const row of from.prepare(`SELECT * FROM ${name}${order}`).raw().iterate() as IterableIterator<unknown[]>) {
            insert ??= to.prepare(`INSERT OR IGNORE INTO ${name} VALUES (${row.map(() => '?').join(', ')})`);
            insert.run(...row);
          }
        } catch { /* Keep what was read before the damaged page. */ }
      }
    }
    for (const entry of schema.filter(item => item.type !== 'table')) { to.exec(entry.sql); }
  } finally {
    to?.close();
    from.close();
  }
}
