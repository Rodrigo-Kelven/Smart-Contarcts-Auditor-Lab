// Aba Swap/Pool: mercado AMM com varios tokens/pools e bots configuraveis (so com a chain; ignorado em SHOP_PAYMENT=mock).
import { test, expect } from '@playwright/test';
import { MOCK, newSession } from './helpers.js';

test.skip(MOCK, 'o mercado exige a chain');
test.setTimeout(240_000);

test('mercado: semeia tokens/pools, cria token e pool, faucet', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  const st = await (await s.get('/api/market/state')).json();
  expect(st.tokens.length).toBeGreaterThanOrEqual(4);
  expect(st.pools.length).toBeGreaterThanOrEqual(5);
  expect(st.pools.every((p) => p.tvl > 0)).toBe(true);
  const tk = await (await s.post('/api/market/token/new', { data: {} })).json();
  expect(tk.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
  const after = await (await s.post('/api/market/pool/new', { data: { a: tk.address, b: st.tokens[0].address } })).json();
  expect(after.pools.length).toBe(st.pools.length + 1);
  const dup = await s.post('/api/market/pool/new', { data: { a: tk.address, b: st.tokens[0].address } });
  expect(dup.status()).toBe(500); // par ja existe
  const f = await (await s.post('/api/market/faucet', { data: { to: '0x' + '22'.repeat(20), token: tk.address } })).json();
  expect(f.minted).toEqual([tk.symbol]);
  expect((await s.post('/api/market/faucet', { data: { to: 'nao-e-endereco' } })).status()).toBe(500);
});

test('bots: N configuravel gera transacoes e para', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  const on = await (await s.post('/api/market/bots', { data: { action: 'start', count: 5, intervalMs: 1000 } })).json();
  expect(on).toMatchObject({ running: true, count: 5 });
  await expect.poll(async () => (await (await s.get('/api/market/bots')).json()).sent, { timeout: 90_000 }).toBeGreaterThan(5);
  const off = await (await s.post('/api/market/bots', { data: { action: 'stop' } })).json();
  expect(off.running).toBe(false);
  expect(off.failed).toBe(0);
});

test('abas: Swap/Pool lista as pools', async ({ page }) => {
  await page.goto('/#swap');
  await expect(page.locator('#tab-swap')).toBeVisible();
  await expect(page.locator('#tab-delivery')).toBeHidden();
  await expect(page.locator('#dex-pools tr').nth(5)).toBeVisible({ timeout: 90_000 });
});
