import http from 'node:http';
import { parentPort, workerData } from 'node:worker_threads';

const page = `<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5">
<title>Spouštíme obchod</title><body style="font:18px/1.6 system-ui;background:#faf5ee;color:#5a4028;display:grid;place-items:center;min-height:90vh;margin:0"><p>Obchod se právě spouští. Stránka se za chvilku sama obnoví.</p>`;

const server = http.createServer((req, res) => {
  const health = req.url === '/health';
  res.writeHead(health ? 200 : 503, { 'content-type': health ? 'application/json' : 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5', connection: 'close' });
  res.end(health ? '{"status":"starting"}' : page);
});
server.once('error', e => { throw e; });
server.listen(workerData.port, '0.0.0.0', () => parentPort!.postMessage('running'));
parentPort!.once('message', () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
