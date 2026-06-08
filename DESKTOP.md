# Pdf Form Filler — Desktop build

This tool ships a Tauri v2 desktop wrapper that loads the same static UI.

## Prerequisites
- Rust (stable) + the Tauri CLI: `cargo install tauri-cli --version '^2'`
- Platform webview deps (Windows: WebView2; Linux: webkit2gtk; macOS: built-in)

## Run / build
```
cargo tauri dev      # run in a window
cargo tauri build    # produce installers in src-tauri/target/release/bundle
```

Add icons under `src-tauri/icons/` first (`cargo tauri icon logo.png`).

*Not built on the dev box (heavy native build). Build on a Rust-capable machine.*
