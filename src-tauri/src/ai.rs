//! OpenAI-compatible AI completion client executed natively in Rust.
//!
//! Running AI HTTP calls through Rust avoids WebView CORS restrictions across DeepSeek,
//! Alibaba DashScope (Qwen), Moonshot (Kimi), Zhipu GLM, OpenAI, and local Ollama, and
//! automatically bypasses system proxies for localhost endpoints.

use crate::storage::{build_http_client, format_reqwest_error};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCompletionResponse {
    pub ok: bool,
    pub content: String,
    pub model: String,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub used_direct_fallback: bool,
    pub error: Option<String>,
}

fn error_response(msg: impl Into<String>) -> AiCompletionResponse {
    AiCompletionResponse {
        ok: false,
        content: String::new(),
        model: String::new(),
        prompt_tokens: None,
        completion_tokens: None,
        used_direct_fallback: false,
        error: Some(msg.into()),
    }
}

pub fn resolve_chat_completions_url(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("AI 接口地址必须以 http:// 或 https:// 开头".to_string());
    }
    if trimmed.ends_with("/chat/completions") {
        return Ok(trimmed.to_string());
    }
    Ok(format!("{trimmed}/chat/completions"))
}

pub fn is_local_endpoint(url: &str) -> bool {
    let lower = url.to_lowercase();
    let after_scheme = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
        .unwrap_or(&lower);
    let host_port = after_scheme.split('/').next().unwrap_or("");
    let host = if host_port.starts_with('[') {
        host_port
            .split(']')
            .next()
            .unwrap_or("")
            .trim_start_matches('[')
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    matches!(host, "localhost" | "127.0.0.1" | "::1" | "0.0.0.0")
}

/// Strips `<think>...</think>` reasoning blocks emitted by DeepSeek-R1 / QwQ models
/// while keeping the final polished report cleanly intact.
pub fn strip_think_blocks(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find("<think>") {
        out.push_str(&rest[..start]);
        let after_start = &rest[start + "<think>".len()..];
        if let Some(end) = after_start.find("</think>") {
            rest = &after_start[end + "</think>".len()..];
        } else {
            // Unclosed think block — stop stripping and keep remaining text as fallback
            return raw.trim().to_string();
        }
    }
    out.push_str(rest);
    let cleaned = out.trim();
    if cleaned.is_empty() {
        raw.trim().to_string()
    } else {
        cleaned.to_string()
    }
}

fn friendly_ai_http_error(status: u16, body: &str, model: &str) -> String {
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| e.get("message").or(Some(e)))
                .and_then(|m| m.as_str().map(str::to_string))
                .or_else(|| v.get("message").and_then(|m| m.as_str().map(str::to_string)))
        })
        .unwrap_or_default();
    let suffix = if detail.is_empty() {
        String::new()
    } else {
        format!("（{detail}）")
    };

    match status {
        401 => format!("API Key 无效或已过期（HTTP 401）{suffix}，请检查「AI 与报告模板」配置"),
        402 => format!("AI 账号余额不足（HTTP 402）{suffix}，请前往模型服务商控制台充值"),
        403 => format!("无权限访问模型「{model}」（HTTP 403）{suffix}"),
        404 => format!("接口地址或模型名称「{model}」不存在（HTTP 404）{suffix}"),
        429 => format!("触发模型接口限流或配额不足（HTTP 429）{suffix}，请稍后再试"),
        500..=599 => format!("AI 服务端临时异常（HTTP {status}）{suffix}，请稍后重试"),
        _ => format!("AI 请求失败（HTTP {status}）{suffix}"),
    }
}

