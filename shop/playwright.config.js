import { defineConfig } from '@playwright/test';
import { localUrl } from './app/guard.js';

// Sobe/derruba a loja sozinho (webServer). Variante por SHOP_MODE; so 127.0.0.1.
const MODE = process.env.SHOP_MODE ?? 'vulnerable';
const PORT = MODE === 'vulnerable' ? 3001 : 3002;
const baseURL = localUrl(`http://127.0.0.1:${PORT}`, 'URL da loja');

export default defineConfig({
  testDir: './e2e',
  workers: 1,            // estado em memoria compartilhado: testes em serie
  timeout: 120_000,      // pagamento on-chain espera blocos
  reporter: [['list']],
  use: { baseURL, browserName: 'chromium' },
  webServer: { command: 'node server.js', url: baseURL, reuseExistingServer: false, env: { SHOP_MODE: MODE, SHOP_PORT: String(PORT) } },
});
