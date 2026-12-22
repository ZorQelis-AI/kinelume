// The uplink: raw frames for FFmpeg, and finished photographs for the cache, from the compositor page over one WebSocket.
//
// Why not HTTP: every request a page makes passes through Chrome's request interception, which is what keeps renders
// off the network. Interception streams a request body through the debugging connection; a 3 MB frame took about
// 230 ms that way and 20 ms without it. WebSockets are not intercepted. They are kept local by the content policy
// (connect-src 'self': only this server), and this endpoint takes only the session's token, so nothing new is
// reachable. Messages are binary: one byte for the length of the label, the label ("raw/<segment>" or "photo/<key>"),
// then the data. Each is answered, in order, with "ok" or an error once the data has been dealt with.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'; // RFC 6455
/** The subprotocol that carries the token (a browser cannot set other headers on a WebSocket). */
export const UPLINK_PROTOCOL = 'kinelume.';

export type Receive = (kind: string, name: string, data: Buffer) => Promise<void>;

/** Accepts the upgrade if it names this server and carries the token; returns false (and closes) otherwise. */
export function acceptUplink(request: IncomingMessage, socket: Duplex, host: string, token: string, receive: Receive, limit: number) {
  const offered = String(request.headers['sec-websocket-protocol'] ?? '').split(',').map((p) => p.trim());
  const protocol = offered.find((p) => p.startsWith(UPLINK_PROTOCOL)) ?? '';
  const given = Buffer.from(protocol.slice(UPLINK_PROTOCOL.length));
  const wanted = Buffer.from(token);
  const key = String(request.headers['sec-websocket-key'] ?? '');
  const valid = request.headers.host === host && request.url === '/uplink' && key.length > 0 &&
    given.length === wanted.length && timingSafeEqual(given, wanted);
  if (!valid) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return false;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${protocol}\r\n\r\n`);
  (socket as Duplex & { setNoDelay?: (on: boolean) => void }).setNoDelay?.(true);

  const send = (opcode: number, payload: Buffer) => {
    const head = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 255]);
    socket.write(Buffer.concat([head, payload]));
  };
  let pending: Buffer[] = [];
  let buffered = 0;
  let message: Buffer[] = [];
  let messageSize = 0;
  // Messages are handled one after another, in arrival order.
  let queue = Promise.resolve();

  const take = (n: number) => {
    const all = pending.length === 1 ? pending[0]! : Buffer.concat(pending, buffered);
    pending = all.length > n ? [all.subarray(n)] : [];
    buffered = all.length - n;
    return all.subarray(0, n);
  };
  const peek = (n: number) => (pending[0]!.length >= n ? pending[0]! : Buffer.concat(pending, buffered)).subarray(0, n);

  socket.on('data', (chunk: Buffer) => {
    pending.push(chunk);
    buffered += chunk.length;
    for (;;) {
      if (buffered < 2) return;
      const first = peek(2);
      const fin = (first[0]! & 0x80) !== 0;
      const opcode = first[0]! & 0x0f;
      let length = first[1]! & 0x7f;
      let header = 2;
      if (length === 126) { if (buffered < 4) return; length = peek(4).readUInt16BE(2); header = 4; }
      else if (length === 127) { if (buffered < 10) return; length = Number(peek(10).readBigUInt64BE(2)); header = 10; }
      if (messageSize + length > limit) { socket.destroy(); return; }
      if (buffered < header + 4 + length) return;
      const frame = take(header + 4 + length);
      const mask = frame.subarray(header, header + 4);
      const payload = frame.subarray(header + 4);
      unmask(payload, mask);
      if (opcode === 0x8) { send(0x8, Buffer.alloc(0)); socket.end(); return; }
      if (opcode === 0x9) { send(0xa, Buffer.from(payload)); continue; }
      if (opcode === 0xa) continue;
      message.push(Buffer.from(payload));
      messageSize += payload.length;
      if (!fin) continue;
      const data = message.length === 1 ? message[0]! : Buffer.concat(message, messageSize);
      message = [];
      messageSize = 0;
      queue = queue.then(async () => {
        try {
          const nameLength = data[0] ?? 0;
          const label = /^([a-z]+)\/([A-Za-z0-9_][\w.-]*)$/.exec(data.subarray(1, 1 + nameLength).toString('utf8'));
          if (!label) throw new Error('unreadable label');
          await receive(label[1]!, label[2]!, data.subarray(1 + nameLength));
          send(0x1, Buffer.from('ok'));
        } catch (error) {
          send(0x1, Buffer.from(`error: ${(error as Error).message}`.slice(0, 120)));
        }
      });
    }
  });
  socket.on('error', () => socket.destroy());
  return true;
}

/** Client frames are masked with a 4-byte key; XOR four bytes at a time where alignment allows. */
function unmask(payload: Buffer, mask: Buffer) {
  const n = payload.length;
  let i = 0;
  if (payload.byteOffset % 4 === 0) {
    const words = new Uint32Array(payload.buffer, payload.byteOffset, n >> 2);
    const key = mask.readUInt32LE(0);
    for (let w = 0; w < words.length; w++) words[w]! ^= key;
    i = words.length * 4;
  }
  for (; i < n; i++) payload[i]! ^= mask[i & 3]!;
}
