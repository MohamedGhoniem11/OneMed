import { adminJson, adminAuditCsv } from './client';

export type AdminRequest = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

export function adminApi<T>(path: string, request: AdminRequest = {}): Promise<T> {
  return adminJson<T>(path, request);
}

export async function downloadAdminAudit(path: string, signal?: AbortSignal): Promise<{ blob: Blob; nextCursor: string | null }> {
  const response = await adminAuditCsv(path, signal);
  return { blob: await response.blob(), nextCursor: response.headers.get('X-Next-Cursor') };
}
