import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Commands } from '../lib/commands.js';
import { slashToken, matchCommands } from '../public/core/slash.js';

const fake = (rows, log = []) => ({ prompt, options }) => {
  log.push(options.cwd);
  return { supportedCommands: async () => rows, return: async () => { log.push('closed'); }, [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } };
};
const rows = [
  { name: 'pptx', description: 'Make slides. (user)', descriptionEnding: ' (user)', argumentHint: '<file>', source: 'user' },
  { name: 'superpowers:brainstorming', description: 'x'.repeat(400), argumentHint: '', source: 'plugin' },
  { name: 'compact', description: 'Shorten the conversation', argumentHint: '', builtin: true },
];

test('the list of commands comes from Claude Code itself, trimmed for a menu, without sending any message', async () => {
  const log = []; const c = new Commands({ query: fake(rows, log) });
  const list = await c.list('/work/a');
  assert.deepEqual(list[0], { name: 'pptx', description: 'Make slides.', hint: '<file>', source: 'user' });
  assert.ok(list[1].description.length <= 200); assert.equal(list[2].source, 'builtin');
  assert.deepEqual(log, ['/work/a', 'closed']);
});
test('the list is remembered per folder for a while, and a failure gives an empty list instead of an error', async () => {
  const log = []; const c = new Commands({ query: fake(rows, log) });
  await c.list('/work/a'); await c.list('/work/a'); await c.list('/work/b');
  assert.deepEqual(log.filter((x) => x !== 'closed'), ['/work/a', '/work/b']);
  const bad = new Commands({ query: () => { throw new Error('no claude'); } }); assert.deepEqual(await bad.list('/x'), []);
});

test('a slash menu opens only while the first word of the reply is being typed', () => {
  assert.equal(slashToken('/usa'), 'usa'); assert.equal(slashToken('/'), ''); assert.equal(slashToken('/superpowers:br'), 'superpowers:br');
  assert.equal(slashToken('/usage now'), null); assert.equal(slashToken('see /usage'), null); assert.equal(slashToken('hello'), null); assert.equal(slashToken('/a\nb'), null);
});
test('typing narrows the menu: names that start with it first, then the part after the colon, then anywhere', () => {
  const list = [{ name: 'superpowers:brainstorming' }, { name: 'brief' }, { name: 'caveman:caveman-debrief' }, { name: 'pptx' }];
  assert.deepEqual(matchCommands(list, 'br').map((c) => c.name), ['brief', 'superpowers:brainstorming', 'caveman:caveman-debrief']);
  assert.equal(matchCommands(list, '').length, 4); assert.deepEqual(matchCommands(list, 'zzz'), []);
  assert.deepEqual(matchCommands(list, 'BR').map((c) => c.name)[0], 'brief');
});

import { dictated } from '../public/core/slash.js';
test('dictated words are added after what was already typed, and replace their own earlier guess', () => {
  assert.equal(dictated('', '안녕'), '안녕'); assert.equal(dictated('fix the bug', 'in login'), 'fix the bug in login');
  assert.equal(dictated('line one\n', 'two'), 'line one\ntwo'); assert.equal(dictated('typed', ''), 'typed');
});
