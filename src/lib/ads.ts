const DIRECT_LINK_URL = 'https://uplcm.com/4/12316611';

export type AdKind = 'send' | 'receive';

export function openAdLink(kind: AdKind): void {
  try {
    const flag = `drop:ad:${kind}`;
    if (sessionStorage.getItem(flag)) return;
    sessionStorage.setItem(flag, '1');
    window.open(DIRECT_LINK_URL, '_blank', 'noopener');
  } catch {
    // never break the transfer
  }
}