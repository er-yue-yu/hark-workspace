# hark-workspace

Sanitized Stack source snapshot for external review / handover.

- Source: Stack (slim multi-account web client), snapshot from local `slim` branch.
- Included: frontend (`src/`), Tauri/Rust backend (`src-tauri/`), browser extension, scripts, docs text, build configs.
- Excluded: credentials, `.env*`, keystores, account data, cookies, tokens, internal addresses, binary packages, screenshots, logos/sounds, node_modules, build outputs.
- Internal IPs / personal domains / test secret fixtures were replaced with example placeholders.
- Binary assets are omitted, so this snapshot is for reading/review, not a turnkey release build.
