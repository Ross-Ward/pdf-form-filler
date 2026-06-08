#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// The desktop surface is a thin native shell around the exact same static UI.
// All logic lives in the shared core.js — nothing is duplicated here.
fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Foundry Tools desktop app");
}
