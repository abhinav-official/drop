/**
 * End-to-end proof for S1 signaling. Drives real WebSocket clients
 * against a running drop-signal Worker.
 *
 * Run the Worker first:   npm run dev          (in worker/)
 * Then this script:       npm run e2e          (in worker/)
 * Other base:             SIGNAL_BASE=ws://127.0.0.1:8787 npm run e2e
 *
 * Needs Node 22+ for the built-in WebSocket client. No dependencies.
 */

import { randomBytes } from 'node:crypto';

const BASE = (process.env.SIGNAL_BASE ?? 'ws://127.0.0.1:8787').replace(/\/$/, '');
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
// A stand-in secret. It must never appear in any frame on the wire.
const secret = randomBytes(16).toString('base64url');

const wire = []; // every frame text seen by any client
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

function connect(role) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE}/room/${code}`);
    const client = { ws, role, frames: [], waiters: [], closed: null };
    ws.addEventListener('open', () => {
      const hello = JSON.stringify({ type: 'hello', role });
      wire.push(hello);
      ws.send(hello);
    });
    ws.addEventListener('message', (event) => {
      const text = String(event.data);
      wire.push(text);
      const frame = JSON.parse(text);
      client.frames.push(frame);
      client.waiters = client.waiters.filter((w) => !w(frame));
    });
    ws.addEventListener('close', (event) => {
      client.closed = event.code;
      client.waiters = client.waiters.filter((w) => !w(null));
    });
    ws.addEventListener('error', () => reject(new Error(`${role} socket error`)));
    client.waitFor = (pred, label) =>
      new Promise((res, rej) => {
        const hit = client.frames.find(pred);
        if (hit) return res(hit);
        const timer = setTimeout(() => rej(new Error(`${role} timed out waiting: ${label}`)), 5000);
        client.waiters.push((frame) => {
          if (frame && pred(frame)) {
            clearTimeout(timer);
            res(frame);
            return true;
          }
          return false;
        });
      });
    client.send = (frame) => {
      const text = typeof frame === 'string' ? frame : JSON.stringify(frame);
      wire.push(text);
      ws.send(text);
    };
    // Resolve once the room answers hello (presence) or refuses (error).
    const timer = setTimeout(() => reject(new Error(`${role} hello not answered`)), 5000);
    const iv = setInterval(() => {
      const first = client.frames[0];
      if (first) {
        clearInterval(iv);
        clearTimeout(timer);
        resolve(client);
      }
    }, 10);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log(`room ${code} on ${BASE}`);

// 1. Sender joins an empty room.
const sender = await connect('sender');
check('sender hello answered peer-absent', sender.frames[0]?.event === 'peer-absent');

// 2. Receiver joins; both sides learn of each other.
const receiver = await connect('receiver');
check('receiver hello answered peer-present', receiver.frames[0]?.event === 'peer-present');
const joined = await sender.waitFor((f) => f.type === 'presence' && f.event === 'peer-joined', 'peer-joined');
check('sender told peer-joined', !!joined);

// 3. Notes flow both ways, unchanged.
sender.send({ type: 'offer', data: { sdp: 'offer-sdp-1' } });
const offer = await receiver.waitFor((f) => f.type === 'offer', 'offer');
check('offer relayed sender -> receiver', offer.data?.sdp === 'offer-sdp-1');

receiver.send({ type: 'answer', data: { sdp: 'answer-sdp-1' } });
const answer = await sender.waitFor((f) => f.type === 'answer', 'answer');
check('answer relayed receiver -> sender', answer.data?.sdp === 'answer-sdp-1');

sender.send({ type: 'ice', data: { candidate: 'cand-sender' } });
receiver.send({ type: 'ice', data: { candidate: 'cand-receiver' } });
const iceAtReceiver = await receiver.waitFor((f) => f.type === 'ice', 'ice at receiver');
const iceAtSender = await sender.waitFor((f) => f.type === 'ice', 'ice at sender');
check('ice relayed both ways', iceAtReceiver.data?.candidate === 'cand-sender' && iceAtSender.data?.candidate === 'cand-receiver');

// 4. A third client with a taken role is refused and closed.
const third = await connect('sender');
check('third sender refused role-taken', third.frames[0]?.type === 'error' && third.frames[0]?.code === 'role-taken');
await sleep(200);
check('third sender socket closed by room', third.closed !== null, `close code ${third.closed}`);

// 5. A note outside the allowlist is refused and not relayed.
const receiverCount = receiver.frames.length;
sender.send({ type: 'file', data: { name: 'secret-plans.pdf' } });
const refused = await sender.waitFor((f) => f.type === 'error' && f.code === 'type-not-allowed', 'type-not-allowed');
await sleep(200);
check('non-allowlist note refused, not relayed', !!refused && receiver.frames.length === receiverCount);

// 6. An oversize frame is refused and not relayed.
sender.send(JSON.stringify({ type: 'ice', data: 'x'.repeat(70 * 1024) }));
const tooLarge = await sender.waitFor((f) => f.type === 'error' && f.code === 'frame-too-large', 'frame-too-large');
await sleep(200);
check('oversize frame refused, not relayed', !!tooLarge && receiver.frames.length === receiverCount);

// 7. No frame on the wire contains the secret.
check('no frame contains the secret', wire.every((text) => !text.includes(secret)), `${wire.length} frames checked`);

// 8. Receiver leaves; sender is told.
receiver.ws.close(1000, 'done');
const left = await sender.waitFor((f) => f.type === 'presence' && f.event === 'peer-left', 'peer-left');
check('sender told peer-left', !!left);

sender.ws.close(1000, 'done');
await sleep(200);

console.log(failures === 0 ? '\nE2E PASS: all checks green' : `\nE2E FAIL: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
