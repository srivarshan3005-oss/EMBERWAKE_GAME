// Minimal, dependency-free RFC 6455 WebSocket implementation (server + test client).
// Scope: text/binary frames, fragmentation, ping/pong, close, payload limits.
// No extensions (no permessage-deflate) are negotiated.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

export function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

/** Encode one unfragmented frame. `mask` true for client-originated frames. */
export function encodeFrame(opcode, payload, mask = false) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '', 'utf8');
  const len = body.length;
  let headerLen = 2;
  if (len >= 65536) headerLen += 8; else if (len >= 126) headerLen += 2;
  if (mask) headerLen += 4;
  const out = Buffer.allocUnsafe(headerLen + len);
  out[0] = 0x80 | opcode;
  let o = 1;
  const maskBit = mask ? 0x80 : 0;
  if (len >= 65536) { out[o++] = maskBit | 127; out.writeUInt32BE(0, o); out.writeUInt32BE(len, o + 4); o += 8; }
  else if (len >= 126) { out[o++] = maskBit | 126; out.writeUInt16BE(len, o); o += 2; }
  else out[o++] = maskBit | len;
  if (mask) {
    const key = crypto.randomBytes(4);
    key.copy(out, o); o += 4;
    for (let i = 0; i < len; i++) out[o + i] = body[i] ^ key[i & 3];
  } else body.copy(out, o);
  return out;
}

/**
 * A single WebSocket connection over an already-upgraded socket.
 * Events: 'message' (string|Buffer, isBinary), 'close' (code, reason), 'error' (Error), 'pong'.
 */
export class WebSocketConnection extends EventEmitter {
  constructor(socket, { maxPayload = 1 << 20, isClient = false } = {}) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.isClient = isClient;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOp = 0;
    this.fragmentBytes = 0;
    this.readyState = 1; // 1 open, 2 closing, 3 closed
    this.closeSent = false;
    this.closeTimer = null;
    socket.setNoDelay?.(true);
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.finish(1006, 'socket closed'));
    socket.on('error', (err) => { this.emit('error', err); this.finish(1006, 'socket error'); });
    socket.on('end', () => { try { socket.end(); } catch { /* already closed */ } });
  }

  get bufferedAmount() { return this.socket.writableLength; }

  sendText(text) {
    if (this.readyState !== 1) return false;
    this.socket.write(encodeFrame(OP.TEXT, text, this.isClient));
    return true;
  }
  sendBinary(buf) {
    if (this.readyState !== 1) return false;
    this.socket.write(encodeFrame(OP.BINARY, buf, this.isClient));
    return true;
  }
  ping(payload = '') {
    if (this.readyState !== 1) return false;
    this.socket.write(encodeFrame(OP.PING, payload, this.isClient));
    return true;
  }

  close(code = 1000, reason = '') {
    if (this.readyState === 3) return;
    if (!this.closeSent) {
      this.closeSent = true;
      const reasonBuf = Buffer.from(String(reason).slice(0, 100), 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      try { this.socket.write(encodeFrame(OP.CLOSE, payload, this.isClient)); } catch { /* socket gone */ }
    }
    this.readyState = 2;
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => { try { this.socket.destroy(); } catch { /* ignore */ } }, 2000);
    this.closeTimer.unref?.();
  }

  terminate() {
    try { this.socket.destroy(); } catch { /* ignore */ }
    this.finish(1006, 'terminated');
  }

  finish(code, reason) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    clearTimeout(this.closeTimer);
    this.emit('close', code, reason);
  }

  onData(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    try {
      while (this.parseFrame()) { /* keep parsing */ }
    } catch (err) {
      this.close(err.closeCode ?? 1002, err.message);
    }
  }

  parseFrame() {
    const buf = this.buffer;
    if (buf.length < 2) return false;
    const b0 = buf[0];
    const b1 = buf[1];
    const fin = (b0 & 0x80) !== 0;
    if ((b0 & 0x70) !== 0) throw closeError(1002, 'reserved bits set');
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    if (!this.isClient && !masked) throw closeError(1002, 'client frames must be masked');
    let len = b1 & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (buf.length < 4) return false;
      len = buf.readUInt16BE(2); offset = 4;
    } else if (len === 127) {
      if (buf.length < 10) return false;
      const hi = buf.readUInt32BE(2);
      const lo = buf.readUInt32BE(6);
      if (hi !== 0) throw closeError(1009, 'frame too large');
      len = lo; offset = 10;
    }
    if (len > this.maxPayload) throw closeError(1009, 'frame too large');
    const isControl = opcode >= 0x8;
    if (isControl && (!fin || len > 125)) throw closeError(1002, 'invalid control frame');
    const need = offset + (masked ? 4 : 0) + len;
    if (buf.length < need) return false;
    let payload;
    if (masked) {
      const key = buf.subarray(offset, offset + 4);
      payload = Buffer.allocUnsafe(len);
      const start = offset + 4;
      for (let i = 0; i < len; i++) payload[i] = buf[start + i] ^ key[i & 3];
    } else {
      payload = Buffer.from(buf.subarray(offset, offset + len));
    }
    this.buffer = buf.subarray(need);

    switch (opcode) {
      case OP.TEXT: case OP.BINARY:
        if (this.fragments.length) throw closeError(1002, 'new data frame during fragmented message');
        if (fin) this.deliver(opcode, payload);
        else { this.fragmentOp = opcode; this.fragments = [payload]; this.fragmentBytes = len; }
        break;
      case OP.CONT:
        if (!this.fragments.length) throw closeError(1002, 'unexpected continuation');
        this.fragmentBytes += len;
        if (this.fragmentBytes > this.maxPayload) throw closeError(1009, 'message too large');
        this.fragments.push(payload);
        if (fin) {
          const whole = Buffer.concat(this.fragments);
          const op = this.fragmentOp;
          this.fragments = []; this.fragmentOp = 0; this.fragmentBytes = 0;
          this.deliver(op, whole);
        }
        break;
      case OP.PING:
        if (this.readyState === 1) this.socket.write(encodeFrame(OP.PONG, payload, this.isClient));
        break;
      case OP.PONG:
        this.emit('pong', payload);
        break;
      case OP.CLOSE: {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        if (!this.closeSent) this.close(code === 1005 ? 1000 : code, '');
        try { this.socket.end(); } catch { /* ignore */ }
        this.finish(code, reason);
        break;
      }
      default:
        throw closeError(1002, 'unknown opcode');
    }
    return this.buffer.length > 0;
  }

  deliver(opcode, payload) {
    if (opcode === OP.TEXT) {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(payload); }
      catch { throw closeError(1007, 'invalid UTF-8'); }
      this.emit('message', text, false);
    } else {
      this.emit('message', payload, true);
    }
  }
}

