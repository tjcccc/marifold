import type { Command } from 'commander';
import { hasLiveSessionClaims, MarifoldError, prepareSessionRepair } from '@marifold/core';
import { InteractivePrompt } from '../input/InteractivePrompt';
import { PromptAbortError, isPromptAbortError } from '../input/PromptAbort';
import type { ConsolePrinter } from '../output/ConsolePrinter';
import { getActiveServiceProcess } from '../service/ServiceProcess';
import { createRuntime, loadConfig } from './RuntimeFactory';

interface SessionListOptions {
  limit?: string;
  profile?: string;
}

interface SessionClearOptions {
  profile?: string;
  before?: string;
  keepLast?: string;
  yes?: boolean;
}

interface SessionRepairCliOptions {
  reset?: boolean;
  yes?: boolean;
}

export function registerSessionCommand(program: Command, printer: ConsolePrinter): void {
  const session = program
    .command('session')
    .description('Inspect Marifold sessions.');

  session
    .command('repair')
    .description('Back up a damaged session database and rebuild it.')
    .option('--reset', 'Start with an empty database instead of recovering sessions.')
    .option('--yes', 'Apply without interactive confirmation.')
    .action((options: SessionRepairCliOptions) => repairSessions(program, printer, options));

  session
    .command('list')
    .description('List recent sessions.')
    .option('--limit <number>', 'Maximum number of sessions to print.', '50')
    .option('--profile <name>', 'Only list sessions for this profile.')
    .action((options: SessionListOptions) => {
      const runtime = createRuntime(program);
      try {
        const limit = Number.parseInt(options.limit ?? '50', 10);
        printer.printSessions(runtime.listSessions(Number.isFinite(limit) ? limit : 50, options.profile));
      } catch (error) {
        printer.printError(error);
        process.exitCode = 1;
      } finally {
        runtime.close();
      }
    });

  session
    .command('show')
    .description('Show one session and its turns.')
    .argument('<id>', 'Session id.')
    .action((id: string) => {
      const runtime = createRuntime(program);
      try {
        const detail = runtime.getSession(id);
        if (!detail) {
          process.stderr.write(`Session not found: ${id}\n`);
          process.exitCode = 1;
          return;
        }

        process.stdout.write(`Session: ${detail.id}\n`);
        process.stdout.write(`Profile: ${detail.profileName}\n`);
        process.stdout.write(`Created: ${detail.createdAt}\n`);
        process.stdout.write(`Updated: ${detail.updatedAt}\n`);
        process.stdout.write(`Turns:   ${detail.turnCount}\n\n`);
        for (const turn of detail.turns) {
          process.stdout.write(`${turn.role} · ${turn.timestamp}\n`);
          process.stdout.write(`${turn.content}\n\n`);
        }
      } catch (error) {
        printer.printError(error);
        process.exitCode = 1;
      } finally {
        runtime.close();
      }
    });

  session
    .command('delete')
    .description('Delete a session and all of its turns.')
    .argument('<id>', 'Session id.')
    .action((id: string) => {
      const runtime = createRuntime(program);
      try {
        if (!runtime.deleteSession(id)) {
          process.stderr.write(`Session not found: ${id}\n`);
          process.exitCode = 1;
          return;
        }
        process.stdout.write(`Deleted session ${id}\n`);
      } catch (error) {
        printer.printError(error);
        process.exitCode = 1;
      } finally {
        runtime.close();
      }
    });

  session
    .command('clear')
    .description('Clear sessions with optional filters.')
    .option('--profile <name>', 'Only clear sessions for this profile.')
    .option('--before <date>', 'Only clear sessions updated before this date or ISO timestamp.')
    .option('--keep-last <number>', 'Keep this many newest matching sessions.', '0')
    .option('--yes', 'Clear without interactive confirmation.')
    .action(async (options: SessionClearOptions) => {
      const runtime = createRuntime(program);
      const prompt = new InteractivePrompt();
      try {
        const keepLast = parseKeepLast(options.keepLast);
        const before = options.before ? parseBefore(options.before) : undefined;
        if (!options.yes) {
          const summary = [
            options.profile ? `profile '${options.profile}'` : 'all profiles',
            before ? `updated before ${before}` : undefined,
            keepLast > 0 ? `keeping ${keepLast} newest matching session(s)` : undefined,
          ].filter(Boolean).join(', ');
          const answer = await prompt.readUserMessage(`Clear sessions for ${summary}? Type CLEAR to confirm: `);
          if (answer === undefined) { throw new PromptAbortError(); }
          if (answer.trim() !== 'CLEAR') {
            process.stdout.write('Aborted.\n');
            process.exitCode = 1;
            return;
          }
        }

        const result = runtime.clearSessions({
          profileName: options.profile,
          before,
          keepLast,
        });
        process.stdout.write(`Cleared ${result.count} session(s).\n`);
      } catch (error) {
        if (isPromptAbortError(error)) {
          process.stderr.write('Aborted.\n');
          process.exitCode = 130;
          return;
        }
        printer.printError(error);
        process.exitCode = 1;
      } finally {
        prompt.close();
        runtime.close();
      }
    });

  session
    .command('rename')
    .description('Rename a session id.')
    .argument('<from>', 'Current session id.')
    .argument('<to>', 'New session id.')
    .action((from: string, to: string) => {
      const runtime = createRuntime(program);
      try {
        if (!runtime.renameSession(from, to)) {
          process.stderr.write(`Session not found: ${from}\n`);
          process.exitCode = 1;
          return;
        }
        process.stdout.write(`Renamed session ${from} to ${to}\n`);
      } catch (error) {
        printer.printError(error);
        process.exitCode = 1;
      } finally {
        runtime.close();
      }
    });
}

