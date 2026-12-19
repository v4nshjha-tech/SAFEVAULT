const TOKEN_STORAGE_KEY = 'safevault_session_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (options.rawResponse) {
    if (!res.ok) {
      let errMsg = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        if (data?.error) errMsg = data.error;
      } catch {
        // ignore parse errors
      }
      throw new Error(errMsg);
    }
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function getDocumentContentUrl(docId, { disposition = 'inline', silent = false } = {}) {
  const token = getStoredToken();
  const params = new URLSearchParams();
  params.set('disposition', disposition);
  if (silent) params.set('silent', '1');
  if (token) params.set('token', token);
  return `/api/documents/${encodeURIComponent(docId)}/content?${params.toString()}`;
}

export function getBackupDownloadUrl(backupId) {
  const token = getStoredToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  return `/api/backups/${encodeURIComponent(backupId)}/download?${params.toString()}`;
}

export function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(isoDate) {
  if (!isoDate) return 'No expiry';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
