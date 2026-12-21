/* Brand and small icons. Colors ride the --drop-* variables so
   light and dark stay in step; SVG presentation attributes cannot
   hold var(), so fills and strokes go through style. */

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" style={{ fill: 'var(--drop-accent)' }} />
      <path d="M32 14 C32 14 20 30 20 40 A12 12 0 0 0 44 40 C44 30 32 14 32 14 Z" style={{ fill: 'var(--drop-on-accent)' }} />
    </svg>
  );
}

export function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M12 4v10" style={{ stroke: 'var(--drop-accent)' }} strokeWidth="2" strokeLinecap="round" />
      <path d="M8 8l4-4 4 4" style={{ stroke: 'var(--drop-accent)' }} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" style={{ stroke: 'var(--drop-accent)' }} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function FileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" style={{ stroke: 'var(--drop-muted)' }} strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 2v6h6" style={{ stroke: 'var(--drop-muted)' }} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" style={{ fill: 'color-mix(in srgb, var(--drop-accent) 12%, transparent)' }} />
      <path d="M7 12.5l3.5 3.5L17 9" style={{ stroke: 'var(--drop-accent)' }} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function ClockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" style={{ stroke: 'var(--drop-muted)' }} strokeWidth="1.5" />
      <path d="M12 7v5l3 2" style={{ stroke: 'var(--drop-muted)' }} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <rect x="4" y="10" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
