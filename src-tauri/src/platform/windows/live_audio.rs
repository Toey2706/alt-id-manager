// Volume ao vivo por cliente (ideia 20 de docs/ideias-de-outros-gerenciadores.md).
//
// Com `Optimization.MuteBackgroundClients` ligado, os clientes que o app abriu
// ficam mudos, menos o cliente em uso (o mesmo de `focus_follow.rs`). É o
// mixer de volume do Windows (sessões de áudio por processo), com o jogo
// aberto — não mexe no arquivo de configurações do Roblox.
//
// **Atrás da feature `live-audio` do Cargo, só na build PRO** (entra pelo
// `pro`; até 13/11/2026 ia nas duas edições pelo `standard`). A sessão de
// áudio só se alcança por COM (`IAudioSessionManager2`), código nativo novo no
// binário, por isso fica isolada atrás da feature: tirá-la de uma build é
// tirá-la da lista. Na build PRO, licença vencida = opção desligada. Sem a feature este arquivo compila só a decisão (função
// pura, testada) e a opção some da tela (`supportsLiveAudio = false`). Ver
// docs/features/performance.md.
//
// Sem crate novo: o `windows-sys` não traz interfaces COM, então as cinco
// tabelas de métodos usadas (enumerador de dispositivos, dispositivo, gerenciador
// de sessões, sessão, volume simples) estão escritas à mão em `live_audio_com`,
// só com os métodos chamados; o resto é preenchido com `usize` para manter a
// ordem. A feature acrescenta ao `windows-sys` apenas `Win32_System_Com`
// (`CoInitializeEx`, `CoCreateInstance`, `CoUninitialize`).
//
// Regras:
// - **Só clientes que o app abriu.** Cliente aberto pelo site nunca é mutado.
// - Sem cliente em uso (nenhum cliente nosso esteve em primeiro plano ainda),
//   ninguém é mutado.
// - O app só desmuta o que ele mesmo mutou: um mudo que o usuário pôs no mixer
//   fica.
// - Desligar a opção ou fechar o app desmuta tudo que o app mutou.

/// A feature `live-audio` entrou neste binário?
pub(crate) const LIVE_AUDIO_COMPILED: bool = false;

/// Intervalo entre tentativas para um cliente que ainda não tem sessão de
/// áudio (o Roblox só abre a sessão quando o jogo começa a tocar).
const LIVE_AUDIO_RETRY: Duration = Duration::from_secs(5);

/// O cliente deve estar mudo? Só se existe cliente em uso e não é ele.
fn desired_mute(pid: u32, active: Option<u32>) -> bool {
    active.is_some_and(|active| active != pid)
}

/// O que mudar: `(pid, mutar?)` para cada cliente nosso cujo estado desejado
/// difere do que o app fez. Ordenado por PID.
fn plan_mute_changes(
    ours: &std::collections::HashSet<u32>,
    active: Option<u32>,
    muted_by_us: &std::collections::HashSet<u32>,
) -> Vec<(u32, bool)> {
    let mut out: Vec<(u32, bool)> = ours
        .iter()
        .filter_map(|&pid| {
            let want = desired_mute(pid, active);
            (want != muted_by_us.contains(&pid)).then_some((pid, want))
        })
        .collect();
    out.sort_by_key(|(pid, _)| *pid);
    out
}

/// Ao desligar: desmutar exatamente o que o app mutou.
fn plan_unmute_all(muted_by_us: &std::collections::HashSet<u32>) -> Vec<(u32, bool)> {
    let mut out: Vec<(u32, bool)> = muted_by_us.iter().map(|&pid| (pid, false)).collect();
    out.sort_by_key(|(pid, _)| *pid);
    out
}

/// `Optimization.MuteBackgroundClients` (desligado por padrão). Sem a feature
/// no binário é sempre falso. **PRO** (`ProFeature::BackgroundWindows`,
/// 13/11/2026): sem a licença valendo também — e a olhada seguinte desmuta
/// tudo que o app mutou (`live_audio_tick` com a opção desligada).
pub(crate) fn mute_background_enabled(settings: &SettingsStore) -> bool {
    // Alt ID Manager fork: the mixer code below is part of the app.
    if crate::data::settings::local_app_profile_name().is_some() {
        return settings.get_bool("Optimization", "MuteBackgroundClients");
    }
    LIVE_AUDIO_COMPILED
        && crate::license::is_pro_active()
        && settings.get_bool("Optimization", "MuteBackgroundClients")
}

