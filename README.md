# D-D-GO • Lantern

Lantern runs a persistent tabletop campaign on a Windows host. The Game Master controls the table, players have individual seats, and the TV shows the shared scene.

## First session

1. Install Node.js 24 and pnpm 11. Run `setup.bat` to install locked dependencies, seed the demo and build the interface.
2. Run `start.bat`. Use the host dashboard to open the TV and review the party. The included demo, The Bell at Dusk, has four fictional heroes. You can import an adventure from the dashboard.
3. Use `stop.bat` to end the service. Closing a tab leaves it running. Restart with the same table name to resume. Setup preserves an existing seed.

## Local configuration

Defaults are host-only with automated DM disabled. Copy `.env.example` to `.env` for local changes. Keep the dashboard on loopback. Automated DM requires separate Codex setup and sends gameplay context to the configured service.

Optional phone support currently assumes a trusted 10.0.0.0/24 LAN. PHONE_LAN identifies the host adapter and PHONE_IP the allowed phone. Voice requires local TLS credentials generated for that host with `node cert.mjs <host-ip>`. Check the certificate fingerprint against the host before trusting it. HOME_PLAY=yes expands access to local players and enables unencrypted guest invitations. Approve only expected devices. Scope firewall rules to the LAN and keep ports off the internet.

Private saves, certificates, artwork, recordings and models are excluded. The demo uses the Lantern emblem for scenery. Kokoro and microphone setup scripts are optional downloads. Pocket and Moorland require separate local runtimes and model files under data/audition and data/qwen respectively.

## Checks

Run `pnpm typecheck`, `pnpm build` and `pnpm test`. Browser tests use Microsoft Edge and local ports 4297 and 4298. Audio checks depend on installed models.
