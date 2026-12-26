//! Secure credential storage backed by the OS keychain
//! (macOS Keychain / Windows Credential Manager).
//!
//! Protects both the WebDAV app password (`webDAVPassword`) and the AI API key (`aiApiKey`)
//! so neither credential is stored in plain text inside `settings.json`. If the OS keychain is
//! unavailable (denied access, headless environment), we transparently fall back to legacy
//! plain-text storage so user features never break and credentials are never lost.

use serde_json::Value;
use std::sync::Mutex;

const SERVICE: &str = "com.pulsenote.desktop";

#[derive(Clone, Copy)]
struct SecretSlotSpec {
    account: &'static str,
    json_key: &'static str,
    marker_key: &'static str,
    legacy_probe_key: Option<&'static str>,
}

const WEBDAV_SPEC: SecretSlotSpec = SecretSlotSpec {
    account: "webdav-password",
    json_key: "webDAVPassword",
    marker_key: "webDAVPasswordInKeychain",
    legacy_probe_key: Some("webDAVUsername"),
};

const AI_KEY_SPEC: SecretSlotSpec = SecretSlotSpec {
    account: "ai-api-key",
    json_key: "aiApiKey",
    marker_key: "aiApiKeyInKeychain",
    legacy_probe_key: None,
};

#[derive(Default)]
pub struct SecretState {
    pub webdav_cached: Mutex<Option<String>>,
    pub ai_key_cached: Mutex<Option<String>>,
}

trait KeychainStore {
    fn read(&self, account: &str) -> Result<Option<String>, String>;
    fn write(&self, account: &str, secret: &str) -> Result<(), String>;
}

struct OsKeychain;

impl OsKeychain {
    fn entry(account: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, account).map_err(|e| format!("钥匙串不可用: {e}"))
    }
}

impl KeychainStore for OsKeychain {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        match Self::entry(account)?.get_password() {
            Ok(p) => Ok(Some(p)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("读取钥匙串失败: {e}")),
        }
    }

    fn write(&self, account: &str, secret: &str) -> Result<(), String> {
        let e = Self::entry(account)?;
        if secret.is_empty() {
            return match e.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(err) => Err(format!("删除钥匙串条目失败: {err}")),
            };
        }
        e.set_password(secret)
            .map_err(|err| format!("写入钥匙串失败: {err}"))?;
        // Verify round-trip so we never strip the plain-text copy unless the keychain really holds it.
        match e.get_password() {
            Ok(stored) if stored == secret => Ok(()),
            Ok(_) => Err("钥匙串校验不一致".to_string()),
            Err(err) => Err(format!("钥匙串校验失败: {err}")),
        }
    }
}

fn read_json_str(settings: &Value, key: &str) -> String {
    settings
        .get(key)
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn should_probe_slot(settings: &Value, spec: SecretSlotSpec) -> bool {
    if settings
        .get(spec.marker_key)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return true;
    }
    if let Some(probe_key) = spec.legacy_probe_key {
        return settings
            .get(probe_key)
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
    }
    false
}

fn hydrate_slot(
    cache_mutex: &Mutex<Option<String>>,
    settings: &mut Value,
    spec: SecretSlotSpec,
    store: &dyn KeychainStore,
) -> bool {
    let plain = read_json_str(settings, spec.json_key);
    let mut cache = match cache_mutex.lock() {
        Ok(g) => g,
        Err(_) => return false,
    };

    if !plain.is_empty() {
        if store.write(spec.account, &plain).is_ok() {
            *cache = Some(plain);
            if let Some(map) = settings.as_object_mut() {
                map.insert(spec.marker_key.to_string(), Value::Bool(true));
            }
            return true;
        }
        return false;
    }

    if !should_probe_slot(settings, spec) {
        return false;
    }

    if let Some(cached) = cache.clone() {
        if let Some(map) = settings.as_object_mut() {
            map.insert(spec.json_key.to_string(), Value::String(cached.clone()));
            map.insert(spec.marker_key.to_string(), Value::Bool(!cached.is_empty()));
        }
        return false;
    }

    if let Ok(found) = store.read(spec.account) {
        let val = found.unwrap_or_default();
        if let Some(map) = settings.as_object_mut() {
            map.insert(spec.json_key.to_string(), Value::String(val.clone()));
            map.insert(spec.marker_key.to_string(), Value::Bool(!val.is_empty()));
        }
        *cache = Some(val);
    }
    false
}