/// Alt ID Manager: mute or unmute each client's audio sessions in the Windows
/// volume mixer, on every active output device. Returns how many sessions
/// changed per PID (0 = the client has no audio session yet).
fn set_mute_for_pids(changes: &[(u32, bool)]) -> Result<HashMap<u32, usize>, String> {
    let wanted: HashMap<u32, bool> = changes.iter().copied().collect();
    // SAFETY: plain COM calls on this thread; every interface we get is released.
    unsafe { live_audio_com::set_mute(&wanted) }
}

/// The few Windows Core Audio interfaces the mixer needs, called through their
/// vtables (windows-sys has no COM interfaces). Only the methods used are named.
mod live_audio_com {
    use std::collections::HashMap;
    use std::ffi::c_void;
    use windows_sys::core::GUID;
    use windows_sys::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

    const CLSID_MM_DEVICE_ENUMERATOR: GUID = GUID::from_u128(0xBCDE0395_E52F_467C_8E3D_C4579291692E);
    const IID_IMM_DEVICE_ENUMERATOR: GUID = GUID::from_u128(0xA95664D2_9614_4F35_A746_DE8DB63617E6);
    const IID_IAUDIO_SESSION_MANAGER2: GUID = GUID::from_u128(0x77AA99A0_1BD6_484F_8BC7_2C654C9A9B6F);
    const IID_IAUDIO_SESSION_CONTROL2: GUID = GUID::from_u128(0xBFB7FF88_7239_4FC9_8FA2_07C950BE9C6D);
    const IID_ISIMPLE_AUDIO_VOLUME: GUID = GUID::from_u128(0x87CE5498_68D6_44E5_9215_6F24A0F1C0B3);
    /// `eRender` and `DEVICE_STATE_ACTIVE`.
    const E_RENDER: i32 = 0;
    const DEVICE_STATE_ACTIVE: u32 = 1;

    type Hr = i32;
    type QueryInterface = unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> Hr;
    type Release = unsafe extern "system" fn(*mut c_void) -> u32;
    type EnumAudioEndpoints = unsafe extern "system" fn(*mut c_void, i32, u32, *mut *mut c_void) -> Hr;
    type GetCount = unsafe extern "system" fn(*mut c_void, *mut u32) -> Hr;
    type CollectionItem = unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> Hr;
    type Activate = unsafe extern "system" fn(*mut c_void, *const GUID, u32, *const c_void, *mut *mut c_void) -> Hr;
    type GetSessionEnumerator = unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> Hr;
    type SessionCount = unsafe extern "system" fn(*mut c_void, *mut i32) -> Hr;
    type GetSession = unsafe extern "system" fn(*mut c_void, i32, *mut *mut c_void) -> Hr;
    type GetProcessId = unsafe extern "system" fn(*mut c_void, *mut u32) -> Hr;
    type SetMute = unsafe extern "system" fn(*mut c_void, i32, *const GUID) -> Hr;

    /// The `index`-th method of the object's vtable.
    unsafe fn method<T: Copy>(obj: *mut c_void, index: usize) -> T {
        let vtable = *(obj as *const *const usize);
        std::mem::transmute_copy(&*vtable.add(index))
    }

