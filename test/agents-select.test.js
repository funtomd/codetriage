// The agent picker: the reducer and the frame renderer are pure, so the whole session is
// driven here with a scripted key sequence and a fake stdin — no test opens a real TTY.

import test from 'node:test';
import assert from 'node:assert/strict';

import { KEYS_HINT, applyKey, createSelection, decodeKeys, render, selectAgents, selectedIds } from '../src/agents-select.js';

const ITEMS = [
  { id: 'opencode', label: 'opencode', via: 'PATH and config directory' },
  { id: 'claude', label: 'Claude Code', via: 'config directory' },
  { id: 'codex', label: 'Codex', via: 'PATH' },
];

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

// A stand-in for process.stdin: the three methods raw mode needs, plus push() to feed keys.
function fakeStdin() {
  const listeners = new Map();
  const raw = [];
  return {
    isRaw: false,
    raw,
    setRawMode(value) { this.isRaw = value; raw.push(value); },
    setEncoding() {},
    resume() {},
    pause() {},
    on(event, fn) { listeners.set(event, fn); },
    removeListener(event) { listeners.delete(event); },
    push(chunk) { listeners.get('data')?.(chunk); },
  };
}

test('a key event decodes from every spelling a terminal sends', () => {
  assert.deepEqual(decodeKeys('\x1b[A').keys, ['up']);
  assert.deepEqual(decodeKeys('\x1b[B').keys, ['down']);
  assert.deepEqual(decodeKeys('\x1bOA').keys, ['up']);
  assert.deepEqual(decodeKeys('\x1bOB').keys, ['down']);
  assert.deepEqual(decodeKeys('k').keys, ['up']);
  assert.deepEqual(decodeKeys('j').keys, ['down']);
  assert.deepEqual(decodeKeys(' ').keys, ['toggle']);
  assert.deepEqual(decodeKeys('\r').keys, ['enter']);
  assert.deepEqual(decodeKeys('\n').keys, ['enter']);
  assert.deepEqual(decodeKeys('a').keys, ['all']);
  assert.deepEqual(decodeKeys('\u0003').keys, ['abort']);
  assert.deepEqual(decodeKeys('x').keys, [], 'an unused key does nothing');
});

test('an escape sequence split across two reads is held, not lost', () => {
  const first = decodeKeys('\x1b[');
  assert.deepEqual(first.keys, []);
  assert.equal(first.rest, '\x1b[');
  assert.deepEqual(decodeKeys(`${first.rest}B`).keys, ['down']);
});

test('a sequence we do not use is skipped whole, never read as the a key', () => {
  // `ESC[2a` is cursor-forward: its final byte is the letter a, which must not toggle every box.
  assert.deepEqual(decodeKeys('\x1b[2a').keys, []);
  assert.deepEqual(decodeKeys('\x1b[1;2a').keys, []);
  assert.deepEqual(decodeKeys('\x1b[3~').keys, [], 'delete');
  assert.deepEqual(decodeKeys('\x1b[?25l').keys, [], 'the hide-cursor sequence this picker sends');
  assert.deepEqual(decodeKeys('\x1b[200~').keys, [], 'bracketed paste start');
  assert.deepEqual(decodeKeys('a').keys, ['all'], 'a bare a is still the key');
  assert.deepEqual(decodeKeys('\x1b\u0003').keys, ['abort'], 'a half-sent sequence cannot swallow ctrl+c');
});

test('a cursor-forward sequence leaves the selection exactly as it was', async () => {
  const stdin = fakeStdin();
  const stdout = sink();
  const pending = selectAgents({ items: ITEMS, stdin, stdout });

  stdin.push('\x1b[2a');
  assert.match(stdout.text, /\[x\] opencode/, 'nothing was unchecked');
  assert.ok(!stdout.text.includes('[ ]'), 'every box is still checked');

  stdin.push('\r');
  assert.deepEqual(await pending, { ids: ['opencode', 'claude', 'codex'], aborted: false });
});

