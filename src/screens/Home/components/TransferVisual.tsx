import { useEffect, useRef, useState } from 'react';

/**
 * The living transfer visual. The set stands as a grid of blocks
 * that fill as bytes land; packets stream from the source node to
 * the fill frontier, rate and density tracking current speed.
 * Direction flips for download. Waiting stands as a calm searching
 * pulse from the source node, distinct from flowing. Done settles
 * to a full grid with a complete mark.
 *
 * Canvas only, one requestAnimationFrame loop, props read through a
 * ref: packet motion never touches React state, so the stats text
 * beside it stays cheap. prefers-reduced-motion stands static: the
 * filled grid, no flow, redrawn only as percent moves.
 */

export type TransferVisualPhase = 'searching' | 'flowing' | 'done';

interface TransferVisualProps {
  direction: 'upload' | 'download';
  /** 0 to 100, overall set progress. */
  percent: number;
  /** Current speed, bytes per second. Drives packet rate and pace. */
  speedBps: number;
  phase: TransferVisualPhase;
}

interface Palette {
  accent: string;
  accentSoft: string;
  accentPale: string;
  empty: string;
  nodeRing: string;
  card: string;
  onAccent: string;
}

/* Canvas cannot read var() in fillStyle, so the palette comes
   from the computed --drop-* variables once per effect run.
   light-dark() resolves there against the OS setting. */
function readPalette(): Palette {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const get = (name: string, fallback: string) => {
    probe.style.color = '';
    probe.style.color = `var(${name})`;
    return getComputedStyle(probe).color || fallback;
  };
  const palette = {
    accent: get('--drop-accent', '#E03E00'),
    accentSoft: get('--drop-accent-soft', '#F0562A'),
    accentPale: get('--drop-accent-pale', '#FFB59D'),
    empty: get('--drop-visual-empty', '#EEE9E2'),
    nodeRing: get('--drop-muted', '#6B7078'),
    card: get('--drop-card', '#FFFFFF'),
    onAccent: get('--drop-on-accent', '#FFFFFF'),
  };
  probe.remove();
  return palette;
}
const HEIGHT = 96;

interface Packet {
  /** 0 at the source node, 1 at the frontier. */
  t: number;
  /** Lane offset from the center line, -1 to 1. */
  lane: number;
  size: number;
  pace: number;
}

/** Packet pace and density from speed: log scale, calm at both ends. */
function flowShape(speedBps: number): { pace: number; density: number } {
  if (!Number.isFinite(speedBps) || speedBps <= 0) {
    return { pace: 0.12, density: 3 };
  }
  const decades = Math.log10(speedBps / 1024); // KiB/s, log10
  return {
    pace: Math.min(0.85, Math.max(0.15, 0.12 + decades * 0.16)),
    density: Math.round(Math.min(40, Math.max(4, 2 + decades * 9))),
  };
}

