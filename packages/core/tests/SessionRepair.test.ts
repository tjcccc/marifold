import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { hasLiveSessionClaims, prepareSessionRepair } from '../src/sessions/SessionRepair';
import { SessionLeases } from '../src/sessions/SessionLeases';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) { fs.rmSync(dir, { recursive: true, force: true }); } });

function database(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-repair-'));
  dirs.push(dir);
  const file = path.join(dir, 'sessions.db');
  const db = new Database(file);
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY);
    CREATE TABLE turns (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, content TEXT);
    CREATE INDEX turns_session ON turns (session_id);`);
  db.prepare('INSERT INTO sessions VALUES (?)').run('s1');
  const insert = db.prepare('INSERT INTO turns (session_id, content) VALUES (?, ?)');
  for (let i = 0; i < 2000; i += 1) { insert.run('s1', `turn ${i} ${'x'.repeat(200)}`); }
  db.close();
  return file;
}

/** Overwrite pages in the middle of the file. */
function damage(file: string): Buffer {
  const bytes = fs.readFileSync(file);
  bytes.fill(0xab, 4096 * 40, 4096 * 44);
  fs.writeFileSync(file, bytes);
  return bytes;
}

const backups = (file: string): string[] => fs.readdirSync(path.dirname(file)).filter(name => name.startsWith('sessions-backup-'));

function turnCount(file: string): number {
  const db = new Database(file);
  try {
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    return (db.prepare('SELECT count(*) AS c FROM turns').get() as { c: number }).c;
  } finally { db.close(); }
}

describe('session repair', () => {
  it('leaves a healthy or absent database alone', () => {
    const file = database();
    const before = fs.readFileSync(file);
    expect(prepareSessionRepair(file).status).toBe('healthy');
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    expect(backups(file)).toEqual([]);
    expect(prepareSessionRepair(`${file}.none`).status).toBe('missing');
  });

  for (const [name, sqlite3, method] of [['sqlite3', undefined, 'sqlite3'], ['in-process salvage', '/nonexistent/sqlite3', 'salvage']] as const) {
    it(`rebuilds a damaged database with ${name}, swapping only on apply`, () => {
      const file = database();
      const damaged = damage(file);
      const repair = prepareSessionRepair(file, { sqlite3 });
      expect(repair).toMatchObject({ status: 'rebuilt', method, sessions: 1 });
      expect(repair.turns).toBeGreaterThan(1500);
      expect(fs.readFileSync(file).equals(damaged)).toBe(true);
      repair.apply();
      expect(turnCount(file)).toBe(repair.turns);
      expect(fs.readFileSync(path.join(repair.backupDir!, 'sessions.db')).equals(damaged)).toBe(true);
    });
  }

  it('refuses to swap when nothing can be recovered, and resets only when asked', () => {
    const file = database();
    fs.writeFileSync(file, Buffer.alloc(8192, 0xcd));
    const failed = prepareSessionRepair(file);
    expect(failed.status).toBe('failed');
    expect(() => failed.apply()).toThrow();
    expect(fs.readFileSync(file)[0]).toBe(0xcd);

    const reset = prepareSessionRepair(file, { reset: true, now: () => new Date(0) });
    expect(fs.existsSync(file)).toBe(true);
    reset.apply();
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.statSync(path.join(reset.backupDir!, 'sessions.db')).size).toBe(8192);
  });

  it('refuses to apply over a database that changed meanwhile', () => {
    const file = database();
    damage(file);
    const repair = prepareSessionRepair(file);
    fs.appendFileSync(file, 'more');
    expect(() => repair.apply()).toThrow(/changed/);
  });

  it('sees an open session as a live claim until it is released', () => {
    const file = database();
    expect(hasLiveSessionClaims(file)).toBe(false);
    const leases = new SessionLeases(`${file}.leases`);
    leases.acquire('s1', 'terminal');
    expect(hasLiveSessionClaims(file)).toBe(true);
    leases.release('s1', 'terminal');
    expect(hasLiveSessionClaims(file)).toBe(false);
  });
});