function closeError(code, message) {
  const err = new Error(message);
  err.closeCode = code;
  return err;
}

/** Handle an HTTP 'upgrade' event. Returns a WebSocketConnection or null (after rejecting the request). */
export function handleUpgrade(req, socket, head, { maxPayload, verifyOrigin } = {}) {
  const reject = (status, text) => {
    try { socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch { /* ignore */ }
    socket.destroy();
    return null;
  };
  const key = req.headers['sec-websocket-key'];
  if (String(req.headers.upgrade ?? '').toLowerCase() !== 'websocket') return reject(400, 'Bad Request');
  if (typeof key !== 'string' || Buffer.from(key, 'base64').length !== 16) return reject(400, 'Bad Request');
  if (req.headers['sec-websocket-version'] !== '13') return reject(426, 'Upgrade Required');
  if (verifyOrigin && !verifyOrigin(req.headers.origin)) return reject(403, 'Forbidden');
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey(key)}`,
    '\r\n',
  ].join('\r\n'));
  const conn = new WebSocketConnection(socket, { maxPayload });
  if (head && head.length) conn.onData(head);
  return conn;
}

/** Minimal client used by the server's own tests. Resolves to an open WebSocketConnection. */
export function connectClient(url, { origin, maxPayload = 1 << 20 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const secure = u.protocol === 'wss:' || u.protocol === 'https:';
    const key = crypto.randomBytes(16).toString('base64');
    const lib = secure ? https : http;
    const req = lib.request({
      host: u.hostname, port: u.port || (secure ? 443 : 80), path: `${u.pathname}${u.search}`,
      headers: {
        Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13',
        ...(origin ? { Origin: origin } : {}),
      },
    });
    req.on('upgrade', (res, socket, head) => {
      if (res.headers['sec-websocket-accept'] !== acceptKey(key)) { socket.destroy(); reject(new Error('bad accept key')); return; }
      const conn = new WebSocketConnection(socket, { maxPayload, isClient: true });
      if (head && head.length) conn.onData(head);
      resolve(conn);
    });
    req.on('response', (res) => reject(new Error(`upgrade refused: HTTP ${res.statusCode}`)));
    req.on('error', reject);
    req.end();
  });
}