test('the reducer moves the cursor, toggles, and clears the selection on abort', () => {
  let state = createSelection(ITEMS);
  assert.deepEqual(state.checked, [true, true, true], 'everything starts checked');

  state = applyKey(state, 'down');
  assert.equal(state.cursor, 1);
  state = applyKey(state, 'down');
  state = applyKey(state, 'down');
  assert.equal(state.cursor, 0, 'the cursor wraps at the end');

  state = applyKey(state, 'toggle');
  assert.deepEqual(state.checked, [false, true, true]);

  state = applyKey(state, 'all');
  assert.deepEqual(state.checked, [true, true, true], 'a checks everything when not all are checked');
  state = applyKey(state, 'all');
  assert.deepEqual(state.checked, [false, false, false], 'a unchecks everything when all are checked');

  const aborted = applyKey(state, 'abort');
  assert.equal(aborted.done, true);
  assert.equal(aborted.aborted, true);
  assert.deepEqual(selectedIds(aborted), [], 'ctrl+c leaves nothing selected');

  const entered = applyKey(createSelection(ITEMS), 'enter');
  assert.equal(entered.done, true);
  assert.deepEqual(selectedIds(entered), ['opencode', 'claude', 'codex']);
});

test('a frame carries every agent, its signal, the cursor mark and the key names', () => {
  const frame = render(applyKey(createSelection(ITEMS), 'down'));
  assert.match(frame, /\[x\] opencode\s+found via PATH and config directory/);
  assert.match(frame, /\[x\] Claude Code\s+found via config directory/);
  assert.match(frame, /\[x\] Codex\s+found via PATH/);
  assert.match(frame, /\x1b\[7m> \[x\] Claude Code/, 'the cursor line is visibly marked');
  assert.ok(frame.includes(KEYS_HINT), 'the footer names the keys');
  for (const key of ['space', 'enter', 'ctrl+c', 'k/j']) assert.ok(KEYS_HINT.includes(key), key);
});

test('a scripted down, space, enter returns the subset and renders every frame', async () => {
  const stdin = fakeStdin();
  const stdout = sink();
  const pending = selectAgents({ items: ITEMS, stdin, stdout });

  assert.ok(stdout.text.includes('\x1b[?25l'), 'the cursor is hidden while the list is open');
  assert.match(stdout.text, /\x1b\[7m> \[x\] opencode/, 'the first frame marks the first row');

  stdin.push('\x1b[B');
  assert.match(stdout.text, /\x1b\[7m> \[x\] Claude Code/, 'down moves the cursor');

  stdin.push(' ');
  assert.match(stdout.text, /\x1b\[7m> \[ \] Claude Code/, 'space unchecks the row under the cursor');

  stdin.push('\r');
  const picked = await pending;
  assert.deepEqual(picked, { ids: ['opencode', 'codex'], aborted: false });
});

test('enter with everything checked selects every detected agent', async () => {
  const stdin = fakeStdin();
  const pending = selectAgents({ items: ITEMS, stdin, stdout: sink() });
  stdin.push('\r');
  assert.deepEqual(await pending, { ids: ['opencode', 'claude', 'codex'], aborted: false });
});

test('space on every row and then enter selects nothing, and the run still exits 0', async () => {
  const stdin = fakeStdin();
  const stdout = sink();
  const pending = selectAgents({ items: ITEMS, stdin, stdout });
  stdin.push('a');
  assert.match(stdout.text, /\[ \] opencode/);
  stdin.push('\r');
  const picked = await pending;
  assert.deepEqual(picked, { ids: [], aborted: false });
});

test('ctrl+c feeds nothing back, restores the terminal and shows the cursor', async () => {
  const stdin = fakeStdin();
  const stdout = sink();
  const pending = selectAgents({ items: ITEMS, stdin, stdout });
  stdin.push('\u0003');
  const picked = await pending;
  assert.deepEqual(picked, { ids: [], aborted: true });
  assert.deepEqual(stdin.raw, [true, false], 'the previous raw mode is put back');
  assert.equal(stdin.isRaw, false);
  assert.ok(stdout.text.includes('\x1b[?25h'), 'the cursor is shown again');
});

test('a stream that throws still restores raw mode and the cursor', async () => {
  const stdin = fakeStdin();
  let writes = 0;
  const stdout = {
    write() {
      writes += 1;
      if (writes === 2) throw new Error('EPIPE');
      return true;
    },
  };
  await assert.rejects(selectAgents({ items: ITEMS, stdin, stdout }), /EPIPE/);
  assert.deepEqual(stdin.raw, [true, false]);
  assert.equal(writes, 3, 'hide, the failed frame, then the cursor restore');
});

test('an empty list asks nothing and returns an empty selection', async () => {
  assert.deepEqual(await selectAgents({ items: [], stdin: fakeStdin(), stdout: sink() }), { ids: [], aborted: false });
});
