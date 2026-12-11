/**
 * Minimal TURN-over-TCP server for the e2e proof ONLY.
 *
 * Why it exists: this VM blocks UDP entirely (send returns EPERM), so
 * direct ICE can never connect here, and egress is HTTP-proxy only, so
 * no public TURN server is reachable either. This server lets two real
 * Chrome peers connect through a relay candidate on loopback TCP: real
 * WebRTC, real DTLS, real SCTP data channel, real transfer code. Only
 * the ICE path differs from production. On the Mac the proof runs the
 * direct path and this file stands unused.
 *
 * Scope: Allocate, Refresh, CreatePermission, ChannelBind, Send/Data
 * indications, ChannelData forwarding, long-term credential auth.
 * Not a production TURN server. Do not deploy it.
 */

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';

const MAGIC = 0x2112a442;
const REALM = 'drop-e2e';

const ATTR = {
  USERNAME: 0x0006,
  MESSAGE_INTEGRITY: 0x0008,
  ERROR_CODE: 0x0009,
  CHANNEL_NUMBER: 0x000c,
  LIFETIME: 0x000d,
  XOR_PEER_ADDRESS: 0x0012,
  DATA: 0x0013,
  REALM: 0x0014,
  NONCE: 0x0015,
  XOR_RELAYED_ADDRESS: 0x0016,
  XOR_MAPPED_ADDRESS: 0x0020,
  FINGERPRINT: 0x8028,
};

function attr(type, value) {
  const padded = Math.ceil(value.length / 4) * 4;
  const buf = Buffer.alloc(4 + padded);
  buf.writeUInt16BE(type, 0);
  buf.writeUInt16BE(value.length, 2);
  value.copy(buf, 4);
  return buf;
}

function xorAddress(ip, port) {
  const buf = Buffer.alloc(8);
  buf[1] = 0x01; // IPv4
  buf.writeUInt16BE(port ^ 0x2112, 2);
  const parts = ip.split('.').map(Number);
  const magic = Buffer.from([0x21, 0x12, 0xa4, 0x42]);
  for (let i = 0; i < 4; i++) buf[4 + i] = parts[i] ^ magic[i];
  return buf;
}

function parseAttrs(buf, offset, length) {
  const attrs = new Map();
  let pos = offset;
  const end = offset + length;
  while (pos + 4 <= end) {
    const type = buf.readUInt16BE(pos);
    const len = buf.readUInt16BE(pos + 2);
    attrs.set(type, buf.subarray(pos + 4, pos + 4 + len));
    pos += 4 + Math.ceil(len / 4) * 4;
  }
  return attrs;
}

function parseXorAddress(value) {
  const port = value.readUInt16BE(2) ^ 0x2112;
  const magic = Buffer.from([0x21, 0x12, 0xa4, 0x42]);
  const ip = [0, 1, 2, 3].map((i) => value[4 + i] ^ magic[i]).join('.');
  return { ip, port };
}

