// The uplink: raw frames for FFmpeg, and finished photographs for the cache, from the compositor page over one WebSocket.
//
// Why not HTTP: every request a page makes passes through Chrome's request interception, which is what keeps renders
// off the network. Interception streams a request body through the debugging connection; a 3 MB frame took about
// 230 ms that way and 20 ms without it. WebSockets are not intercepted. They are kept local by the content policy
// (connect-src 'self': only this server), and this endpoint takes only the session's token, so nothing new is
// reachable. A text message names what comes ("raw/<segment>" or "photo/<key>"), the binary message after it is the
// data. Each pair is answered, in order, with "ok" or an error once the data has been dealt with.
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
  /** The label of the data that follows: labels come as text messages, data as binary ones. */
  let label: RegExpExecArray | null = null;
  // A 4K frame is 12 MB in some two hundred chunks: each is copied once, to its place in the message, and no further.
  let head = Buffer.alloc(0);
  let body: { opcode: number; fin: boolean; mask: Buffer; data: Buffer; filled: number } | null = null;
  let parts: Buffer[] = [];
  let partsOpcode = 0;
  // Messages are handled one after another, in arrival order.
  let queue = Promise.resolve();

  const whole = (opcode: number, data: Buffer) => {
    if (opcode === 0x1) { label = /^([a-z]+)\/([A-Za-z0-9_][\w.-]*)$/.exec(data.toString('utf8')); return; }
    const to = label;
    label = null;
    queue = queue.then(async () => {
      try {
        if (!to) throw new Error('unreadable label');
        await receive(to[1]!, to[2]!, data);
        send(0x1, Buffer.from('ok'));
      } catch (error) {
        send(0x1, Buffer.from(`error: ${(error as Error).message}`.slice(0, 120)));
      }
    });
  };
  const frame = ({ opcode, fin, mask, data }: NonNullable<typeof body>) => {
    unmask(data, mask);
    if (opcode === 0x8) { send(0x8, Buffer.alloc(0)); socket.end(); return; }
    if (opcode === 0x9) { send(0xa, data); return; }
    if (opcode === 0xa) return;
    if (opcode) partsOpcode = opcode;
    parts.push(data);
    if (parts.reduce((sum, part) => sum + part.length, 0) > limit) { socket.destroy(); return; }
    if (!fin) return;
    const all = parts.length === 1 ? parts[0]! : Buffer.concat(parts);
    parts = [];
    whole(partsOpcode, all);
  };

  socket.on('data', (chunk: Buffer) => {
    let at = 0;
    while (at < chunk.length || body?.data.length === 0) {
      if (body) {
        const n = Math.min(body.data.length - body.filled, chunk.length - at);
        chunk.copy(body.data, body.filled, at, at + n);
        body.filled += n;
        at += n;
        if (body.filled < body.data.length) return;
        const done = body;
        body = null;
        frame(done);
        continue;
      }
      // A header is 2 to 14 bytes, and may itself arrive in pieces.
      const need = head.length < 2 ? 2 : 2 + ((head[1]! & 0x7f) === 126 ? 2 : (head[1]! & 0x7f) === 127 ? 8 : 0) + 4;
      const n = Math.min(need - head.length, chunk.length - at);
      head = Buffer.concat([head, chunk.subarray(at, at + n)]);
      at += n;
      if (head.length < need || need === 2) continue;
      const short = head[1]! & 0x7f;
      const length = short === 126 ? head.readUInt16BE(2) : short === 127 ? Number(head.readBigUInt64BE(2)) : short;
      if (!(head[1]! & 0x80) || length > limit) { socket.destroy(); return; }
      body = { opcode: head[0]! & 0x0f, fin: (head[0]! & 0x80) !== 0, mask: Buffer.from(head.subarray(need - 4)), data: Buffer.allocUnsafeSlow(length), filled: 0 };
      head = Buffer.alloc(0);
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
