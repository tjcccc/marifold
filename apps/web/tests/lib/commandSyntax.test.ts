import { describe, expect, it } from 'vitest';
import { leadingToken, menuQuery, parseCommand, highlightMessage, WEB_COMMANDS } from '../../src/lib/commandSyntax';

describe('commandSyntax', () => {
  it('detects leading $skill and /command tokens at a word boundary', () => {
    expect(leadingToken('$make-midjourney-prompt #x')).toEqual({ sigil: '$', token: '$make-midjourney-prompt' });
    expect(leadingToken('/model xai/grok-4.5')).toEqual({ sigil: '/', token: '/model' });
    expect(leadingToken('/help')).toEqual({ sigil: '/', token: '/help' });
  });

  it('does not treat a path, mid-text sigil, or bare sigil as a token', () => {
    expect(leadingToken('/path/to/file')).toBeUndefined(); // no boundary after "path"
    expect(leadingToken('say $hi')).toBeUndefined();
    expect(leadingToken('$')).toBeUndefined();
  });

  it('menuQuery follows the leading token while its caret is being edited', () => {
    expect(menuQuery('$mak')).toEqual({ sigil: '$', query: 'mak', start: 0, end: 4 });
    expect(menuQuery('/mo')).toEqual({ sigil: '/', query: 'mo', start: 0, end: 3 });
    expect(menuQuery('/')).toEqual({ sigil: '/', query: '', start: 0, end: 1 });
    expect(menuQuery('/mod existing args', 4)).toEqual({ sigil: '/', query: 'mod', start: 0, end: 4 });
    expect(menuQuery('/mod existing args')).toBeUndefined(); // caret is in the args
    expect(menuQuery('/model ')).toBeUndefined();
    expect(menuQuery('hello')).toBeUndefined();
  });

  it('highlights every mention in a message, without its punctuation', () => {
    const tokens = (text: string) => highlightMessage(text).filter(part => part.token).map(part => part.text);
    expect(tokens('@painter, ask @dev_test\'s bot and @小明，then @[My Report]. Mail a@b.com.')).toEqual(['@painter', '@dev_test', '@小明', '@[My Report]']);
    expect(tokens('$translate @"Home Mac" hola')).toEqual(['$translate', '@"Home Mac"']);
    // Only a leading skill or command is one.
    expect(tokens('use this and /or $that')).toEqual([]);
    expect(highlightMessage('hi @a.b.').map(part => part.text).join('')).toBe('hi @a.b.');
  });

  it('parseCommand parses /name and args, ignoring paths and plain text', () => {
    expect(parseCommand('/help')).toEqual({ name: 'help', args: '' });
    expect(parseCommand('/model xai/grok-4.5')).toEqual({ name: 'model', args: 'xai/grok-4.5' });
    expect(parseCommand('/path/to/file')).toBeUndefined();
    expect(parseCommand('hello')).toBeUndefined();
  });

  it('exposes the wired web command set', () => {
    expect(WEB_COMMANDS.map(command => command.name)).toEqual([
      'help', 'status', 'copy', 'retry', 'attach-original', 'new', 'deep',
      'model', 'stop', 'remember', 'forget', 'context-window', 'compact',
    ]);
  });
});

it('finds inline tokens at the caret without matching emails or paths', () => {
  expect(menuQuery('Please use $mak')).toEqual({ sigil: '$', query: 'mak', start: 11, end: 15 });
  expect(menuQuery('Is there a command /')).toEqual({ sigil: '/', query: '', start: 19, end: 20 });
  expect(menuQuery('Close the @ wechat', 11)).toEqual({ sigil: '@', query: '', start: 10, end: 11 });
  expect(menuQuery('email me@example.com')).toBeUndefined();
  expect(menuQuery('open /tmp/file')).toBeUndefined();
  expect(menuQuery('https://example.com')).toBeUndefined();
});
