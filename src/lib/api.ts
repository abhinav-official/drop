export interface DropMeta {
  name: string;
  size: number;
  type: string;
  createdAt?: number;
  expiresAt?: number;
}

export interface StatsResponse {
  count: number;
}

export async function uploadFile(file: File, onProgress: (pct: number) => void): Promise<{ code: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/drops');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as { code: string });
        } catch {
          reject(new Error('Upload failed'));
        }
      } else {
        reject(new Error('Upload failed'));
      }
    };
    xhr.onerror = () => reject(new Error('Upload failed'));
    xhr.send(file);
  });
}

export async function fetchMeta(code: string): Promise<DropMeta> {
  const res = await fetch(`/api/drops/${code}`);
  if (!res.ok) throw new Error('not found');
  return (await res.json()) as DropMeta;
}

export async function downloadFile(code: string): Promise<Blob> {
  const res = await fetch(`/api/drops/${code}/file`);
  if (!res.ok) throw new Error('download failed');
  return res.blob();
}

export async function fetchStats(): Promise<StatsResponse> {
  const res = await fetch('/api/stats');
  if (!res.ok) throw new Error('stats failed');
  return (await res.json()) as StatsResponse;
}