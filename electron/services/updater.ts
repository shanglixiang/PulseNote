import fs from 'fs';
import path from 'path';
import { app, shell } from 'electron';
import {
  applyMirrorPrefix,
  compareSemver,
  GITHUB_LATEST_RELEASE_API,
  GITHUB_RELEASES_URL,
  ReleaseAssetInfo,
  selectPlatformReleaseAsset,
  UpdateCheckResult,
  UpdateDownloadProgress
} from '../../src/shared/semver';

let activeDownloadController: AbortController | null = null;
let activeTempFilePath: string | null = null;

function updatesDir(): string {
  const dir = path.join(app.getPath('userData'), 'updates');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export async function checkForGitHubUpdates(
  currentVersion: string,
  _mirrorPrefix?: string
): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `PulseNote-Desktop/${currentVersion}`
      },
      signal: controller.signal
    });

    if (res.status === 404) {
      return {
        ok: true,
        currentVersion,
        hasUpdate: false,
        noReleasesYet: true,
        htmlUrl: GITHUB_RELEASES_URL
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        currentVersion,
        hasUpdate: false,
        htmlUrl: GITHUB_RELEASES_URL,
        error: `GitHub 返回状态码 ${res.status}（可能是网络受限或触发频率限制）`
      };
    }

    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      html_url?: string;
      assets?: Array<{
        name?: string;
        browser_download_url?: string;
        size?: number;
      }>;
    };

    const latestVersion = String(data.tag_name ?? '').replace(/^v/i, '').trim();
    if (!latestVersion) {
      return {
        ok: false,
        currentVersion,
        hasUpdate: false,
        htmlUrl: data.html_url || GITHUB_RELEASES_URL,
        error: '无法解析远端版本号'
      };
    }

    const assets: ReleaseAssetInfo[] = (Array.isArray(data.assets) ? data.assets : [])
      .filter((a) => Boolean(a?.name && a?.browser_download_url))
      .map((a) => ({
        name: String(a.name),
        downloadUrl: String(a.browser_download_url),
        size: Number(a.size ?? 0)
      }));

    const matchedAsset = selectPlatformReleaseAsset(assets, process.platform, process.arch);
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

    return {
      ok: true,
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseName: data.name || `v${latestVersion}`,
      releaseNotes: data.body || '',
      publishedAt: data.published_at || '',
      htmlUrl: data.html_url || GITHUB_RELEASES_URL,
      asset: matchedAsset
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      currentVersion,
      hasUpdate: false,
      htmlUrl: GITHUB_RELEASES_URL,
      error: isAbort
        ? '检查更新超时，请检查网络连接（或前往 GitHub Release 页面手动查看）'
        : `检查更新失败：${err instanceof Error ? err.message : String(err)}`
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function downloadReleaseAsset(
  asset: ReleaseAssetInfo,
  mirrorPrefix: string | undefined,
  onProgress: (progress: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }> {
  // Abort any previous ongoing download
  if (activeDownloadController) {
    activeDownloadController.abort();
    activeDownloadController = null;
  }

  const safeName = path.basename(asset.name);
  const targetDir = updatesDir();
  const finalPath = path.join(targetDir, safeName);
  const partPath = `${finalPath}.part`;

  const controller = new AbortController();
  activeDownloadController = controller;
  activeTempFilePath = partPath;

  const downloadUrl = applyMirrorPrefix(asset.downloadUrl, mirrorPrefix);

  try {
    if (fs.existsSync(partPath)) {
      fs.unlinkSync(partPath);
    }

    const res = await fetch(downloadUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': `PulseNote-Desktop/${app.getVersion()}`
      },
      signal: controller.signal
    });

    if (!res.ok || !res.body) {
      const msg = `下载失败（HTTP ${res.status}）`;
      onProgress({ status: 'error', percent: 0, transferredBytes: 0, totalBytes: asset.size || 0, error: msg });
      return { ok: false, error: msg };
    }

    const headerLen = Number(res.headers.get('content-length') ?? 0);
    const totalBytes = headerLen > 0 ? headerLen : asset.size || 0;
    const outStream = fs.createWriteStream(partPath);
    const reader = res.body.getReader();

    let transferredBytes = 0;
    let lastEmit = 0;

    onProgress({
      status: 'downloading',
      percent: 0,
      transferredBytes: 0,
      totalBytes
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        transferredBytes += value.byteLength;
        if (!outStream.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => outStream.once('drain', resolve));
        }
        const now = Date.now();
        if (now - lastEmit >= 120) {
          lastEmit = now;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((transferredBytes / totalBytes) * 100)) : 0;
          onProgress({
            status: 'downloading',
            percent,
            transferredBytes,
            totalBytes
          });
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      outStream.on('error', reject);
      outStream.end(() => resolve());
    });

    if (fs.existsSync(finalPath)) {
      fs.unlinkSync(finalPath);
    }
    fs.renameSync(partPath, finalPath);
    activeTempFilePath = null;
    activeDownloadController = null;

    onProgress({
      status: 'completed',
      percent: 100,
      transferredBytes,
      totalBytes: totalBytes || transferredBytes,
      filePath: finalPath
    });

    return { ok: true, filePath: finalPath };
  } catch (err) {
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      // ignore cleanup error
    }
    activeTempFilePath = null;
    activeDownloadController = null;

    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      onProgress({
        status: 'cancelled',
        percent: 0,
        transferredBytes: 0,
        totalBytes: asset.size || 0
      });
      return { ok: false, cancelled: true };
    }

    const msg = `下载出错：${err instanceof Error ? err.message : String(err)}`;
    onProgress({
      status: 'error',
      percent: 0,
      transferredBytes: 0,
      totalBytes: asset.size || 0,
      error: msg
    });
    return { ok: false, error: msg };
  }
}

export function cancelUpdateDownload(): void {
  if (activeDownloadController) {
    activeDownloadController.abort();
    activeDownloadController = null;
  }
  if (activeTempFilePath && fs.existsSync(activeTempFilePath)) {
    try {
      fs.unlinkSync(activeTempFilePath);
    } catch {
      // ignore
    }
  }
  activeTempFilePath = null;
}

export async function installDownloadedUpdate(
  filePath: string,
  quitForWindowsInstaller: () => void
): Promise<{ ok: boolean; error?: string }> {
  try {
    const resolved = path.resolve(filePath);
    const allowedRoot = path.resolve(updatesDir());
    if (!resolved.startsWith(allowedRoot + path.sep) || !fs.existsSync(resolved)) {
      return { ok: false, error: '找不到已下载的安装包，请重新下载' };
    }

    const errMsg = await shell.openPath(resolved);
    if (errMsg) {
      return { ok: false, error: `打开安装包失败：${errMsg}` };
    }

    // On Windows, NSIS needs the current Electron process closed to replace exe files cleanly
    if (process.platform === 'win32' && resolved.toLowerCase().endsWith('.exe')) {
      setTimeout(() => {
        quitForWindowsInstaller();
      }, 450);
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