fn prepare_slot_for_disk(
    cache_mutex: &Mutex<Option<String>>,
    out: &mut Value,
    spec: SecretSlotSpec,
    store: &dyn KeychainStore,
) {
    let secret = read_json_str(out, spec.json_key);
    let mut cache = match cache_mutex.lock() {
        Ok(g) => g,
        Err(_) => return,
    };

    let stored_ok = if cache.as_deref() == Some(secret.as_str()) {
        true
    } else if secret.is_empty() && cache.as_deref().map(|c| c.is_empty()).unwrap_or(true) {
        true
    } else {
        match store.write(spec.account, &secret) {
            Ok(()) => {
                *cache = Some(secret.clone());
                true
            }
            Err(_) => false,
        }
    };

    if let Some(map) = out.as_object_mut() {
        if stored_ok {
            map.insert(spec.json_key.to_string(), Value::String(String::new()));
            map.insert(spec.marker_key.to_string(), Value::Bool(!secret.is_empty()));
        } else {
            map.insert(spec.marker_key.to_string(), Value::Bool(false));
        }
    }
}

fn hydrate_with_store(
    state: &SecretState,
    settings: &mut Value,
    store: &dyn KeychainStore,
) -> bool {
    if !settings.is_object() {
        return false;
    }
    let m1 = hydrate_slot(&state.webdav_cached, settings, WEBDAV_SPEC, store);
    let m2 = hydrate_slot(&state.ai_key_cached, settings, AI_KEY_SPEC, store);
    m1 || m2
}

fn prepare_for_disk_with_store(
    state: &SecretState,
    settings: &Value,
    store: &dyn KeychainStore,
) -> Value {
    let mut out = settings.clone();
    if !out.is_object() {
        return out;
    }
    prepare_slot_for_disk(&state.webdav_cached, &mut out, WEBDAV_SPEC, store);
    prepare_slot_for_disk(&state.ai_key_cached, &mut out, AI_KEY_SPEC, store);
    out
}

/// Called after loading `settings.json`.
/// Returns `true` when any plain-text secret in the file was migrated to the keychain.
pub fn hydrate_loaded_settings(state: &SecretState, settings: &mut Value) -> bool {
    hydrate_with_store(state, settings, &OsKeychain)
}

