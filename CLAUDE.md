# Verba (TranslateApp) — instructions for Claude sessions

This repository is the **master implementation** (web; Windows/macOS via Tauri share the code). Before any work:
1. Read [PROJECT_SPEC.md](PROJECT_SPEC.md) (scope, features, API contract, status) and
   [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) (tokens, components, screens). They are the shared source of truth for all five
   platforms; do not invent or change product or design decisions outside them.
2. `git pull` and check recent commits; another Claude session (mobile, repo TranslateAppAndroidIOS) follows these files.
3. Update the affected rows of those two files in the same commit as the change they describe; push straight to `main`.
Live coordination (task board, decisions, blockers): `F:\TranslateAppAndroidIOS\.claude-coordination\` (not in git).
Gateway and production operations: repo TranslateAppGateway, `docs/INFRASTRUCTURE.md`.