/** Never opens a runtime: the database must stay closed until it is backed up. */
async function repairSessions(program: Command, printer: ConsolePrinter, options: SessionRepairCliOptions): Promise<void> {
  const prompt = new InteractivePrompt();
  try {
    const sessionsDb = loadConfig(program).config.paths.sessionsDb;
    const assertIdle = (): void => {
      const service = getActiveServiceProcess();
      if (service) {
        throw new MarifoldError('SESSION_BUSY', `The marifold service is running (PID ${service.pid}). Stop it with \`marifold service stop\`, then repair.`);
      }
      if (hasLiveSessionClaims(sessionsDb)) {
        throw new MarifoldError('SESSION_BUSY', 'A session is open in a terminal, page or app. Close it, wait a minute, then repair.');
      }
    };
    assertIdle();

    const out = process.stdout;
    out.write(`Session database: ${sessionsDb}\n`);
    const repair = prepareSessionRepair(sessionsDb, { reset: options.reset });
    if (repair.status === 'missing') { out.write('There is no session database yet. Nothing to repair.\n'); return; }
    if (repair.status === 'healthy') { out.write('The integrity check passes. Nothing to repair.\n'); return; }
    out.write(`Backup: ${repair.backupDir}\n`);
    if (repair.status === 'failed') {
      out.write(`Could not rebuild the database: ${repair.error}\n`);
      out.write('The database was left as it is. `marifold session repair --reset` starts an empty one.\n');
      process.exitCode = 1;
      return;
    }
    if (repair.status === 'rebuilt') {
      out.write(`Recovered ${repair.sessions} session(s) and ${repair.turns} turn(s).\n`);
      if (repair.method === 'salvage') { out.write('sqlite3 could not be used, so rows were copied one by one; some may be missing.\n'); }
      if (repair.orphans) { out.write(`${repair.orphans} row(s) could not be placed and are kept in the lost_and_found table.\n`); }
    } else {
      out.write('Reset removes every saved session. The backup keeps the old database.\n');
    }

    if (!options.yes) {
      const word = repair.status === 'reset' ? 'RESET' : 'REPAIR';
      const answer = await prompt.readUserMessage(`Replace the session database? Type ${word} to confirm: `);
      if (answer === undefined) { throw new PromptAbortError(); }
      if (answer.trim() !== word) {
        out.write('Aborted. The database was not changed.\n');
        process.exitCode = 1;
        return;
      }
    }
    assertIdle();
    repair.apply();
    out.write(repair.status === 'reset' ? 'Session database reset.\n' : 'Session database repaired.\n');
  } catch (error) {
    if (isPromptAbortError(error)) {
      process.stderr.write('Aborted. The database was not changed.\n');
      process.exitCode = 130;
      return;
    }
    printer.printError(error);
    process.exitCode = 1;
  } finally {
    prompt.close();
  }
}

function parseKeepLast(value?: string): number {
  const parsed = Number.parseInt(value ?? '0', 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw MarifoldError.configInvalid('--keep-last must be a non-negative integer.');
  }
  return parsed;
}

function parseBefore(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw MarifoldError.configInvalid('--before must be a valid date or ISO timestamp.');
  }
  return date.toISOString();
}