    /// An owned interface pointer, released on drop.
    struct Com(*mut c_void);
    impl Drop for Com {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: IUnknown::Release is slot 2 of every COM vtable.
                unsafe { method::<Release>(self.0, 2)(self.0) };
            }
        }
    }
    impl Com {
        unsafe fn query(&self, iid: &GUID) -> Option<Com> {
            let mut out = std::ptr::null_mut();
            (method::<QueryInterface>(self.0, 0)(self.0, iid, &mut out) >= 0 && !out.is_null()).then(|| Com(out))
        }
    }

    pub(super) unsafe fn set_mute(wanted: &HashMap<u32, bool>) -> Result<HashMap<u32, usize>, String> {
        let init = CoInitializeEx(std::ptr::null(), COINIT_MULTITHREADED as u32);
        let result = set_mute_inner(wanted);
        if init >= 0 {
            CoUninitialize();
        }
        result
    }

    unsafe fn set_mute_inner(wanted: &HashMap<u32, bool>) -> Result<HashMap<u32, usize>, String> {
        let mut changed: HashMap<u32, usize> = wanted.keys().map(|pid| (*pid, 0)).collect();
        let mut raw = std::ptr::null_mut();
        let hr = CoCreateInstance(&CLSID_MM_DEVICE_ENUMERATOR, std::ptr::null_mut(), CLSCTX_ALL, &IID_IMM_DEVICE_ENUMERATOR, &mut raw);
        if hr < 0 || raw.is_null() {
            return Err(format!("audio device list unavailable (0x{:08X})", hr as u32));
        }
        let enumerator = Com(raw);
        let mut raw = std::ptr::null_mut();
        // IMMDeviceEnumerator::EnumAudioEndpoints (slot 3).
        if method::<EnumAudioEndpoints>(enumerator.0, 3)(enumerator.0, E_RENDER, DEVICE_STATE_ACTIVE, &mut raw) < 0 || raw.is_null() {
            return Err("no audio output devices".to_string());
        }
        let devices = Com(raw);
        let mut device_count = 0u32;
        method::<GetCount>(devices.0, 3)(devices.0, &mut device_count);
        for d in 0..device_count {
            let mut raw = std::ptr::null_mut();
            // IMMDeviceCollection::Item (slot 4).
            if method::<CollectionItem>(devices.0, 4)(devices.0, d, &mut raw) < 0 || raw.is_null() {
                continue;
            }
            let device = Com(raw);
            let mut raw = std::ptr::null_mut();
            // IMMDevice::Activate (slot 3) -> IAudioSessionManager2.
            if method::<Activate>(device.0, 3)(device.0, &IID_IAUDIO_SESSION_MANAGER2, CLSCTX_ALL, std::ptr::null(), &mut raw) < 0
                || raw.is_null()
            {
                continue;
            }
            let manager = Com(raw);
            let mut raw = std::ptr::null_mut();
            // IAudioSessionManager2::GetSessionEnumerator (slot 5).
            if method::<GetSessionEnumerator>(manager.0, 5)(manager.0, &mut raw) < 0 || raw.is_null() {
                continue;
            }
            let sessions = Com(raw);
            let mut count = 0i32;
            method::<SessionCount>(sessions.0, 3)(sessions.0, &mut count);
            for i in 0..count {
                let mut raw = std::ptr::null_mut();
                // IAudioSessionEnumerator::GetSession (slot 4).
                if method::<GetSession>(sessions.0, 4)(sessions.0, i, &mut raw) < 0 || raw.is_null() {
                    continue;
                }
                let control = Com(raw);
                let Some(control2) = control.query(&IID_IAUDIO_SESSION_CONTROL2) else { continue };
                let mut pid = 0u32;
                // IAudioSessionControl2::GetProcessId (slot 14).
                if method::<GetProcessId>(control2.0, 14)(control2.0, &mut pid) < 0 {
                    continue;
                }
                let Some(&mute) = wanted.get(&pid) else { continue };
                let Some(volume) = control.query(&IID_ISIMPLE_AUDIO_VOLUME) else { continue };
                // ISimpleAudioVolume::SetMute (slot 5).
                if method::<SetMute>(volume.0, 5)(volume.0, i32::from(mute), std::ptr::null()) >= 0 {
                    *changed.entry(pid).or_insert(0) += 1;
                }
            }
        }
        Ok(changed)
    }
}


#[derive(Default)]
struct LiveAudioState {
    muted_by_us: std::collections::HashSet<u32>,
    last_active: Option<u32>,
    last_ours: Vec<u32>,
    next_retry: Option<Instant>,
}

static LIVE_AUDIO: LazyLock<Mutex<LiveAudioState>> =
    LazyLock::new(|| Mutex::new(LiveAudioState::default()));

fn live_audio_state() -> std::sync::MutexGuard<'static, LiveAudioState> {
    LIVE_AUDIO.lock().unwrap_or_else(|e| e.into_inner())
}

/// Executa um plano e anota o resultado. Volta `true` se sobrou mudança sem
/// sessão para aplicar (o cliente ainda não toca nada).
fn run_mute_plan(state: &mut LiveAudioState, plan: &[(u32, bool)]) -> bool {
    // O Windows reaproveita PIDs: só mexe no áudio de quem ainda é Roblox.
    let alive: std::collections::HashSet<u32> = get_roblox_pids().into_iter().collect();
    let (plan, gone): (Vec<(u32, bool)>, Vec<(u32, bool)>) =
        plan.iter().partition(|(pid, _)| alive.contains(pid));
    for (pid, _) in gone {
        state.muted_by_us.remove(&pid);
    }
    if plan.is_empty() {
        return false;
    }
    let plan = plan.as_slice();
    let changed = match set_mute_for_pids(plan) {
        Ok(changed) => changed,
        Err(err) => {
            eprintln!("[audio] {err}");
            return true;
        }
    };
    let mut pending = false;
    for &(pid, mute) in plan {
        let done = changed.get(&pid).copied().unwrap_or(0) > 0;
        if mute {
            if done {
                state.muted_by_us.insert(pid);
            } else {
                pending = true;
            }
        } else {
            // Desmutar sem sessão = a sessão sumiu junto com o mudo: está feito.
            state.muted_by_us.remove(&pid);
        }
    }
    pending
}

