use crate::storage;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn git_command() -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new("git");
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn run_git_capture(repo_path: &Path, args: &[&str]) -> Result<String, String> {
    let output = git_command()
        .arg("-C")
        .arg(repo_path)
        .args(args)
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "系统未安装 git 命令或未加入 PATH 环境变量".to_string()
            } else {
                format!("执行 git 命令失败: {e}")
            }
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("git 返回非零状态码 ({})", output.status)
        } else {
            stderr
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn read_git_config_value(repo_path: &Path, key: &str) -> String {
    run_git_capture(repo_path, &["config", "--get", key])
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn read_git_branch(repo_path: &Path) -> String {
    let branch = run_git_capture(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .unwrap_or_default()
        .trim()
        .to_string();
    if branch.is_empty() {
        "HEAD".to_string()
    } else {
        branch
    }
}

fn is_git_repo_dir(dir: &Path) -> bool {
    dir.join(".git").exists()
}

fn should_skip_scan_dir(name: &str) -> bool {
    matches!(
        name,
        "node_modules"
            | "target"
            | "dist"
            | "dist-web"
            | "build"
            | ".git"
            | ".venv"
            | "venv"
            | "__pycache__"
            | ".idea"
            | ".vscode"
            | "Library"
            | "Applications"
    ) || name.starts_with('.')
}

fn collect_git_repos_recursive(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= 50 {
        return;
    }
    if is_git_repo_dir(dir) {
        out.push(dir.to_path_buf());
        return;
    }
    if depth >= max_depth {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut subdirs: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if should_skip_scan_dir(&name) {
            continue;
        }
        subdirs.push(path);
    }
    subdirs.sort();
    for sub in subdirs {
        collect_git_repos_recursive(&sub, depth + 1, max_depth, out);
        if out.len() >= 50 {
            break;
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoInfo {
    pub name: String,
    pub path: String,
    pub branch: String,
    pub author_name: String,
    pub author_email: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoInput {
    pub name: String,
    pub path: String,
    pub default_tag: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitScanRequest {
    pub repos: Vec<GitRepoInput>,
    pub since: String,
    pub until: String,
    pub author_filter: Option<String>,
    pub only_mine: bool,
    pub include_merges: bool,
    pub max_commits_per_repo: Option<usize>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitItem {
    pub hash: String,
    pub short_hash: String,
    pub repo_name: String,
    pub repo_path: String,
    pub author_name: String,
    pub author_email: String,
    pub committed_at: String,
    pub subject: String,
    pub default_tag: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoScanStatus {
    pub repo_name: String,
    pub repo_path: String,
    pub ok: bool,
    pub commit_count: usize,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitScanResponse {
    pub ok: bool,
    pub commits: Vec<GitCommitItem>,
    pub repo_statuses: Vec<GitRepoScanStatus>,
    pub detected_authors: Vec<String>,
    pub error: Option<String>,
}

/// Parses `git log --format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e` output cleanly.
pub fn parse_git_log_output(
    raw: &str,
    repo_name: &str,
    repo_path: &str,
    default_tag: Option<&str>,
) -> Vec<GitCommitItem> {
    let mut commits = Vec::new();
    let mut seen_hashes = HashSet::new();

    for record in raw.split('\x1e') {
        let trimmed = record.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split('\x1f').collect();
        if parts.len() < 6 {
            continue;
        }
        let hash = parts[0].trim();
        if hash.is_empty() || !seen_hashes.insert(hash.to_string()) {
            continue;
        }
        let short_hash = parts[1].trim();
        let author_name = parts[2].trim();
        let author_email = parts[3].trim();
        let committed_at = parts[4].trim();
        let subject = parts[5..].join(" ").trim().to_string();
        if subject.is_empty() {
            continue;
        }
        commits.push(GitCommitItem {
            hash: hash.to_string(),
            short_hash: if short_hash.is_empty() {
                hash.chars().take(7).collect()
            } else {
                short_hash.to_string()
            },
            repo_name: repo_name.to_string(),
            repo_path: repo_path.to_string(),
            author_name: author_name.to_string(),
            author_email: author_email.to_string(),
            committed_at: committed_at.to_string(),
            subject,
            default_tag: default_tag
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
        });
    }
    commits
}

/// Matches a commit author against comma/semicolon-separated keywords (case-insensitive substring).
pub fn author_matches_filters(
    author_name: &str,
    author_email: &str,
    filter_terms: &[String],
) -> bool {
    if filter_terms.is_empty() {
        return true;
    }
    let name_lower = author_name.to_lowercase();
    let email_lower = author_email.to_lowercase();
    filter_terms.iter().any(|term| {
        let q = term.trim().to_lowercase();
        !q.is_empty() && (name_lower.contains(&q) || email_lower.contains(&q))
    })
}

fn parse_filter_terms(raw: Option<&str>) -> Vec<String> {
    raw.unwrap_or("")
        .split(|c| c == ',' || c == '，' || c == ';' || c == '；')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

#[tauri::command]
pub async fn detect_git_repos(folder: String) -> Result<Vec<GitRepoInfo>, String> {
    tokio::task::spawn_blocking(move || {
        let trimmed = folder.trim();
        if trimmed.is_empty() {
            return Err("请先选择一个文件夹".to_string());
        }
        let root = storage::normalize_fs_path(Path::new(trimmed));
        if !root.is_dir() {
            return Err(format!("所选目录不存在：{}", root.display()));
        }

        let mut found_dirs = Vec::new();
        collect_git_repos_recursive(&root, 0, 2, &mut found_dirs);

        let mut infos = Vec::with_capacity(found_dirs.len());
        for dir in found_dirs {
            let clean = storage::normalize_fs_path(&dir);
            let name = clean
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| clean.to_string_lossy().to_string());
            infos.push(GitRepoInfo {
                name,
                path: clean.to_string_lossy().to_string(),
                branch: read_git_branch(&clean),
                author_name: read_git_config_value(&clean, "user.name"),
                author_email: read_git_config_value(&clean, "user.email"),
            });
        }
        Ok(infos)
    })
    .await
    .map_err(|e| format!("扫描仓库线程异常: {e}"))?
}

#[tauri::command]
pub async fn scan_git_commits(request: GitScanRequest) -> Result<GitScanResponse, String> {
    tokio::task::spawn_blocking(move || {
        if request.repos.is_empty() {
            return Ok(GitScanResponse {
                ok: true,
                commits: Vec::new(),
                repo_statuses: Vec::new(),
                detected_authors: Vec::new(),
                error: Some("尚未配置任何本地 Git 仓库".to_string()),
            });
        }

        let max_per_repo = request.max_commits_per_repo.unwrap_or(150).clamp(1, 500);
        let custom_terms = parse_filter_terms(request.author_filter.as_deref());

        let mut all_commits: Vec<GitCommitItem> = Vec::new();
        let mut statuses: Vec<GitRepoScanStatus> = Vec::new();
        let mut detected_author_set: HashSet<String> = HashSet::new();

        for repo in &request.repos {
            let clean_path = storage::normalize_fs_path(Path::new(repo.path.trim()));
            let path_str = clean_path.to_string_lossy().to_string();
            let repo_name = if repo.name.trim().is_empty() {
                clean_path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| path_str.clone())
            } else {
                repo.name.trim().to_string()
            };

            if !clean_path.is_dir() || !is_git_repo_dir(&clean_path) {
                statuses.push(GitRepoScanStatus {
                    repo_name,
                    repo_path: path_str,
                    ok: false,
                    commit_count: 0,
                    error: Some("目录不存在或不是有效的 Git 仓库".to_string()),
                });
                continue;
            }

            let local_name = read_git_config_value(&clean_path, "user.name");
            let local_email = read_git_config_value(&clean_path, "user.email");
            if !local_name.is_empty() {
                detected_author_set.insert(local_name.clone());
            }
            if !local_email.is_empty() {
                detected_author_set.insert(local_email.clone());
            }

            let mut filter_terms: Vec<String> = Vec::new();
            if request.only_mine {
                if !custom_terms.is_empty() {
                    filter_terms.extend(custom_terms.iter().cloned());
                } else {
                    if !local_name.is_empty() {
                        filter_terms.push(local_name);
                    }
                    if !local_email.is_empty() {
                        filter_terms.push(local_email);
                    }
                }
            } else if !custom_terms.is_empty() {
                filter_terms.extend(custom_terms.iter().cloned());
            }

            let since_arg = format!("--since={}", request.since.trim());
            let until_arg = format!("--until={}", request.until.trim());
            let max_arg = format!("-n{}", max_per_repo);
            let mut args: Vec<&str> = vec![
                "log",
                "--all",
                "--date=iso-strict",
                "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e",
                &since_arg,
                &until_arg,
                &max_arg,
            ];
            if !request.include_merges {
                args.push("--no-merges");
            }

            match run_git_capture(&clean_path, &args) {
                Ok(raw_stdout) => {
                    let parsed = parse_git_log_output(
                        &raw_stdout,
                        &repo_name,
                        &path_str,
                        repo.default_tag.as_deref(),
                    );
                    let matched: Vec<GitCommitItem> = parsed
                        .into_iter()
                        .filter(|c| {
                            author_matches_filters(&c.author_name, &c.author_email, &filter_terms)
                        })
                        .collect();
                    let count = matched.len();
                    all_commits.extend(matched);
                    statuses.push(GitRepoScanStatus {
                        repo_name,
                        repo_path: path_str,
                        ok: true,
                        commit_count: count,
                        error: None,
                    });
                }
                Err(err) => {
                    // Empty repos with no commits yet return fatal "does not have any commits yet"
                    let is_empty_repo = err.contains("does not have any commits yet");
                    statuses.push(GitRepoScanStatus {
                        repo_name,
                        repo_path: path_str,
                        ok: is_empty_repo,
                        commit_count: 0,
                        error: if is_empty_repo { None } else { Some(err) },
                    });
                }
            }
        }

        // Newest commits first
        all_commits.sort_by(|a, b| b.committed_at.cmp(&a.committed_at));

        let mut detected_authors: Vec<String> = detected_author_set.into_iter().collect();
        detected_authors.sort();

        Ok(GitScanResponse {
            ok: true,
            commits: all_commits,
            repo_statuses: statuses,
            detected_authors,
            error: None,
        })
    })
    .await
    .map_err(|e| format!("扫描 Git 提交线程异常: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_git_log_records_and_deduplicates_hashes() {
        let sample = concat!(
            "abcdef1234567890\x1fabcdef1\x1fAlice\x1falice@example.com\x1f2026-12-25T15:30:00+08:00\x1ffeat(auth): add SSO login\x1e\n",
            "abcdef1234567890\x1fabcdef1\x1fAlice\x1falice@example.com\x1f2026-12-25T15:30:00+08:00\x1ffeat(auth): add SSO login\x1e\n",
            "1122334455667788\x1f1122334\x1fBob\x1fbob@corp.io\x1f2026-12-25T18:00:00+08:00\x1ffix: resolve crash on sleep\x1e"
        );
        let parsed = parse_git_log_output(sample, "PulseNote", "/tmp/PulseNote", Some("开发"));
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].short_hash, "abcdef1");
        assert_eq!(parsed[0].subject, "feat(auth): add SSO login");
        assert_eq!(parsed[0].default_tag.as_deref(), Some("开发"));
        assert_eq!(parsed[1].author_name, "Bob");
    }

    #[test]
    fn matches_author_terms_case_insensitively_across_name_and_email() {
        let terms = parse_filter_terms(Some("alice, corp.io；张三"));
        assert_eq!(terms.len(), 3);
        assert!(author_matches_filters("Alice Chen", "a@gmail.com", &terms));
        assert!(author_matches_filters("Bob", "bob@CORP.IO", &terms));
        assert!(!author_matches_filters("Charlie", "c@other.net", &terms));
        assert!(author_matches_filters("Anyone", "any@x.io", &[]));
    }
}
