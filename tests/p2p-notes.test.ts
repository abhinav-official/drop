import { describe, it, expect } from 'vitest';
import { MAX_FRAME_BYTES, checkClientFrame } from '../src/p2p/signaling/types';

describe('note validation', () => {
  it('accepts hello with a role', () => {
    expect(checkClientFrame('{"type":"hello","role":"sender"}')).toEqual({
      ok: true,
      frame: { type: 'hello', role: 'sender' },
    });
    expect(checkClientFrame('{"type":"hello","role":"receiver"}').ok).toBe(true);
  });

  it('refuses hello without a valid role', () => {
    expect(checkClientFrame('{"type":"hello"}')).toMatchObject({ ok: false, code: 'bad-frame' });
    expect(checkClientFrame('{"type":"hello","role":"admin"}')).toMatchObject({
      ok: false,
      code: 'bad-frame',
    });
  });

  it('accepts allowlisted notes', () => {
    for (const type of ['offer', 'answer', 'ice', 'bye']) {
      const check = checkClientFrame(JSON.stringify({ type, data: { sdp: 'x' } }));
      expect(check.ok).toBe(true);
    }
  });

  it('refuses notes outside the allowlist', () => {
    for (const type of ['file', 'chunk', 'secret', 'presence', 'error', '']) {
      expect(checkClientFrame(JSON.stringify({ type }))).toMatchObject({
        ok: false,
        code: 'type-not-allowed',
      });
    }
  });

  it('refuses malformed frames', () => {
    expect(checkClientFrame('not json')).toMatchObject({ ok: false, code: 'bad-frame' });
    expect(checkClientFrame('[1,2]')).toMatchObject({ ok: false, code: 'bad-frame' });
    expect(checkClientFrame('"offer"')).toMatchObject({ ok: false, code: 'bad-frame' });
    expect(checkClientFrame('{}')).toMatchObject({ ok: false, code: 'type-not-allowed' });
  });

  it('enforces the 64 KB cap', () => {
    const atCap = JSON.stringify({ type: 'ice', data: 'x'.repeat(MAX_FRAME_BYTES - 64) });
    expect(new TextEncoder().encode(atCap).length).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    expect(checkClientFrame(atCap).ok).toBe(true);
    const overCap = JSON.stringify({ type: 'ice', data: 'x'.repeat(MAX_FRAME_BYTES) });
    expect(checkClientFrame(overCap)).toMatchObject({ ok: false, code: 'frame-too-large' });
  });
});
