import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { port } from './env';

let worker: Worker | undefined;
const quit = () => process.exit(0);

/**
 * On a small CPU the start takes over half a minute and the health check would kill the server. So a stand-in
 * answers on the port at once. It has its own thread because starting blocks the main one for seconds.
 */
export function openEarly() {
  process.once('SIGTERM', quit); // process number 1 would otherwise ignore a shutdown during start
  worker = new Worker(path.join(__dirname, 'starting-worker.js'), { workerData: { port }, resourceLimits: { maxOldGenerationSizeMb: 16 } });
  const w = worker;
  return new Promise<void>((resolve, reject) => { w.once('message', () => resolve()); w.once('error', reject); });
}

/** Frees the port just before the shop takes it. */
export async function closeEarly() {
  const w = worker;
  worker = undefined;
  process.off('SIGTERM', quit);
  if (!w) return;
  const gone = new Promise<void>(done => w.once('exit', () => done()));
  w.postMessage('close');
  await gone;
}
