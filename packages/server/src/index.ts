/**
 * The tzar-web relay server.
 *
 * A WebSocket lobby and lockstep relay, plus a tiny HTTP surface for health
 * checks. It holds no game state and does no simulation — see `match.ts` for
 * why that is the whole design rather than a limitation.
 */

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { getContentRegistry } from '@tzar/content';
import { PROTOCOL_VERSION } from '@tzar/protocol';
import { Hub } from './hub.js';

const PORT = Number(process.env['PORT'] ?? 8080);
const HOST = process.env['HOST'] ?? '0.0.0.0';

const hub = new Hub();
hub.start();

const http = createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        status: 'ok',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: getContentRegistry().contentHash(),
        ...hub.stats,
      }),
    );
    return;
  }

  response.writeHead(404, { 'content-type': 'text/plain' });
  response.end('tzar-web relay. Connect over WebSocket.\n');
});

const wss = new WebSocketServer({ server: http });
wss.on('connection', (socket) => hub.accept(socket));

http.listen(PORT, HOST, () => {
  console.log(`tzar-web relay listening on ws://${HOST}:${PORT}`);
  console.log(`protocol ${PROTOCOL_VERSION}, content ${getContentRegistry().contentHash().toString(16)}`);
});

function shutdown(signal: string): void {
  console.log(`\n${signal} received, shutting down`);
  hub.stop();
  // Close the listener first so no new connection slips in, then let existing
  // sockets finish. A relay that vanished mid-turn would desync every match.
  wss.close(() => {
    http.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
