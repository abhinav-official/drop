/**
 * Runtime config from the build environment. No secrets stand here:
 * the P2P secret is made per send, on the device (D-001).
 *
 * VITE_SIGNAL_URL is the WebSocket base of the drop-signal Worker,
 * for example wss://signal.drop.zcurv.com. The local-dev default
 * matches `cd worker && npm run dev`. Production values stand in
 * the S6 plan, config section, for S8 to set.
 */

const LOCAL_SIGNAL_URL = 'ws://127.0.0.1:8787';

export function signalUrl(): string {
  const fromEnv = import.meta.env.VITE_SIGNAL_URL as string | undefined;
  const value = fromEnv?.trim();
  return value ? value.replace(/\/$/, '') : LOCAL_SIGNAL_URL;
}
