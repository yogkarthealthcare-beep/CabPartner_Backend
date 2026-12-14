const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../config/database');
const { sha256 } = require('./crypto');
const logger = require('./logger');

const clientsByUserId = new Map();

function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    if (offset + headerLen + maskLen + payloadLen > buffer.length) break;

    let payload = buffer.subarray(offset + headerLen + maskLen, offset + headerLen + maskLen + payloadLen);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      const unmasked = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i += 1) {
        unmasked[i] = payload[i] ^ mask[i % 4];
      }
      payload = unmasked;
    }

    frames.push({ opcode, payload });
    offset += headerLen + maskLen + payloadLen;
  }
  return { frames, remaining: buffer.subarray(offset) };
}

function addClient(userId, socket) {
  if (!clientsByUserId.has(userId)) {
    clientsByUserId.set(userId, new Set());
  }
  clientsByUserId.get(userId).add(socket);
}

function removeClient(userId, socket) {
  const set = clientsByUserId.get(userId);
  if (!set) return;
  set.delete(socket);
  if (set.size === 0) clientsByUserId.delete(userId);
}

function sendJson(socket, event, data) {
  if (!socket || socket.destroyed || !socket.writable) return;
  try {
    socket.write(encodeWsFrame(JSON.stringify({ event, data, timestamp: new Date().toISOString() })));
  } catch {
    // ignore broken pipe
  }
}

function broadcastToUser(userId, event, data) {
  const set = clientsByUserId.get(String(userId));
  if (!set) return 0;
  let delivered = 0;
  for (const sock of set) {
    if (!sock.destroyed && sock.writable) {
      sendJson(sock, event, data);
      delivered += 1;
    }
  }
  return delivered;
}

function broadcastToUsers(userIds, event, data) {
  const unique = [...new Set((userIds || []).filter(Boolean).map(String))];
  let total = 0;
  for (const id of unique) {
    total += broadcastToUser(id, event, data);
  }
  return total;
}

async function authenticateUpgradeRequest(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (!url.pathname.startsWith('/ws/chat')) {
    return { skip: true };
  }
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearerToken || url.searchParams.get('token');
  if (!token) {
    return { error: '401 Unauthorized: token required' };
  }
  const revoked = await prisma.revokedToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (revoked) {
    return { error: '401 Unauthorized: token revoked' };
  }
  const payload = jwt.verify(token, env.jwt.secret);
  if (payload.tokenType !== 'user' && payload.tokenType !== 'admin') {
    return { error: '403 Forbidden: invalid token type' };
  }
  return { userId: payload.sub, role: payload.role };
}

function attachWebSocketServer(httpServer) {
  httpServer.on('upgrade', async (req, socket) => {
    try {
      const auth = await authenticateUpgradeRequest(req);
      if (auth.skip) return;
      if (auth.error || !auth.userId) {
        socket.write(`HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n${auth.error || 'Unauthorized'}`);
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const acceptKey = crypto
        .createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${acceptKey}`,
          '\r\n',
        ].join('\r\n')
      );

      addClient(auth.userId, socket);
      sendJson(socket, 'CONNECTED', { user_id: auth.userId, role: auth.role });

      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        const { frames, remaining } = decodeWsFrames(buffer);
        buffer = remaining;
        for (const frame of frames) {
          if (frame.opcode === 0x8) {
            removeClient(auth.userId, socket);
            socket.end();
            return;
          }
          if (frame.opcode === 0x9) {
            // Ping -> Pong
            socket.write(Buffer.from([0x8a, 0x00]));
          } else if (frame.opcode === 0x1) {
            try {
              const msg = JSON.parse(frame.payload.toString('utf8'));
              if (msg?.event === 'PING') {
                sendJson(socket, 'PONG', {});
              }
            } catch {
              // ignore malformed client frame
            }
          }
        }
      });

      socket.on('close', () => removeClient(auth.userId, socket));
      socket.on('error', () => removeClient(auth.userId, socket));
    } catch (err) {
      logger.warn({ err: err.message }, 'WebSocket upgrade failed');
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
    }
  });
}

module.exports = {
  attachWebSocketServer,
  broadcastToUser,
  broadcastToUsers,
};
