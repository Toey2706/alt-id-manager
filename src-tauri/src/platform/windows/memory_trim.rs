// Teto de memória (commands/memory_ceiling.rs): o único ponto que pede ao
// Windows para tirar da RAM as páginas que um cliente não está usando agora.
// Elas vão para o arquivo de paginação e voltam quando o cliente precisar —
// nada é fechado nem perdido.
//
// Só existe com a feature `memory-trim` (nas duas edições, via `standard`): é uma API nativa
// nova no binário (`K32EmptyWorkingSet`, do kernel32 — a mesma família do
// `K32GetProcessMemoryInfo` que o Watcher já usa). Sem a feature, a função
// devolve `false` e o teto fica desligado.

// Alt ID Manager: the memory limit (commands/fork_extras.rs) asks Windows to
// move the pages a client is not using right now to the page file. Nothing is
// closed or lost; the pages come back when the game touches them again.
pub fn trim_working_set(pid: u32) -> bool {
    use windows_sys::Win32::System::Threading::{PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA};
    extern "system" {
        fn K32EmptyWorkingSet(process: HANDLE) -> i32;
    }
    if pid == 0 {
        return false;
    }
    // SAFETY: the handle is opened and closed here; a null handle is handled.
    unsafe {
        let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return false;
        }
        let ok = K32EmptyWorkingSet(process) != 0;
        CloseHandle(process);
        ok
    }
}

#[cfg(test)]
mod win_memory_trim_tests {
    use super::*;

    /// PID 0 (o processo ocioso do sistema) nunca é tocado.
    #[test]
    fn pid_zero_is_never_trimmed() {
        assert!(!trim_working_set(0));
    }

}
