//! Comandos Tauri da licença. A tela nunca fala com o servidor de licenças:
//! tudo passa por aqui (regra "frontend só fala com o backend").
//!
//! Todo estado que sai daqui leva `app_unlocked`, conferido na hora pelo
//! portão da build PRO (`gate.rs`): é o que a tela da key usa para abrir o app.

use super::{gate, init, now_unix, LicenseStatus};

/// Confere o portão e põe o resultado no estado que vai para a tela (aberto, e
/// se é no modo grátis da build PRO).
fn with_gate(mut status: LicenseStatus) -> LicenseStatus {
    status.app_unlocked = gate::reevaluate(now_unix(), crate::launch_queue_busy());
    status.free_mode = gate::free_mode();
    status.preparing = gate::preparing();
    status
}

#[tauri::command]
pub fn license_status() -> LicenseStatus {
    #[cfg(feature = "altid")]
    {
        return altid_license_status();
    }
    #[cfg(not(feature = "altid"))]
    {
        let status = init().status(now_unix());
        with_gate(status)
    }
}

/// Alt ID Manager: no license at all; every feature it has is just on.
#[cfg(feature = "altid")]
fn altid_license_status() -> LicenseStatus {
    LicenseStatus {
        pro_build: false,
        state: "none",
        reason: None,
        plan: None,
        license_expires_at: None,
        pass_expires_at: None,
        checked_at: None,
        refresh_due: false,
        app_unlocked: true,
        beta_tester: false,
        free_mode: false,
        had_key: false,
        preparing: false,
    }
}

/// Forks with their own product name have no license server: they never send
/// a key or machine identity to the MultiAlt license API.
const NO_LICENSE_SERVER: &str = "This build has no license system.";

fn is_local_fork() -> bool {
    crate::data::settings::local_app_profile_name().is_some()
}

#[tauri::command]
pub async fn license_activate(key: String) -> Result<LicenseStatus, String> {
    if is_local_fork() {
        return Err(NO_LICENSE_SERVER.to_string());
    }
    init().activate(&key).await.map(with_gate)
}

#[tauri::command]
pub async fn license_refresh() -> Result<LicenseStatus, String> {
    if is_local_fork() {
        return Err(NO_LICENSE_SERVER.to_string());
    }
    let result = init().refresh().await;
    // Recusada (key bloqueada, encerrada): o portão confere do mesmo jeito.
    if result.is_err() {
        gate::reevaluate(now_unix(), crate::launch_queue_busy());
    }
    result.map(with_gate)
}

