import { defineConfig } from '@playwright/test';

// Sobe/derruba o painel sozinho (webServer). DASH_MODE = modo inicial dos ataques; so 127.0.0.1. Exige RPC_URL/CHAIN_ID no ambiente.
const MODE = process.env.DASH_MODE ?? 'vulnerable';
const PORT = Number(process.env.DASH_E2E_PORT ?? 8791);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: { baseURL, browserName: 'chromium' },
  webServer: { command: 'node server.js', url: `${baseURL}/api/config`, reuseExistingServer: false, timeout: 60_000, env: { DASH_MODE: MODE, DASH_PORT: String(PORT) } },
});
