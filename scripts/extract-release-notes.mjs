#!/usr/bin/env node
/**
 * Extracts structured release notes for a version tag (e.g. `v1.8.0`) from CHANGELOG.md,
 * with automatic fallback to the annotated Git tag message or `git log` commits since the previous tag.
 *
 * Usage:
 *   node scripts/extract-release-notes.mjs <tag> [outputFile]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const REPO_URL = 'https://github.com/shanglixiang/PulseNote';

export function normalizeVersion(tagOrVersion) {
  return String(tagOrVersion || '').trim().replace(/^refs\/tags\//, '').replace(/^v/i, '');
}

/**
 * Extracts the markdown body under `## [X.Y.Z]` (or `## [vX.Y.Z]` / `## X.Y.Z`) from CHANGELOG.md.
 */
export function extractSectionFromChangelog(changelogText, tagOrVersion) {
  const ver = normalizeVersion(tagOrVersion);
  if (!ver || !changelogText) return null;

  const lines = changelogText.replace(/\r\n/g, '\n').split('\n');
  const escaped = ver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(?:\\s|$|\\s*-)`, 'i');

  let startIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (headingRe.test(lines[i].trim())) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx === -1) return null;

  let endIdx = lines.length;
  for (let i = startIdx; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i].trim())) {
      endIdx = i;
      break;
    }
  }

  let body = lines.slice(startIdx, endIdx).join('\n').trim();
  // Strip trailing horizontal separator `---` between changelog entries
  body = body.replace(/(?:\n|^)---\s*$/, '').trim();
  return body || null;
}

function safeGit(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function findPreviousTag(currentTag) {
  const tagsRaw = safeGit(['tag', '--list', 'v*', '--sort=-v:refname']);
  if (!tagsRaw) return null;
  const tags = tagsRaw
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);
  const idx = tags.indexOf(currentTag);
  if (idx >= 0 && idx + 1 < tags.length) {
    return tags[idx + 1];
  }
  // If currentTag isn't in the sorted list yet, pick the latest existing tag != currentTag
  return tags.find((t) => t !== currentTag) ?? null;
}

function buildFallbackNotes(tag, prevTag) {
  // Fallback 1: annotated git tag message if it carries real release notes beyond "Release vX.Y.Z"
  const tagMsg = safeGit(['tag', '-l', '--format=%(contents)', tag]);
  const cleanedTagMsg = tagMsg.trim();
  if (cleanedTagMsg && !/^release\s+v?[\d.]+$/i.test(cleanedTagMsg)) {
    return cleanedTagMsg;
  }

  // Fallback 2: commit list between previous tag and current tag
  const range = prevTag ? `${prevTag}..${tag}` : `${tag}`;
  const commits = safeGit(['log', range, '--no-merges', '--pretty=format:- %s (`%h`)', '-n', '30']);
  if (commits) {
    return `### 更新内容\n\n${commits}`;
  }

  return `发布 **轻笺 PulseNote ${tag}**。`;
}

export function generateReleaseNotes(tagInput, options = {}) {
  const rawTag = String(tagInput || '').trim().replace(/^refs\/tags\//, '');
  const tag = rawTag.startsWith('v') ? rawTag : `v${rawTag}`;
  const changelogPath = options.changelogPath ?? path.join(ROOT_DIR, 'CHANGELOG.md');
  const prevTag = options.prevTag !== undefined ? options.prevTag : findPreviousTag(tag);

  let body = null;
  if (fs.existsSync(changelogPath)) {
    const content = fs.readFileSync(changelogPath, 'utf8');
    body = extractSectionFromChangelog(content, tag);
  }
  if (!body) {
    body = buildFallbackNotes(tag, prevTag);
  }

  const compareLine = prevTag
    ? `\n\n---\n\n**完整代码对比**：[${prevTag}...${tag}](${REPO_URL}/compare/${prevTag}...${tag})`
    : '';

  return `${body.trim()}${compareLine}\n`;
}

// CLI entry
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const tagArg = process.argv[2] || process.env.GITHUB_REF_NAME || '';
  if (!tagArg) {
    console.error('Usage: node scripts/extract-release-notes.mjs <tag> [outputFile]');
    process.exit(1);
  }
  const outputPath = process.argv[3];
  const notes = generateReleaseNotes(tagArg);
  if (outputPath) {
    fs.writeFileSync(path.resolve(outputPath), notes, 'utf8');
    console.log(`[release-notes] Wrote notes for ${tagArg} -> ${outputPath} (${notes.length} chars)`);
  } else {
    process.stdout.write(notes);
  }
}
