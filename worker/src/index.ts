/**
 * drop-signal: pairs two browsers by room code, then steps out (D-002).
 * Routes GET /room/:code to the Room object named by the code.
 * The code names the room; the secret never reaches this Worker (D-001).
 */

import { isValidCode } from '../../src/lib/code';
import { Room } from './room';

export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace;
  /** Preview rooms stand apart by prefix; empty in production. */
  ROOM_PREFIX?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([A-Za-z0-9]{6})$/);
    if (!match || request.method !== 'GET') {
      return new Response('not found', { status: 404 });
    }
    const code = match[1].toUpperCase();
    if (!isValidCode(code)) {
      return new Response('bad room code', { status: 400 });
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket upgrade', { status: 426 });
    }
    const id = env.ROOMS.idFromName(`${env.ROOM_PREFIX ?? ''}${code}`);
    return env.ROOMS.get(id).fetch(request);
  },
};
