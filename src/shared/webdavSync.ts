import { mergeSnapshots } from './merge';
import { normalizeWorkspaceSnapshot, WorkspaceSnapshot } from './types';

export interface DavResponse {
  status: number;
  body: string;
  etag?: string | null;
}

/** Performs a request against the remote `workspace.json` (GET / PUT only). */
export type DavFileRequester = (
  method: 'GET' | 'PUT',
  extraHeaders: Record<string, string>,
  body?: string
) => Promise<DavResponse>;

export type SnapshotSyncResult =
  | { ok: true; merged: WorkspaceSnapshot; attempts: number; usedConditionalWrite: boolean }
  | { ok: false; status?: number; conflict?: boolean; message?: string; attempts: number };

/** Strong ETags only — `If-Match` requires strong comparison per RFC 9110. */
export function isUsableEtag(etag: string | null | undefined): etag is string {
  if (!etag) return false;
  const t = etag.trim();
  return t.length > 0 && !/^W\//i.test(t);
}

/**
 * Pull → merge → conditional push loop for the remote WebDAV `workspace.json`.
 *
 * - When the server returns a strong ETag, the PUT carries `If-Match` so a concurrent write from
 *   another device yields `412 Precondition Failed` instead of silently overwriting it; we then
 *   re-pull, re-merge, and retry.
 * - When the remote file does not exist yet, the PUT carries `If-None-Match: *`.
 * - If a server keeps answering 412 although the remote ETag did not change (i.e. it does not
 *   implement conditional requests correctly), we fall back to a plain PUT so sync never gets stuck.
 */
export async function syncSnapshotWithRemote(
  local: WorkspaceSnapshot,
  request: DavFileRequester,
  maxAttempts = 4
): Promise<SnapshotSyncResult> {
  let conditionalSupported = true;
  let lastPreconditionTag: string | null | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const getRes = await request('GET', {});
    let merged: WorkspaceSnapshot = local;
    let remoteExists = false;

    if (getRes.status === 200 && getRes.body.trim()) {
      remoteExists = true;
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(getRes.body);
      } catch {
        return {
          ok: false,
          status: getRes.status,
          attempts: attempt,
          message:
            '云端 workspace.json 内容已损坏（非合法 JSON），为保护数据已暂停同步。请在网盘中检查或删除该文件后重试。'
        };
      }
      const parsed = normalizeWorkspaceSnapshot(parsedJson);
      if (parsed) merged = mergeSnapshots(local, parsed);
    } else if (getRes.status === 200 || getRes.status === 404) {
      remoteExists = getRes.status === 200;
    } else {
      return { ok: false, status: getRes.status, attempts: attempt };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' };
    let conditionTag: string | null = null;
    if (conditionalSupported) {
      if (remoteExists && isUsableEtag(getRes.etag)) {
        conditionTag = getRes.etag.trim();
        headers['If-Match'] = conditionTag;
      } else if (!remoteExists) {
        conditionTag = '*';
        headers['If-None-Match'] = '*';
      }
    }

    const putRes = await request('PUT', headers, JSON.stringify(merged, null, 2));
    if ([200, 201, 204].includes(putRes.status)) {
      return { ok: true, merged, attempts: attempt, usedConditionalWrite: conditionTag !== null };
    }

    if (putRes.status === 412 && conditionTag !== null) {
      // Same precondition rejected twice in a row → server mishandles conditional requests.
      if (lastPreconditionTag === conditionTag) {
        conditionalSupported = false;
      }
      lastPreconditionTag = conditionTag;
      continue;
    }

    return { ok: false, status: putRes.status, attempts: attempt };
  }

  return {
    ok: false,
    conflict: true,
    attempts: maxAttempts,
    message: '云端数据在同步期间被其他设备频繁修改，本次未写入以避免覆盖，请稍后重试。'
  };
}