/// A parte de áudio da olhada de cada segundo (`focus_follow_tick`).
fn live_audio_tick(
    enabled: bool,
    ours: &std::collections::HashSet<u32>,
    active: Option<u32>,
) {
    let mut state = live_audio_state();
    state.muted_by_us.retain(|pid| ours.contains(pid));

    if !enabled {
        if !state.muted_by_us.is_empty() {
            let plan = plan_unmute_all(&state.muted_by_us);
            run_mute_plan(&mut state, &plan);
        }
        state.last_active = None;
        state.last_ours.clear();
        state.next_retry = None;
        return;
    }

    let plan = plan_mute_changes(ours, active, &state.muted_by_us);
    let mut ours_sorted: Vec<u32> = ours.iter().copied().collect();
    ours_sorted.sort_unstable();
    let now = Instant::now();
    let something_moved = state.last_active != active || state.last_ours != ours_sorted;
    let retry_due = state.next_retry.is_some_and(|at| now >= at);
    state.last_active = active;
    state.last_ours = ours_sorted;
    if plan.is_empty() {
        state.next_retry = None;
        return;
    }
    if !something_moved && !retry_due {
        return;
    }
    let pending = run_mute_plan(&mut state, &plan);
    state.next_retry = pending.then(|| now + LIVE_AUDIO_RETRY);
}

/// Ao fechar o app: desmuta o que o app mutou.
pub fn release_live_audio() {
    let mut state = live_audio_state();
    if !state.muted_by_us.is_empty() {
        let plan = plan_unmute_all(&state.muted_by_us);
        run_mute_plan(&mut state, &plan);
    }
}

#[cfg(test)]
mod live_audio_tests {
    use super::*;
    use std::collections::HashSet;

    fn set(pids: &[u32]) -> HashSet<u32> {
        pids.iter().copied().collect()
    }

    #[test]
    fn only_the_clients_not_in_use_are_muted() {
        assert!(!desired_mute(10, Some(10)));
        assert!(desired_mute(20, Some(10)));
    }

    #[test]
    fn with_no_client_in_use_nobody_is_muted() {
        assert!(!desired_mute(10, None));
        assert!(plan_mute_changes(&set(&[10, 20]), None, &set(&[])).is_empty());
    }

    #[test]
    fn switching_windows_mutes_the_old_one_and_unmutes_the_new_one() {
        assert_eq!(
            plan_mute_changes(&set(&[10, 20, 30]), Some(20), &set(&[20, 30])),
            vec![(10, true), (20, false)]
        );
    }

    #[test]
    fn nothing_changes_when_the_state_is_already_right() {
        assert!(plan_mute_changes(&set(&[10, 20]), Some(10), &set(&[20])).is_empty());
    }

    #[test]
    fn a_client_opened_from_the_website_is_never_muted() {
        // O adotado não está em `ours`: nenhum plano o cita.
        let plan = plan_mute_changes(&set(&[10, 20]), Some(10), &set(&[]));
        assert_eq!(plan, vec![(20, true)]);
        assert!(plan.iter().all(|(pid, _)| *pid != 77));
    }

    #[test]
    fn a_mute_the_user_set_is_never_undone() {
        // O cliente em uso (10) não foi mutado pelo app: o plano não o
        // desmuta, mesmo que o usuário o tenha mutado no mixer.
        let plan = plan_mute_changes(&set(&[10]), Some(10), &set(&[]));
        assert!(plan.is_empty());
    }

    #[test]
    fn turning_it_off_unmutes_exactly_what_the_app_muted() {
        assert_eq!(plan_unmute_all(&set(&[30, 20])), vec![(20, false), (30, false)]);
        assert!(plan_unmute_all(&set(&[])).is_empty());
    }

    #[test]
    fn the_option_is_off_by_default_and_needs_the_build_feature() {
        let path = std::env::temp_dir().join(format!(
            "ram4-live-audio-{}-{}.ini",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let settings = SettingsStore::new(path.clone());
        crate::license::set_test_pro(Some(true));
        assert!(!mute_background_enabled(&settings));
        settings
            .set("Optimization", "MuteBackgroundClients", "true")
            .unwrap();
        assert_eq!(
            mute_background_enabled(&settings),
            LIVE_AUDIO_COMPILED && crate::license::PRO_BUILD
        );
        // Licença vencida: desligado (o laço desmuta o que o app mutou).
        crate::license::set_test_pro(Some(false));
        assert!(!mute_background_enabled(&settings));
        crate::license::set_test_pro(None);
        let _ = std::fs::remove_file(&path);
    }

}
