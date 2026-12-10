// The picker setup shows when a person is at the terminal: one line per detected agent, all
// checked, and only the checked ones get the MCP server. Key handling and rendering are pure
// over (state, key), so a test drives a whole session with no TTY; `selectAgents` is the only
// part that touches stdin, and it restores the previous raw mode and the cursor on every exit.

const ESC = '\x1b';
const INVERSE = `${ESC}[7m`;
const RESET = `${ESC}[0m`;
const HIDE_CURSOR = `${ESC}[?25l`;
const SHOW_CURSOR = `${ESC}[?25h`;

export const KEYS_HINT = 'up/down or k/j move · space toggle · a all · enter confirm · ctrl+c cancel';

const SEQUENCES = new Map([
  [`${ESC}[A`, 'up'],
  [`${ESC}[B`, 'down'],
  [`${ESC}OA`, 'up'],
  [`${ESC}OB`, 'down'],
]);

const SINGLE = new Map([
  ['\u0003', 'abort'],
  ['\r', 'enter'],
  ['\n', 'enter'],
  [' ', 'toggle'],
  ['a', 'all'],
  ['k', 'up'],
  ['j', 'down'],
]);

// Raw stdin arrives in chunks that may split one escape sequence, so an incomplete one is handed
// back as `rest` and prepended to the next chunk. Pure: same text, same answer.
const isFinal = (code) => code >= 0x40 && code <= 0x7e;

export function decodeKeys(text) {
  const keys = [];
  let rest = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== ESC) {
      const key = SINGLE.get(text[i]);
      if (key) keys.push(key);
      continue;
    }
    const known = SEQUENCES.get(text.slice(i, i + 3));
    if (known) {
      keys.push(known);
      i += 2;
      continue;
    }
    // A sequence we do not use is skipped through its final byte (0x40-0x7E) and never read as a
    // key: the `a` of a cursor-forward `ESC[2a` must not mean "select all". A control byte ends a
    // malformed sequence and decoding resumes there, so a half-sent sequence cannot swallow Ctrl+C.
    let end = text[i + 1] === '[' || text[i + 1] === 'O' ? i + 2 : i + 1;
    while (end < text.length && text.charCodeAt(end) >= 0x20 && !isFinal(text.charCodeAt(end))) end += 1;
    if (end >= text.length) {
      rest = text.slice(i);
      break;
    }
    i = text.charCodeAt(end) < 0x20 ? end - 1 : end;
  }
  return { keys, rest };
}

export function createSelection(items) {
  return {
    items: items.map((item) => ({ id: item.id, label: item.label, via: item.via })),
    checked: items.map(() => true),
    cursor: 0,
    done: false,
    aborted: false,
  };
}

// The whole interaction as a reducer: no I/O, no clock, no terminal.
export function applyKey(state, key) {
  if (state.done) return state;
  const count = state.items.length;
  if (count === 0) return state;
  switch (key) {
    case 'up':
      return { ...state, cursor: (state.cursor - 1 + count) % count };
    case 'down':
      return { ...state, cursor: (state.cursor + 1) % count };
    case 'toggle':
      return { ...state, checked: state.checked.map((on, index) => (index === state.cursor ? !on : on)) };
    case 'all': {
      const on = !state.checked.every(Boolean);
      return { ...state, checked: state.checked.map(() => on) };
    }
    case 'enter':
      return { ...state, done: true };
    case 'abort':
      return { ...state, done: true, aborted: true, checked: state.checked.map(() => false) };
    default:
      return state;
  }
}

export function selectedIds(state) {
  return state.items.filter((_, index) => state.checked[index]).map((item) => item.id);
}

export function render(state) {
  const width = Math.max(...state.items.map((item) => item.label.length), 0);
  const lines = ['? Register the codetriage MCP server in:'];
  state.items.forEach((item, index) => {
    const box = state.checked[index] ? '[x]' : '[ ]';
    const body = `${box} ${item.label.padEnd(width)}  ${item.via ? `found via ${item.via}` : 'not found'}`;
    lines.push(index === state.cursor ? `${INVERSE}> ${body}${RESET}` : `  ${body}`);
  });
  lines.push(`  ${KEYS_HINT}`);
  return `${lines.join('\n')}\n`;
}

// Draw the list and read keys until Enter or Ctrl+C. Returns { ids, aborted }; the caller owns
// what an empty selection means. Every exit path — confirm, cancel, a throwing stream — puts the
// terminal back the way it was.
export function selectAgents({ items, stdin = process.stdin, stdout = process.stdout } = {}) {
  if (!items || items.length === 0) return Promise.resolve({ ids: [], aborted: false });

  const lines = (text) => text.split('\n').length - 1;
  const wasRaw = Boolean(stdin.isRaw);
  let state = createSelection(items);
  let printed = 0;
  let pending = '';

  return new Promise((resolve, reject) => {
    function restore() {
      try {
        stdin.setRawMode?.(wasRaw);
        stdin.removeListener?.('data', onData);
        stdin.pause?.();
      } catch {
        // a stream already torn down needs no restoration
      }
      try {
        stdout.write(SHOW_CURSOR);
      } catch {
        // the terminal is gone; nothing left to restore
      }
    }

    function settle(fn, value) {
      restore();
      fn(value);
    }

    function draw() {
      if (printed > 0) stdout.write(`${ESC}[${printed}A${ESC}[0J`);
      const frame = render(state);
      stdout.write(frame);
      printed = lines(frame);
    }

    function onData(chunk) {
      try {
        const decoded = decodeKeys(pending + String(chunk));
        pending = decoded.rest;
        for (const key of decoded.keys) {
          state = applyKey(state, key);
          if (state.done) break;
          draw();
        }
        if (!state.done) return;
        if (state.aborted) stdout.write('\n');
        settle(resolve, state.aborted ? { ids: [], aborted: true } : { ids: selectedIds(state), aborted: false });
      } catch (error) {
        settle(reject, error);
      }
    }

    try {
      stdout.write(HIDE_CURSOR);
      stdin.setRawMode?.(true);
      stdin.setEncoding?.('utf8');
      stdin.resume?.();
      stdin.on('data', onData);
      draw();
    } catch (error) {
      settle(reject, error);
    }
  });
}

export default selectAgents;
