export const GITHUB_REPO_OWNER = 'shanglixiang';
export const GITHUB_REPO_NAME = 'PulseNote';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate: boolean;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  htmlUrl?: string;
  asset?: ReleaseAssetInfo | null;
  noReleasesYet?: boolean;
  error?: string;
}

export interface UpdateDownloadProgress {
  status: 'downloading' | 'completed' | 'cancelled' | 'error';
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  filePath?: string;
  error?: string;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const clean = raw.trim().replace(/^v/i, '');
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null
  };
}

/**
 * Compares two semantic version strings (e.g. 'v1.0.1' vs '1.0.0').
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  // Release beats pre-release (1.0.1 > 1.0.1-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    const aParts = pa.prerelease.split('.');
    const bParts = pb.prerelease.split('.');
    const len = Math.max(aParts.length, bParts.length);
    for (let i = 0; i < len; i += 1) {
      const aPart = aParts[i];
      const bPart = bParts[i];
      if (aPart === undefined) return -1;
      if (bPart === undefined) return 1;
      const aNum = /^\d+$/.test(aPart) ? Number(aPart) : null;
      const bNum = /^\d+$/.test(bPart) ? Number(bPart) : null;
      if (aNum !== null && bNum !== null) {
        if (aNum !== bNum) return aNum > bNum ? 1 : -1;
      } else if (aPart !== bPart) {
        return aPart > bPart ? 1 : -1;
      }
    }
    return 0;
  }
  return 0;
}

/**
 * Picks the best matching installer asset for the current OS and CPU architecture.
 */
export function selectPlatformReleaseAsset(
  assets: ReleaseAssetInfo[],
  platform: string,
  arch: string
): ReleaseAssetInfo | null {
  const valid = assets.filter((a) => !a.name.endsWith('.blockmap') && !a.name.endsWith('.yml'));

  if (platform === 'win32') {
    const exes = valid.filter((a) => a.name.toLowerCase().endsWith('.exe'));
    return (
      exes.find((a) => /setup/i.test(a.name)) ??
      exes[0] ??
      null
    );
  }

  if (platform === 'darwin') {
    const dmgs = valid.filter((a) => a.name.toLowerCase().endsWith('.dmg'));
    if (arch === 'arm64') {
      return (
        dmgs.find((a) => /arm64|aarch64|apple/i.test(a.name)) ??
        dmgs.find((a) => !/x64|intel/i.test(a.name)) ??
        dmgs[0] ??
        null
      );
    }
    return (
      dmgs.find((a) => /x64|intel|x86_64/i.test(a.name)) ??
      dmgs.find((a) => !/arm64|aarch64|apple/i.test(a.name)) ??
      null
    );
  }

  return (
    valid.find((a) => /\.AppImage$/i.test(a.name)) ??
    valid.find((a) => /\.deb$/i.test(a.name)) ??
    null
  );
}

/**
 * Applies an optional user-configured mirror prefix for GitHub release download URLs
 * (helpful in Mainland China when direct GitHub download is slow).
 */
export function applyMirrorPrefix(rawUrl: string, mirrorPrefix?: string): string {
  const prefix = (mirrorPrefix ?? '').trim();
  if (!prefix) return rawUrl;
  if (!/^https?:\/\//i.test(prefix)) return rawUrl;
  if (!rawUrl.startsWith('https://github.com/') && !rawUrl.startsWith('https://objects.githubusercontent.com/')) {
    return rawUrl;
  }
  const normalized = prefix.endsWith('/') ? prefix : `${prefix}/`;
  return `${normalized}${rawUrl}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
