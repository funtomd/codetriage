// The frame painter of the terminal preloader. It lives in its own thread on purpose:
// the adapters run their binaries with execFileSync, so the main thread is blocked for
// twenty seconds at a time and a timer there would never fire. A worker has its own event
// loop, its timers keep turning while the main one sits in a synchronous call, and
// writeSync goes straight to the terminal — no stream buffering in the way.
//
// ASCII only: a Windows console in its OEM code page shows a braille frame as garbage.

import { writeSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';

const FRAMES = ['|', '/', '-', '\\'];
const PERIOD_MS = 90;

let label = workerData?.label ?? 'starting';
const began = Date.now();
let width = 0;
let frame = 0;

const draw = () => {
  const seconds = ((Date.now() - began) / 1000).toFixed(1);
  const line = `${FRAMES[frame++ % FRAMES.length]} codetriage: ${label} ${seconds}s`;
  const padding = ' '.repeat(Math.max(0, width - line.length));
  writeSync(2, `\r${line}${padding}`);
  width = Math.max(width, line.length);
};

const timer = setInterval(draw, PERIOD_MS);
draw();

parentPort.on('message', (message) => {
  if (message?.stage) {
    label = message.stage;
    draw();
  }
  if (message?.stop) {
    clearInterval(timer);
    writeSync(2, `\r${' '.repeat(width + 1)}\r`);
    process.exit(0);
  }
});