// CRC32 for the STUN fingerprint.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function startTurnTcp({ port = 3478, username = 'drop', password = 'drop-e2e' } = {}) {
  const key = createHash('md5').update(`${username}:${REALM}:${password}`).digest();
  const allocations = new Map(); // relayPort -> allocation
  let nextRelayPort = 50000;

  function buildMessage(type, transactionId, attrs, { integrity = true } = {}) {
    const body = Buffer.concat(attrs);
    const header = Buffer.alloc(20);
    header.writeUInt16BE(type, 0);
    header.writeUInt32BE(MAGIC, 4);
    transactionId.copy(header, 8);
    let message = Buffer.concat([header, body]);
    if (integrity) {
      // Length field must cover the integrity attribute itself.
      message.writeUInt16BE(body.length + 24, 2);
      const mac = createHmac('sha1', key).update(message).digest();
      message = Buffer.concat([message, attr(ATTR.MESSAGE_INTEGRITY, mac)]);
    }
    message.writeUInt16BE(message.length - 20 + 8, 2);
    const fingerprint = Buffer.alloc(4);
    fingerprint.writeUInt32BE((crc32(message) ^ 0x5354554e) >>> 0, 0);
    message = Buffer.concat([message, attr(ATTR.FINGERPRINT, fingerprint)]);
    message.writeUInt16BE(message.length - 20, 2);
    return message;
  }

  function errorResponse(transactionId, code, reason, extraAttrs = []) {
    const errorValue = Buffer.alloc(4 + reason.length);
    errorValue.writeUInt16BE(Math.floor(code / 100) * 256 + (code % 100), 2);
    errorValue.write(reason, 4);
    return buildMessage(
      0x0113,
      transactionId,
      [attr(ATTR.ERROR_CODE, errorValue), ...extraAttrs],
      { integrity: false },
    );
  }

  const server = createServer((socket) => {
    socket.setNoDelay(true);
    let buffer = Buffer.alloc(0);
    const allocation = {
      relayPort: 0,
      socket,
      channels: new Map(), // peerKey -> channelNumber
      channelPeers: new Map(), // channelNumber -> peerKey
    };

    function forwardToPeer(peerKey, payload) {
      const [ip, portText] = peerKey.split(':');
      const target = allocations.get(Number(portText));
      if (!target || ip !== '127.0.0.1') return;
      const myKey = `127.0.0.1:${allocation.relayPort}`;
      const channelNumber = target.channels.get(myKey);
      if (channelNumber !== undefined) {
        const header = Buffer.alloc(4);
        header.writeUInt16BE(channelNumber, 0);
        header.writeUInt16BE(payload.length, 2);
        const padded = Math.ceil(payload.length / 4) * 4;
        const frame = Buffer.alloc(4 + padded);
        header.copy(frame, 0);
        payload.copy(frame, 4);
        target.socket.write(frame);
      } else {
        // No channel bound yet: Data indication.
        const indication = buildMessage(
          0x0017,
          randomBytes(12),
          [
            attr(ATTR.XOR_PEER_ADDRESS, xorAddress('127.0.0.1', allocation.relayPort)),
            attr(ATTR.DATA, payload),
          ],
          { integrity: false },
        );
        target.socket.write(indication);
      }
    }

    function handleStun(message) {
      const type = message.readUInt16BE(0);
      const length = message.readUInt16BE(2);
      const transactionId = message.subarray(8, 20);
      const attrs = parseAttrs(message, 20, length);
      const authed = attrs.has(ATTR.USERNAME) && attrs.has(ATTR.MESSAGE_INTEGRITY);

      if (type === 0x0001) {
        // Binding request.
        socket.write(
          buildMessage(
            0x0101,
            transactionId,
            [attr(ATTR.XOR_MAPPED_ADDRESS, xorAddress('127.0.0.1', socket.remotePort))],
            { integrity: false },
          ),
        );
        return;
      }
      if (type === 0x0003) {
        // Allocate.
        if (!authed) {
          socket.write(
            errorResponse(transactionId, 401, 'Unauthorized', [
              attr(ATTR.REALM, Buffer.from(REALM)),
              attr(ATTR.NONCE, Buffer.from(randomBytes(12).toString('hex'))),
            ]),
          );
          return;
        }
        if (!allocation.relayPort) {
          allocation.relayPort = nextRelayPort++;
          allocations.set(allocation.relayPort, allocation);
        }
        const lifetime = Buffer.alloc(4);
        lifetime.writeUInt32BE(600, 0);
        socket.write(
          buildMessage(0x0103, transactionId, [
            attr(ATTR.XOR_RELAYED_ADDRESS, xorAddress('127.0.0.1', allocation.relayPort)),
            attr(ATTR.XOR_MAPPED_ADDRESS, xorAddress('127.0.0.1', socket.remotePort)),
            attr(ATTR.LIFETIME, lifetime),
          ]),
        );
        return;
      }
      if (type === 0x0004) {
        // Refresh.
        const lifetime = Buffer.alloc(4);
        lifetime.writeUInt32BE(600, 0);
        socket.write(buildMessage(0x0104, transactionId, [attr(ATTR.LIFETIME, lifetime)]));
        return;
      }
      if (type === 0x0008) {
        // CreatePermission.
        socket.write(buildMessage(0x0108, transactionId, []));
        return;
      }
      if (type === 0x0009) {
        // ChannelBind.
        const channelNumber = attrs.get(ATTR.CHANNEL_NUMBER)?.readUInt16BE(0);
        const peer = attrs.get(ATTR.XOR_PEER_ADDRESS);
        if (channelNumber !== undefined && peer) {
          const { ip, port: peerPort } = parseXorAddress(peer);
          const peerKey = `${ip}:${peerPort}`;
          allocation.channels.set(peerKey, channelNumber);
          allocation.channelPeers.set(channelNumber, peerKey);
        }
        socket.write(buildMessage(0x0109, transactionId, []));
        return;
      }
      if (type === 0x0016) {
        // Send indication.
        const peer = attrs.get(ATTR.XOR_PEER_ADDRESS);
        const data = attrs.get(ATTR.DATA);
        if (peer && data) {
          const { ip, port: peerPort } = parseXorAddress(peer);
          forwardToPeer(`${ip}:${peerPort}`, Buffer.from(data));
        }
        return;
      }
      // Unknown request: answer 400 so the client does not hang.
      if ((type & 0x0110) === 0) {
        socket.write(errorResponse(transactionId, 400, 'Bad Request'));
      }
    }

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 4) return;
        const first = buffer[0];
        if ((first & 0xc0) === 0x40) {
          // ChannelData.
          const length = buffer.readUInt16BE(2);
          const total = 4 + Math.ceil(length / 4) * 4;
          if (buffer.length < total) return;
          const channelNumber = buffer.readUInt16BE(0);
          const payload = Buffer.from(buffer.subarray(4, 4 + length));
          buffer = buffer.subarray(total);
          const peerKey = allocation.channelPeers.get(channelNumber);
          if (peerKey) forwardToPeer(peerKey, payload);
        } else {
          if (buffer.length < 20) return;
          const length = buffer.readUInt16BE(2);
          const total = 20 + length;
          if (buffer.length < total) return;
          const message = Buffer.from(buffer.subarray(0, total));
          buffer = buffer.subarray(total);
          handleStun(message);
        }
      }
    });
    socket.on('close', () => {
      if (allocation.relayPort) allocations.delete(allocation.relayPort);
    });
    socket.on('error', () => undefined);
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        port,
        iceServer: {
          urls: `turn:127.0.0.1:${port}?transport=tcp`,
          username,
          credential: password,
        },
        close: () => server.close(),
      });
    });
  });
}
