// The terminal preloader for `slice`. A run over a real repository blocks for tens of
// seconds and, without a moving picture, reads as a hang; npx's own spinner disappears
// the moment the package is resolved, so this one has to be ours.
//
// The frames come from a worker (see spinner-worker.js) because a timer on this thread
// cannot fire while an adapter sits in execFileSync. Only a terminal sees it: a piped or
// redirected run writes nothing but the warnings and the summary, as it always did.

import { Worker } from 'node:worker_threads';

const OFF = { stage() {}, async stop() {} };

export function startSpinner() {
  if (process.stderr.isTTY !== true) return OFF;
  let worker;
  try {
    // execArgv is emptied so a CLI started with its own module flags still gets a worker:
    // a worker inherits them, and `--input-type` alone kills it before its first frame.
    worker = new Worker(new URL('./spinner-worker.js', import.meta.url), { workerData: { label: 'starting' }, execArgv: [] });
  } catch {
    // A runtime without worker threads loses the animation, never the run.
    return OFF;
  }

  let ended = false;
  const exited = new Promise((resolve) => {
    worker.once('exit', () => { ended = true; resolve(); });
    worker.once('error', () => { ended = true; resolve(); });
  });

  return {
    // The stage names come from the slice's onProgress port: walking, the file count, and
    // the analyzer that is working right now.
    stage(label) {
      worker.postMessage({ stage: label });
    },
    // Waits until the worker has erased its line, so the warnings and the summary that
    // follow land on a clean one. A worker that already died resolves the same way.
    async stop() {
      if (ended) return;
      worker.postMessage({ stop: true });
      await exited;
    },
  };
}

export default startSpinner;
