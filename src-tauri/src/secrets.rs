//! Secure credential storage backed by the OS keychain
//! (macOS Keychain / Windows Credential Manager).
//!
//! The WebDAV app password used to live in plain text inside `settings.json`. It is now kept in
//! the system keychain and stripped from the file. If the keychain is unavailable for any reason
//! (denied access, unsupported platform), we transparently keep the legacy plain-text behavior so
//! sync never breaks and no credential is ever lost.

use serde_json::Value;
use std::sync::Mutex;

const SERVICE: &str = "com.pulsenote.desktop";
const WEBDAV_ACCOUNT: &str = "webdav-password";
pub const WEBDAV_PASSWORD_KEY: &str = "webDAVPassword";
pub const WEBDAV_KEYCHAIN_FLAG: &str = "webDAVPasswordInKeychain";

#[derive(Default)]
pub struct SecretState {
    /// Last password value known to be persisted in the keychain (`None` = unknown).
    pub webdav_cached: Mutex<Option<String>>,
}

trait KeychainStore {
    fn read(&self) -> Result<Option<String>, String>;
    fn write(&self, password: &str) -> Result<(), String>;
}

struct OsKeychain;

impl OsKeychain {
    fn entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, WEBDAV_ACCOUNT).map_err(|e| format!("钥匙串不可用: {e}"))
    }
}

impl KeychainStore for OsKeychain {
    fn read(&self) -> Result<Option<String>, String> {
        match Self::entry()?.get_password() {
            Ok(p) => Ok(Some(p)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("读取钥匙串失败: {e}")),
        }
    }

    fn write(&self, password: &str) -> Result<(), String> {
        let e = Self::entry()?;
        if password.is_empty() {
            return match e.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(err) => Err(format!("删除钥匙串条目失败: {err}")),
            };
        }
        e.set_password(password)
            .map_err(|err| format!("写入钥匙串失败: {err}"))?;
        // Verify round-trip so we never strip the plain-text copy unless the keychain really holds it.
        match e.get_password() {
            Ok(stored) if stored == password => Ok(()),
            Ok(_) => Err("钥匙串校验不一致".to_string()),
            Err(err) => Err(format!("钥匙串校验失败: {err}")),
        }
    }
}

