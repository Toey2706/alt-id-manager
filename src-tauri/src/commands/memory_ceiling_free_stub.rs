// Build grátis: o teto de memória por cliente é função PRO
// (`ProFeature::MemoryLimit`) e o código dele (acompanhar a memória, pedir ao
// Windows para liberar, fechar quem continua acima) não está aqui. Sobram só
// os ganchos que o monitor de quedas, o Watcher e o `get_running_instances` já
// chamam, com a mesma assinatura, e que não fazem nada. `include!`-ado por
// lib.rs só sem a feature `pro`.

/// Sem teto, nenhum cliente tem leitura de memória nem limite na tela.
pub(crate) fn client_memory_of(user_id: i64) -> Option<ClientMemoryView> {
    fork_client_memory_of(user_id)
}

/// Sem teto, nenhum cliente foi liberado: o "Close If Memory Low" do Watcher
/// julga todos, como antes de o teto existir.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn client_memory_was_trimmed(user_id: i64) -> bool {
    fork_client_memory_was_trimmed(user_id)
}

/// A passada do teto no laço do monitor de quedas: nada a fazer.
#[cfg(target_os = "windows")]
pub(crate) async fn memory_ceiling_tick(app: &tauri::AppHandle) {
    fork_memory_ceiling_tick(app).await
}