/// Called before writing `settings.json`. Moves secrets into the OS keychain and blanks them
/// in the serialized file (falling back to plain text if the keychain is unavailable).
pub fn prepare_settings_for_disk(state: &SecretState, settings: &Value) -> Value {
    prepare_for_disk_with_store(state, settings, &OsKeychain)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockStore {
        entries: Mutex<HashMap<String, String>>,
        fail: bool,
        reads: AtomicUsize,
        writes: AtomicUsize,
    }

    impl MockStore {
        fn new(initial: &[(&str, &str)], fail: bool) -> Self {
            let mut map = HashMap::new();
            for (k, v) in initial {
                map.insert((*k).to_string(), (*v).to_string());
            }
            Self {
                entries: Mutex::new(map),
                fail,
                reads: AtomicUsize::new(0),
                writes: AtomicUsize::new(0),
            }
        }
    }

    impl KeychainStore for MockStore {
        fn read(&self, account: &str) -> Result<Option<String>, String> {
            self.reads.fetch_add(1, Ordering::SeqCst);
            if self.fail {
                return Err("denied".into());
            }
            Ok(self.entries.lock().unwrap().get(account).cloned())
        }

        fn write(&self, account: &str, secret: &str) -> Result<(), String> {
            self.writes.fetch_add(1, Ordering::SeqCst);
            if self.fail {
                return Err("denied".into());
            }
            let mut g = self.entries.lock().unwrap();
            if secret.is_empty() {
                g.remove(account);
            } else {
                g.insert(account.to_string(), secret.to_string());
            }
            Ok(())
        }
    }

    #[test]
    fn migrates_legacy_plaintext_and_strips_on_disk() {
        let state = SecretState::default();
        let store = MockStore::new(&[], false);
        let mut loaded = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "legacy-secret",
            "aiApiKey": "sk-test-123"
        });

        let migrated = hydrate_with_store(&state, &mut loaded, &store);
        assert!(migrated);
        assert_eq!(loaded["webDAVPassword"], "legacy-secret");
        assert_eq!(loaded["aiApiKey"], "sk-test-123");
        assert_eq!(loaded["webDAVPasswordInKeychain"], true);
        assert_eq!(loaded["aiApiKeyInKeychain"], true);

        let disk = prepare_for_disk_with_store(&state, &loaded, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(disk["aiApiKey"], "");
        assert_eq!(disk["webDAVPasswordInKeychain"], true);
        assert_eq!(disk["aiApiKeyInKeychain"], true);
        assert_eq!(store.writes.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn hydrates_from_keychain_once_and_caches_for_secondary_windows() {
        let state = SecretState::default();
        let store = MockStore::new(
            &[("webdav-password", "kc-secret"), ("ai-api-key", "sk-live")],
            false,
        );
        let mut s1 = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "",
            "webDAVPasswordInKeychain": true,
            "aiApiKey": "",
            "aiApiKeyInKeychain": true
        });
        assert!(!hydrate_with_store(&state, &mut s1, &store));
        assert_eq!(s1["webDAVPassword"], "kc-secret");
        assert_eq!(s1["aiApiKey"], "sk-live");
        assert_eq!(store.reads.load(Ordering::SeqCst), 2);

        let mut s2 = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "",
            "webDAVPasswordInKeychain": true,
            "aiApiKey": "",
            "aiApiKeyInKeychain": true
        });
        assert!(!hydrate_with_store(&state, &mut s2, &store));
        assert_eq!(s2["webDAVPassword"], "kc-secret");
        assert_eq!(s2["aiApiKey"], "sk-live");
        assert_eq!(store.reads.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn never_touches_keychain_for_unconfigured_users() {
        let state = SecretState::default();
        let store = MockStore::new(&[], false);
        let mut loaded = json!({
            "webDAVUsername": "",
            "webDAVPassword": "",
            "aiApiKey": ""
        });
        assert!(!hydrate_with_store(&state, &mut loaded, &store));
        let disk = prepare_for_disk_with_store(&state, &loaded, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(disk["aiApiKey"], "");
        assert_eq!(store.reads.load(Ordering::SeqCst), 0);
        assert_eq!(store.writes.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn falls_back_to_plaintext_if_keychain_unavailable() {
        let state = SecretState::default();
        let store = MockStore::new(&[], true);
        let input = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "my-password",
            "aiApiKey": "sk-fallback"
        });
        let disk = prepare_for_disk_with_store(&state, &input, &store);
        assert_eq!(disk["webDAVPassword"], "my-password");
        assert_eq!(disk["aiApiKey"], "sk-fallback");
        assert_eq!(disk["webDAVPasswordInKeychain"], false);
        assert_eq!(disk["aiApiKeyInKeychain"], false);
    }

    #[test]
    fn clearing_secrets_deletes_keychain_entries() {
        let state = SecretState::default();
        let store = MockStore::new(
            &[("webdav-password", "old-pass"), ("ai-api-key", "sk-old")],
            false,
        );
        let mut loaded = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "",
            "aiApiKey": "",
            "aiApiKeyInKeychain": true
        });
        hydrate_with_store(&state, &mut loaded, &store);
        assert_eq!(loaded["webDAVPassword"], "old-pass");
        assert_eq!(loaded["aiApiKey"], "sk-old");

        let cleared = json!({ "webDAVUsername": "a@b.com", "webDAVPassword": "", "aiApiKey": "" });
        let disk = prepare_for_disk_with_store(&state, &cleared, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(disk["aiApiKey"], "");
        assert_eq!(disk["webDAVPasswordInKeychain"], false);
        assert_eq!(disk["aiApiKeyInKeychain"], false);
        assert!(store.entries.lock().unwrap().is_empty());
    }
}
