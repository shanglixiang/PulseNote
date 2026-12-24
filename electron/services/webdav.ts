import { AppSettings, WorkspaceSnapshot, normalizeWorkspaceSnapshot } from '../../src/shared/types';
import { mergeSnapshots } from '../../src/shared/merge';

function authHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

function buildRemotePaths(settings: AppSettings): {
  baseUrl: string;
  folderSegments: string[];
  folderUrl: string;
  fileUrl: string;
} {
  let baseUrl = settings.webDAVServerURL.trim();
  if (!baseUrl) {
    throw new Error('请先填写 WebDAV 服务器地址（坚果云默认 https://dav.jianguoyun.com/dav/）');
  }
  if (!baseUrl.endsWith('/')) baseUrl += '/';

  const folderSegments = (settings.webDAVRemoteFolder || 'PulseNote')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  let folderUrl = baseUrl;
  for (const seg of folderSegments) {
    folderUrl += `${encodeURIComponent(seg)}/`;
  }
  const fileUrl = `${folderUrl}workspace.json`;
  return { baseUrl, folderSegments, folderUrl, fileUrl };
}

function friendlyHttpError(status: number, url: string): string {
  if (status === 401 || status === 403) {
    return '认证失败（401/403）：请检查账号与密码。若使用坚果云，请在坚果云网页版「安全选项 → 第三方应用管理」生成专用应用密码，切勿直接使用登录密码。';
  }
  if (status === 404) {
    return `远端路径不存在（404）：${url}`;
  }
  if (status === 507) {
    return '云端存储空间不足（507）';
  }
  return `WebDAV 请求失败（HTTP ${status}）`;
}

async function ensureRemoteFolder(
  baseUrl: string,
  folderSegments: string[],
  headers: Record<string, string>
): Promise<void> {
  let current = baseUrl;
  for (const seg of folderSegments) {
    current += `${encodeURIComponent(seg)}/`;
    const check = await fetch(current, {
      method: 'PROPFIND',
      headers: { ...headers, Depth: '0' }
    });
    if (check.status === 207 || check.status === 200 || check.status === 204) {
      continue;
    }
    if (check.status === 404 || check.status === 409) {
      const mk = await fetch(current, { method: 'MKCOL', headers });
      if (![200, 201, 204, 405].includes(mk.status)) {
        throw new Error(`创建远端目录失败：${friendlyHttpError(mk.status, current)}`);
      }
    } else {
      throw new Error(friendlyHttpError(check.status, current));
    }
  }
}

export async function testWebDAVConnection(settings: AppSettings): Promise<{ ok: boolean; message: string }> {
  try {
    if (!settings.webDAVUsername.trim() || !settings.webDAVPassword.trim()) {
      return { ok: false, message: '请先填写 WebDAV 用户名和应用密码' };
    }
    const { baseUrl, folderSegments, folderUrl } = buildRemotePaths(settings);
    const headers = {
      Authorization: authHeader(settings.webDAVUsername.trim(), settings.webDAVPassword),
      'User-Agent': 'PulseNote-Desktop/1.0'
    };

    const res = await fetch(baseUrl, {
      method: 'PROPFIND',
      headers: { ...headers, Depth: '0' }
    });

    if (![200, 204, 207].includes(res.status)) {
      return { ok: false, message: friendlyHttpError(res.status, baseUrl) };
    }

    await ensureRemoteFolder(baseUrl, folderSegments, headers);
    return { ok: true, message: `连接成功！远端目录已就绪：${folderUrl}` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : `网络请求异常：${String(err)}`
    };
  }
}

export async function syncWithWebDAV(
  localSnapshot: WorkspaceSnapshot,
  settings: AppSettings
): Promise<{ ok: boolean; merged?: WorkspaceSnapshot; message: string }> {
  try {
    if (!settings.webDAVUsername.trim() || !settings.webDAVPassword.trim()) {
      return { ok: false, message: '请先配置 WebDAV 账号与应用密码' };
    }
    const { baseUrl, folderSegments, fileUrl } = buildRemotePaths(settings);
    const headers = {
      Authorization: authHeader(settings.webDAVUsername.trim(), settings.webDAVPassword),
      'User-Agent': 'PulseNote-Desktop/1.0'
    };

    await ensureRemoteFolder(baseUrl, folderSegments, headers);

    const getRes = await fetch(fileUrl, { method: 'GET', headers });
    let merged: WorkspaceSnapshot = localSnapshot;

    if (getRes.status === 200) {
      const text = await getRes.text();
      if (text.trim()) {
        const parsed = normalizeWorkspaceSnapshot(JSON.parse(text));
        if (parsed) {
          merged = mergeSnapshots(localSnapshot, parsed);
        }
      }
    } else if (getRes.status !== 404) {
      return { ok: false, message: friendlyHttpError(getRes.status, fileUrl) };
    }

    const putRes = await fetch(fileUrl, {
      method: 'PUT',
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(merged, null, 2)
    });

    if (![200, 201, 204].includes(putRes.status)) {
      return { ok: false, message: friendlyHttpError(putRes.status, fileUrl) };
    }

    const activeTodos = merged.todos.filter((t) => !t.isDeleted).length;
    const activeNotes = merged.notes.filter((n) => !n.isDeleted).length;
    return {
      ok: true,
      merged,
      message: `同步成功（${activeTodos} 条待办 · ${activeNotes} 篇记录）`
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : `同步异常：${String(err)}`
    };
  }
}
