/**
 * Grammar for the composer's tokens — `$skill` (model-backed, runs
 * through the backend), `/command` (deterministic web action), and `@device`. Mirrors the
 * TUI's `$<name>` / `/<name> [args]`. Names are alphanumeric-led with letters,
 * numbers, underscores, and hyphens.
 */

export type Sigil = '$' | '/' | '@';

/** A leading token: sigil + name at a word boundary (space or end), so a path
 * like `/a/b` is NOT mistaken for a command. */
const LEADING = /^([$/])([a-zA-Z0-9][\w-]*)(?=\s|$)/;
/** A full `/command [args]` line (name is the whole first word). */
const COMMAND_LINE = /^\/([a-zA-Z0-9][\w-]*)(?:\s+([\s\S]*))?$/;

/** The leading `$skill`/`/command` token if the text starts with one. */
export function leadingToken(text: string): { sigil: Sigil; token: string } | undefined {
  if (text.startsWith('@')) {
    const mention = /^@(?:\[[^\]\r\n]+\]|"[^"\r\n]+"|[^\s"[][^\s"]*)(?=\s|$)/.exec(text);
    return mention ? { sigil: '@', token: mention[0] } : undefined;
  }
  const match = LEADING.exec(text);
  return match ? { sigil: match[1] as Sigil, token: match[0] } : undefined;
}

/** Complete only the whitespace-delimited token containing the caret.
 * Keep full replacement bounds so editing a token's middle preserves its args. */
export function menuQuery(
  text: string,
  caret = text.length,
): { sigil: Sigil; query: string; start: number; end: number } | undefined {
  const tokens = /(^|\s)(@(?:"[^"\r\n]*"?|[^\s"]*)|[$/][\w-]*)(?=\s|$)/g;
  for (const match of text.matchAll(tokens)) {
    const start = match.index! + match[1].length;
    const token = match[2];
    const end = start + token.length;
    if (caret <= start || caret > end) { continue; }
    return { sigil: token[0] as Sigil, query: token.slice(1).replace(/^"|"$/g, ''), start, end };
  }
  return undefined;
}

/** The `@[` artifact reference the caret is in: its title text so far, and
 * the bounds a picked artifact's `@[Title]` replaces. */
export function artifactQuery(text: string, caret = text.length): { query: string; start: number; end: number } | undefined {
  for (const match of text.matchAll(/(^|\s)@\[([^\]\r\n]*)\]?/g)) {
    const start = match.index! + match[1].length;
    const end = match.index! + match[0].length;
    if (caret > start + 1 && caret <= end) { return { query: match[2]!, start, end }; }
  }
  return undefined;
}

/** A highlighted name stops before punctuation (`@painter,`, `@小明，`), as
 * routing does: ASCII names end at their last name character. */
const NAME = String.raw`[A-Za-z0-9_](?:[\w.-]*[A-Za-z0-9_-])?|(?:(?![，。；：！？、（）「」《》“”‘’])\P{ASCII})+`;
const INLINE_TOKEN = new RegExp(String.raw`(^|\s)(@(?:\[[^\]\r\n]+\]|"[^"\r\n]+"|${NAME})|[$/][a-zA-Z0-9][\w-]*(?=\s|$))`, 'gu');

export interface TextPart {
  text: string;
  token?: boolean;
}

/** Preserve all characters while highlighting inline composer tokens. */
export function highlightTokens(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const start = match.index! + match[1].length;
    parts.push({ text: text.slice(end, start) }, { text: match[2], token: true });
    end = start + match[2].length;
  }
  parts.push({ text: text.slice(end) });
  return parts;
}

/** A sent message: every `@` mention, and a `$skill`/`/command` only where it
 * starts the message (later ones are ordinary text, such as `and /or`). */
export function highlightMessage(text: string): TextPart[] {
  let offset = 0;
  return highlightTokens(text).map(part => {
    const at = offset;
    offset += part.text.length;
    return part.token && at > 0 && !part.text.startsWith('@') ? { text: part.text } : part;
  });
}

/** Parse a `/command [args]` line. undefined when the text isn't a command
 * (including a path like `/a/b`, where the name isn't a whole first word). */
export function parseCommand(text: string): { name: string; args: string } | undefined {
  const match = COMMAND_LINE.exec(text.trim());
  return match ? { name: match[1], args: (match[2] ?? '').trim() } : undefined;
}

/** One autocomplete/help entry (shared shape for skills and commands). */
export interface Suggestion {
  name: string;
  usage: string;
  description: string;
}

/** The web's `/command` set — useAgentController's send() routes each to
 * runAgentCommand (screens/agent/agentCommands.ts). Keep the two in sync. */
export const WEB_COMMANDS: Suggestion[] = [
  { name: 'help', usage: '/help', description: 'List available commands.' },
  { name: 'status', usage: '/status', description: 'Show profile, model, Deep, and session.' },
  { name: 'copy', usage: '/copy', description: "Copy the last response to the clipboard." },
  { name: 'retry', usage: '/retry', description: 'Re-run your last message.' },
  { name: 'attach-original', usage: '/attach-original <prompt>', description: 'Send this message’s attached images without optimization.' },
  { name: 'new', usage: '/new', description: 'Start a fresh session.' },
  { name: 'deep', usage: '/deep', description: 'Toggle Deep: deeper reasoning for all profiles.' },
  { name: 'model', usage: '/model <id>', description: 'Set the session model, e.g. /model xai/grok-4.5.' },
  { name: 'stop', usage: '/stop', description: 'Cancel the running task.' },
  { name: 'remember', usage: '/remember <text>', description: 'Save a memory for this profile.' },
  { name: 'forget', usage: '/forget <query>', description: 'Forget memories matching a query.' },
  { name: 'context-window', usage: '/context-window', description: 'Show the current context budget.' },
  { name: 'compact', usage: '/compact', description: 'Compact the current session now.' },
];

/** Extra commands in a project session (they change the project's roster). */
export const PROJECT_COMMANDS: Suggestion[] = [
  { name: 'invite', usage: '/invite @profile', description: 'Invite a profile to this project.' },
  { name: 'dismiss', usage: '/dismiss @profile', description: 'Remove a profile from this project; its replies stay.' },
];
