import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const require = createRequire(import.meta.url);

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const appVersion = String(pkg.version ?? '');

const BUNDLE_SPECS = {
  dmg: { dir: 'dmg', exts: ['.dmg'] },
  nsis: { dir: 'nsis', exts: ['.exe'] },
  msi: { dir: 'msi', exts: ['.msi'] },
  deb: { dir: 'deb', exts: ['.deb'] },
  rpm: { dir: 'rpm', exts: ['.rpm'] },
  appimage: { dir: 'appimage', exts: ['.appimage'] },
  app: { dir: 'macos', exts: ['.app'], isDir: true }
};

function parseCliArgs(argv) {
  const args = [...argv];
  let mode = null;
  if (args[0] && ['mac', 'win', 'all'].includes(args[0])) {
    mode = args.shift();
  } else {
    mode = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'all';
  }
  return { mode, extraArgs: args };
}

function getFlagValue(args, longName, shortName) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === longName || (shortName && arg === shortName)) {
      return args[i + 1] ?? null;
    }
    if (arg.startsWith(`${longName}=`)) {
      return arg.slice(longName.length + 1);
    }
  }
  return null;
}

function hasFlag(args, longName, shortName) {
  return args.some(
    (arg) => arg === longName || (shortName && arg === shortName) || arg.startsWith(`${longName}=`)
  );
}

function resolveTauriCliEntry() {
  try {
    return require.resolve('@tauri-apps/cli/tauri.js', { paths: [rootDir] });
  } catch {
    return path.join(rootDir, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  }
}

function resolveBundleRoot(extraArgs) {
  const cargoTargetDir = process.env.CARGO_TARGET_DIR
    ? path.resolve(path.join(rootDir, 'src-tauri'), process.env.CARGO_TARGET_DIR)
    : path.join(rootDir, 'src-tauri', 'target');
  const targetTriple = getFlagValue(extraArgs, '--target', '-t');
  const isDebug = hasFlag(extraArgs, '--debug', '-d');
  const profile = isDebug ? 'debug' : 'release';

  return targetTriple
    ? path.join(cargoTargetDir, targetTriple, profile, 'bundle')
    : path.join(cargoTargetDir, profile, 'bundle');
}

function collectBundleArtifacts(bundleRoot, bundleKeys, buildStartedAt) {
  const collected = [];

  for (const key of bundleKeys) {
    const spec = BUNDLE_SPECS[key];
    if (!spec) continue;
    const subDir = path.join(bundleRoot, spec.dir);
    if (!fs.existsSync(subDir)) continue;

    const entries = fs
      .readdirSync(subDir, { withFileTypes: true })
      .filter((entry) => {
        if (spec.isDir ? !entry.isDirectory() : !entry.isFile()) return false;
        const lower = entry.name.toLowerCase();
        return spec.exts.some((ext) => lower.endsWith(ext));
      })
      .map((entry) => {
        const fullPath = path.join(subDir, entry.name);
        const stat = fs.statSync(fullPath);
        return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size, isDir: Boolean(spec.isDir) };
      });

    if (entries.length === 0) continue;

    const versionMatched = appVersion
      ? entries.filter((e) => e.name.includes(appVersion))
      : entries;
    const freshVersionMatched = versionMatched.filter((e) => e.mtimeMs >= buildStartedAt);
    const freshAny = entries.filter((e) => e.mtimeMs >= buildStartedAt);

    let chosen;
    if (freshVersionMatched.length > 0) {
      chosen = freshVersionMatched;
    } else if (versionMatched.length > 0) {
      chosen = versionMatched;
    } else if (freshAny.length > 0) {
      chosen = freshAny;
    } else {
      chosen = [entries.sort((a, b) => b.mtimeMs - a.mtimeMs)[0]];
    }

    collected.push(...chosen);
  }

  return collected;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const { mode, extraArgs } = parseCliArgs(process.argv.slice(2));
const customBundles = getFlagValue(extraArgs, '--bundles', '-b');

const tauriArgs = ['build'];
let bundleKeys;
if (customBundles) {
  bundleKeys = customBundles
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
} else if (mode === 'mac') {
  tauriArgs.push('--bundles', 'dmg');
  bundleKeys = ['dmg'];
} else if (mode === 'win') {
  tauriArgs.push('--bundles', 'nsis');
  bundleKeys = ['nsis'];
} else {
  bundleKeys = ['dmg', 'nsis', 'msi', 'deb', 'rpm', 'appimage'];
}
tauriArgs.push(...extraArgs);

const tauriCli = resolveTauriCliEntry();
const buildStartedAt = Date.now() - 2000;

console.log(`[dist] Running: tauri ${tauriArgs.join(' ')}`);
const result = spawnSync(process.execPath, [tauriCli, ...tauriArgs], {
  cwd: rootDir,
  stdio: 'inherit',
  env: process.env
});

if (result.error) {
  console.error('[dist] Failed to launch Tauri CLI:', result.error);
  process.exit(1);
}
if (typeof result.status === 'number' && result.status !== 0) {
  process.exit(result.status);
}

const bundleRoot = resolveBundleRoot(extraArgs);
const artifacts = collectBundleArtifacts(bundleRoot, bundleKeys, buildStartedAt);

if (artifacts.length === 0) {
  console.error(`[dist] No packaged installer found under: ${bundleRoot}`);
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
for (const item of artifacts) {
  const destPath = path.join(distDir, item.name);
  if (item.isDir) {
    fs.rmSync(destPath, { recursive: true, force: true });
    fs.cpSync(item.fullPath, destPath, { recursive: true, force: true });
    console.log(`[dist] Copied directory -> dist/${item.name}`);
  } else {
    fs.copyFileSync(item.fullPath, destPath);
    console.log(`[dist] Copied installer -> dist/${item.name} (${formatSize(item.size)})`);
  }
}