export function TransferVisual({
  direction,
  percent,
  speedBps,
  phase,
}: TransferVisualProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ direction, percent, speedBps, phase });
  propsRef.current = { direction, percent, speedBps, phase };
  const [reduced, setReduced] = useState(false);
  const [scheme, setScheme] = useState(0);

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => setScheme((n) => n + 1);
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const palette = readPalette();
    if (!ctx) return;

    let width = canvas.clientWidth || 320;
    let raf = 0;
    let last = performance.now();
    let shown = reduced || propsRef.current.phase === 'done' ? propsRef.current.percent : 0;
    let packets: Packet[] = [];
    let spawnDebt = 0;
    const started = performance.now();

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth || 320;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(HEIGHT * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const draw = (now: number) => {
      const { direction: dir, percent: target, speedBps: speed, phase: ph } =
        propsRef.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      // Ease the shown percent toward the true one: blocks fill
      // smooth between the four-a-second stats ticks.
      const goal = ph === 'done' ? 100 : Math.min(100, Math.max(0, target));
      shown += (goal - shown) * Math.min(1, dt * 6);
      if (Math.abs(goal - shown) < 0.05) shown = goal;

      ctx.clearRect(0, 0, width, HEIGHT);
      const pad = 26;
      const fieldX = pad;
      const fieldW = Math.max(60, width - pad * 2);
      const cell = 9;
      const gap = 3;
      const cols = Math.max(8, Math.floor((fieldW + gap) / (cell + gap)));
      const rows = 5;
      const gridW = cols * cell + (cols - 1) * gap;
      const gridX = fieldX + (fieldW - gridW) / 2;
      const gridH = rows * cell + (rows - 1) * gap;
      const gridY = (HEIGHT - gridH) / 2;
      const total = cols * rows;
      const filled = Math.round((shown / 100) * total);

      // Blocks fill in reading order from the source side.
      for (let i = 0; i < total; i++) {
        const order = dir === 'upload' ? i : total - 1 - i;
        const col = order % cols;
        const row = Math.floor(order / cols);
        const x = gridX + col * (cell + gap);
        const y = gridY + row * (cell + gap);
        if (i < filled) {
          // Slight per-block tone shift: the set reads as many
          // pieces, not one flat bar.
          const tone = ((i * 37) % 5) / 5;
          ctx.fillStyle = tone > 0.7 ? palette.accentSoft : palette.accent;
          ctx.globalAlpha = 0.82 + tone * 0.18;
        } else if (i === filled && ph === 'flowing') {
          const pulse = reduced ? 0.7 : 0.55 + 0.35 * Math.sin(now / 160);
          ctx.fillStyle = palette.accentPale;
          ctx.globalAlpha = pulse;
        } else {
          ctx.fillStyle = palette.empty;
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.roundRect(x, y, cell, cell, 2.5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Nodes: source on the side bytes leave, receiver opposite.
      const sourceX = dir === 'upload' ? 13 : width - 13;
      const destX = dir === 'upload' ? width - 13 : 13;
      const midY = HEIGHT / 2;
      const frontierX =
        dir === 'upload'
          ? gridX + (shown / 100) * gridW
          : gridX + gridW - (shown / 100) * gridW;

      if (ph === 'searching' && !reduced) {
        // Calm searching pulse: rings leave the source node and
        // fade, nothing flows yet.
        for (let ring = 0; ring < 3; ring++) {
          const t = ((now - started) / 2400 + ring / 3) % 1;
          const radius = 8 + t * Math.max(30, fieldW * 0.42);
          ctx.strokeStyle = palette.accent;
          ctx.globalAlpha = 0.62 * (1 - t);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sourceX, midY, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (ph === 'flowing' && !reduced) {
        const { pace, density } = flowShape(speed);
        spawnDebt += dt * density * pace * 2.2;
        while (spawnDebt >= 1 && packets.length < 64) {
          spawnDebt -= 1;
          packets.push({
            t: 0,
            lane: (Math.random() * 2 - 1) * 0.85,
            size: 2 + Math.random() * 2.4,
            pace: 0.8 + Math.random() * 0.45,
          });
        }
        packets = packets.filter((packet) => packet.t < 1);
        for (const packet of packets) {
          packet.t += dt * pace * packet.pace;
          const x = sourceX + (frontierX - sourceX) * packet.t;
          const bow = Math.sin(packet.t * Math.PI) * packet.lane * (gridH / 2);
          const y = midY + bow;
          ctx.fillStyle = packet.size > 3.4 ? palette.accentSoft : palette.accent;
          ctx.globalAlpha = 0.35 + 0.65 * Math.sin(Math.min(1, packet.t) * Math.PI);
          ctx.beginPath();
          ctx.arc(x, y, packet.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else {
        packets = [];
        spawnDebt = 0;
      }

      const drawNode = (x: number, filledNode: boolean) => {
        ctx.beginPath();
        ctx.arc(x, midY, 7, 0, Math.PI * 2);
        ctx.fillStyle = filledNode ? palette.accent : palette.card;
        ctx.fill();
        ctx.strokeStyle = filledNode ? palette.accent : palette.nodeRing;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, midY, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = filledNode ? palette.onAccent : palette.accent;
        ctx.fill();
      };
      drawNode(sourceX, ph !== 'searching');
      drawNode(destX, ph === 'done');

      if (ph === 'done') {
        // Complete mark settles over the full grid.
        const cx = width / 2;
        ctx.beginPath();
        ctx.arc(cx, midY, 15, 0, Math.PI * 2);
        ctx.fillStyle = palette.card;
        ctx.fill();
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 6.5, midY + 0.5);
        ctx.lineTo(cx - 2, midY + 5);
        ctx.lineTo(cx + 7, midY - 5.5);
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      if (!reduced && ph !== 'done') {
        raf = requestAnimationFrame(draw);
      } else if (!reduced && Math.abs(goal - shown) > 0.05) {
        raf = requestAnimationFrame(draw);
      }
    };

    // Resizing a canvas clears it. Full motion redraws next frame;
    // reduced motion and done hold no loop, so redraw at once.
    const observer = new ResizeObserver(() => {
      resize();
      if (reduced || propsRef.current.phase === 'done') {
        draw(performance.now());
      }
    });
    observer.observe(canvas);
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
    // Percent and speed ride the ref; the loop restarts only where
    // the phase or motion setting changes shape. Reduced motion
    // holds no loop, so percent joins the deps there and each tick
    // draws one static frame.
  }, [phase, reduced, scheme, reduced ? percent : 0]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="transfer-visual"
      data-phase={phase}
      data-motion={reduced ? 'reduced' : 'full'}
      role="img"
      aria-label={
        phase === 'done'
          ? 'Transfer complete'
          : phase === 'searching'
            ? 'Waiting for the connection'
            : `Transferring, ${Math.round(percent)} percent`
      }
      style={{ width: '100%', height: HEIGHT, display: 'block' }}
    />
  );
}