async fn post_completion_once(
    client: &reqwest::Client,
    url: &str,
    api_key: &str,
    body_json: &str,
) -> Result<(u16, String), reqwest::Error> {
    let mut req = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("User-Agent", "PulseNote-Desktop/1.5")
        .body(body_json.to_string());
    if !api_key.trim().is_empty() {
        req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
    }
    let res = req.send().await?;
    let status = res.status().as_u16();
    let text = res.text().await.unwrap_or_default();
    Ok((status, text))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_chat_completion(
    base_url: String,
    api_key: String,
    model: String,
    system_prompt: String,
    user_prompt: String,
    temperature: Option<f64>,
    proxy_mode: Option<String>,
    proxy_url: Option<String>,
) -> AiCompletionResponse {
    let model_trimmed = model.trim().to_string();
    if model_trimmed.is_empty() {
        return error_response("请先在设置中填写模型名称（如 deepseek-chat、qwen-plus 或 qwen2.5:7b）");
    }

    let endpoint = match resolve_chat_completions_url(&base_url) {
        Ok(u) => u,
        Err(e) => return error_response(e),
    };

    let local = is_local_endpoint(&endpoint);
    let effective_mode = if local {
        "direct"
    } else {
        proxy_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("auto")
    };

    let mut payload = json!({
        "model": model_trimmed,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ],
        "stream": false
    });
    if let Some(temp) = temperature {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("temperature".to_string(), json!(temp));
        }
    }

    let body_json = match serde_json::to_string(&payload) {
        Ok(s) => s,
        Err(e) => return error_response(format!("构造 AI 请求失败：{e}")),
    };

    let client = match build_http_client(effective_mode, proxy_url.as_deref(), 15, Some(120)) {
        Ok(c) => c,
        Err(e) => return error_response(e),
    };

    let (status, body, used_direct_fallback) =
        match post_completion_once(&client, &endpoint, &api_key, &body_json).await {
            Ok((st, txt)) => (st, txt, false),
            Err(first_err) => {
                if !local && effective_mode == "auto" {
                    if let Ok(direct_client) = build_http_client("direct", None, 15, Some(120)) {
                        match post_completion_once(&direct_client, &endpoint, &api_key, &body_json)
                            .await
                        {
                            Ok((st, txt)) => (st, txt, true),
                            Err(direct_err) => {
                                return error_response(format!(
                                    "AI 接口连接失败（代理与直连均失败）。\n· 代理尝试：{}\n· 直连尝试：{}",
                                    format_reqwest_error(&first_err),
                                    format_reqwest_error(&direct_err)
                                ));
                            }
                        }
                    } else {
                        return error_response(format_reqwest_error(&first_err));
                    }
                } else {
                    if local {
                        return error_response(format!(
                            "无法连接本地模型服务（{endpoint}），请确认 Ollama / 本地服务已启动：{}",
                            format_reqwest_error(&first_err)
                        ));
                    }
                    return error_response(format_reqwest_error(&first_err));
                }
            }
        };

    if !(200..300).contains(&status) {
        return error_response(friendly_ai_http_error(status, &body, &model_trimmed));
    }

    let parsed: Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(e) => return error_response(format!("解析 AI 返回结果失败：{e}")),
    };

    let raw_content = parsed
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("message"))
        .and_then(|msg| msg.get("content"))
        .and_then(|c| c.as_str())
        .unwrap_or("");

    let cleaned = strip_think_blocks(raw_content);
    if cleaned.is_empty() {
        return error_response("AI 返回了空内容，请检查模型名称或稍后重试");
    }

    let returned_model = parsed
        .get("model")
        .and_then(|m| m.as_str())
        .unwrap_or(&model_trimmed)
        .to_string();
    let prompt_tokens = parsed
        .get("usage")
        .and_then(|u| u.get("prompt_tokens"))
        .and_then(|v| v.as_u64());
    let completion_tokens = parsed
        .get("usage")
        .and_then(|u| u.get("completion_tokens"))
        .and_then(|v| v.as_u64());

    AiCompletionResponse {
        ok: true,
        content: cleaned,
        model: returned_model,
        prompt_tokens,
        completion_tokens,
        used_direct_fallback,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_openai_compatible_urls_cleanly() {
        assert_eq!(
            resolve_chat_completions_url("https://api.deepseek.com/v1").unwrap(),
            "https://api.deepseek.com/v1/chat/completions"
        );
        assert_eq!(
            resolve_chat_completions_url("https://api.deepseek.com/v1/").unwrap(),
            "https://api.deepseek.com/v1/chat/completions"
        );
        assert_eq!(
            resolve_chat_completions_url("http://127.0.0.1:11434/v1/chat/completions").unwrap(),
            "http://127.0.0.1:11434/v1/chat/completions"
        );
        assert!(resolve_chat_completions_url("ftp://example.com").is_err());
    }

    #[test]
    fn detects_local_ollama_endpoints() {
        assert!(is_local_endpoint("http://127.0.0.1:11434/v1/chat/completions"));
        assert!(is_local_endpoint("http://localhost:11434/v1"));
        assert!(is_local_endpoint("http://[::1]:11434/v1"));
        assert!(!is_local_endpoint("https://api.deepseek.com/v1"));
    }

    #[test]
    fn strips_reasoning_think_blocks_preserving_report() {
        let raw = "<think>先梳理要点...</think>\n\n# 本周总结\n- 完成任务 A";
        assert_eq!(strip_think_blocks(raw), "# 本周总结\n- 完成任务 A");
        assert_eq!(strip_think_blocks("普通内容"), "普通内容");
    }
}
