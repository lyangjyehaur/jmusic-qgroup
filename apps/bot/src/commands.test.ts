import { describe, expect, it } from 'vitest';
import { BOT_SCRIPT_COMMAND_CASES, BOT_CONTINUATION_CASES } from '../testsupport/command-cases';
import { BOT_ALIASES, parseBotCommand } from './commands';
import { groupBotCommand } from './abbreviation-input';

describe('simplified and traditional bot commands', () => {
  it('covers every command with explicit expected spellings and preserves selection arguments', () => {
    expect([...new Set(BOT_SCRIPT_COMMAND_CASES.map(([command]) => command))].sort())
      .toEqual([...new Set(Object.values(BOT_ALIASES))].sort());
    const argument = 'opaque_領域-A1';
    for (const [command, simplified, traditional] of BOT_SCRIPT_COMMAND_CASES) {
      for (const spelling of new Set([simplified, traditional])) {
        for (const prefix of ['', '/', '／']) {
          expect(parseBotCommand('<@!BOT_12> ' + prefix + spelling + '  ' + argument), spelling)
            .toEqual([command, argument]);
        }
        const query = command === '缩写' ? 'yyds' : argument;
        expect(groupBotCommand({ content: '<@BOT_12> ／' + spelling + ' ' + query }), spelling)
          .toEqual([command, query]);
      }
    }
  });

  it('keeps continuation tokens in both scripts even when replying to a quote', () => {
    const token = 'abcdef0123456789abcdef01';
    for (const command of ['缩写', '縮寫']) {
      for (const phrase of BOT_CONTINUATION_CASES) {
        const argument = phrase + ' ' + token;
        expect(groupBotCommand({ content: '<@BOT> ／' + command + ' ' + argument,
          message_type: 103, msg_elements: [{ content: 'unrelated awsl' }] }))
          .toEqual(['缩写', argument]);
      }
    }
  });
});