fn plain_password(settings: &Value) -> String {
    settings
        .get(WEBDAV_PASSWORD_KEY)
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn should_probe_keychain(settings: &Value) -> bool {
    if settings
        .get(WEBDAV_KEYCHAIN_FLAG)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return true;
    }
    settings
        .get("webDAVUsername")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

fn hydrate_with_store(
    state: &SecretState,
    settings: &mut Value,
    store: &dyn KeychainStore,
) -> bool {
    if !settings.is_object() {
        return false;
    }
    let plain = plain_password(settings);
    let mut cache = match state.webdav_cached.lock() {
        Ok(g) => g,
        Err(_) => return false,
    };

    if !plain.is_empty() {
        // Legacy plain-text password → migrate to keychain, keep value in memory either way.
        if store.write(&plain).is_ok() {
            *cache = Some(plain);
            if let Some(map) = settings.as_object_mut() {
                map.insert(WEBDAV_KEYCHAIN_FLAG.to_string(), Value::Bool(true));
            }
            return true;
        }
        return false;
    }

    if !should_probe_keychain(settings) {
        return false;
    }

    // Secondary windows (tray / quick capture) reuse the cached value to avoid repeated keychain prompts.
    if let Some(cached) = cache.clone() {
        if let Some(map) = settings.as_object_mut() {
            map.insert(WEBDAV_PASSWORD_KEY.to_string(), Value::String(cached.clone()));
            map.insert(WEBDAV_KEYCHAIN_FLAG.to_string(), Value::Bool(!cached.is_empty()));
        }
        return false;
    }

    if let Ok(found) = store.read() {
        let pw = found.unwrap_or_default();
        if let Some(map) = settings.as_object_mut() {
            map.insert(WEBDAV_PASSWORD_KEY.to_string(), Value::String(pw.clone()));
            map.insert(WEBDAV_KEYCHAIN_FLAG.to_string(), Value::Bool(!pw.is_empty()));
        }
        *cache = Some(pw);
    }
    false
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
    let pw = plain_password(&out);
    let mut cache = match state.webdav_cached.lock() {
        Ok(g) => g,
        Err(_) => return out,
    };

    let stored_ok = if cache.as_deref() == Some(pw.as_str()) {
        true
    } else if pw.is_empty() && cache.as_deref().map(|c| c.is_empty()).unwrap_or(true) {
        // Nothing to store and nothing known in keychain: never delete an entry we could not read.
        true
    } else {
        match store.write(&pw) {
            Ok(()) => {
                *cache = Some(pw.clone());
                true
            }
            Err(_) => false,
        }
    };

    if let Some(map) = out.as_object_mut() {
        if stored_ok {
            map.insert(WEBDAV_PASSWORD_KEY.to_string(), Value::String(String::new()));
            map.insert(WEBDAV_KEYCHAIN_FLAG.to_string(), Value::Bool(!pw.is_empty()));
        } else {
            map.insert(WEBDAV_KEYCHAIN_FLAG.to_string(), Value::Bool(false));
        }
    }
    out
}

/// Called after loading `settings.json`.
/// Returns `true` when the on-disk file still contains a plain-text password that has now been
/// migrated into the keychain (so the caller should rewrite the file without it).
pub fn hydrate_loaded_settings(state: &SecretState, settings: &mut Value) -> bool {
    hydrate_with_store(state, settings, &OsKeychain)
}

/// Called before writing `settings.json`. Moves the password into the keychain (only when it
/// changed) and blanks it in the serialized settings. Falls back to plain text on keychain failure.
pub fn prepare_settings_for_disk(state: &SecretState, settings: &Value) -> Value {
    prepare_for_disk_with_store(state, settings, &OsKeychain)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockStore {
        secret: Mutex<Option<String>>,
        fail: bool,
        reads: AtomicUsize,
        writes: AtomicUsize,
    }

    impl MockStore {
        fn new(initial: Option<&str>, fail: bool) -> Self {
            Self {
                secret: Mutex::new(initial.map(str::to_string)),
                fail,
                reads: AtomicUsize::new(0),
                writes: AtomicUsize::new(0),
            }
        }
    }

    impl KeychainStore for MockStore {
        fn read(&self) -> Result<Option<String>, String> {
            self.reads.fetch_add(1, Ordering::SeqCst);
            if self.fail {
                return Err("denied".into());
            }
            Ok(self.secret.lock().unwrap().clone())
        }

        fn write(&self, password: &str) -> Result<(), String> {
            self.writes.fetch_add(1, Ordering::SeqCst);
            if self.fail {
                return Err("denied".into());
            }
            let mut g = self.secret.lock().unwrap();
            *g = if password.is_empty() {
                None
            } else {
                Some(password.to_string())
            };
            Ok(())
        }
    }

    #[test]
    fn migrates_legacy_plaintext_and_strips_on_disk() {
        let state = SecretState::default();
        let store = MockStore::new(None, false);
        let mut loaded = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "legacy-secret"
        });

        let migrated = hydrate_with_store(&state, &mut loaded, &store);
        assert!(migrated);
        // In-memory settings keep the real password for immediate sync use
        assert_eq!(loaded["webDAVPassword"], "legacy-secret");
        assert_eq!(loaded[WEBDAV_KEYCHAIN_FLAG], true);
        assert_eq!(store.secret.lock().unwrap().as_deref(), Some("legacy-secret"));

        // Serialized settings strip the password without hitting keychain again
        let disk = prepare_for_disk_with_store(&state, &loaded, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(disk[WEBDAV_KEYCHAIN_FLAG], true);
        assert_eq!(store.writes.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn hydrates_from_keychain_once_and_caches_for_secondary_windows() {
        let state = SecretState::default();
        let store = MockStore::new(Some("kc-secret"), false);
        let mut s1 = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "",
            "webDAVPasswordInKeychain": true
        });
        assert!(!hydrate_with_store(&state, &mut s1, &store));
        assert_eq!(s1["webDAVPassword"], "kc-secret");
        assert_eq!(store.reads.load(Ordering::SeqCst), 1);

        let mut s2 = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "",
            "webDAVPasswordInKeychain": true
        });
        assert!(!hydrate_with_store(&state, &mut s2, &store));
        assert_eq!(s2["webDAVPassword"], "kc-secret");
        assert_eq!(store.reads.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn never_touches_keychain_for_non_webdav_users() {
        let state = SecretState::default();
        let store = MockStore::new(None, false);
        let mut loaded = json!({
            "webDAVUsername": "",
            "webDAVPassword": ""
        });
        assert!(!hydrate_with_store(&state, &mut loaded, &store));
        let disk = prepare_for_disk_with_store(&state, &loaded, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(store.reads.load(Ordering::SeqCst), 0);
        assert_eq!(store.writes.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn falls_back_to_plaintext_if_keychain_unavailable() {
        let state = SecretState::default();
        let store = MockStore::new(None, true);
        let input = json!({
            "webDAVUsername": "a@b.com",
            "webDAVPassword": "my-password"
        });
        let disk = prepare_for_disk_with_store(&state, &input, &store);
        assert_eq!(disk["webDAVPassword"], "my-password");
        assert_eq!(disk[WEBDAV_KEYCHAIN_FLAG], false);
    }

    #[test]
    fn clearing_password_deletes_keychain_entry() {
        let state = SecretState::default();
        let store = MockStore::new(Some("old-pass"), false);
        let mut loaded = json!({ "webDAVUsername": "a@b.com", "webDAVPassword": "" });
        hydrate_with_store(&state, &mut loaded, &store);
        assert_eq!(loaded["webDAVPassword"], "old-pass");

        let cleared = json!({ "webDAVUsername": "a@b.com", "webDAVPassword": "" });
        let disk = prepare_for_disk_with_store(&state, &cleared, &store);
        assert_eq!(disk["webDAVPassword"], "");
        assert_eq!(disk[WEBDAV_KEYCHAIN_FLAG], false);
        assert_eq!(store.secret.lock().unwrap().as_deref(), None);
    }
}
