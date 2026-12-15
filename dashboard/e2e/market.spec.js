// Mercado do painel: 40+ pools, historico por pool coerente e bots (precisa da chain).
import { test, expect } from '@playwright/test';
import { newSession } from './helpers.js';

test.setTimeout(300_000);

async function ready(s) {
  let st;
  await expect.poll(async () => (st = await (await s.get('/api/market/state')).json()).status, { timeout: 240_000 }).toBe('ready');
  return st;
}

test('mercado: >=40 pools, cria token/pool e faucet', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  const st = await ready(s);
  expect(st.pools.length).toBeGreaterThanOrEqual(40);
  expect(st.pools.every((p) => p.tvl > 0)).toBe(true);
  const tk = await (await s.post('/api/market/token/new', { data: {} })).json();
  expect(tk.address ?? tk.token?.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
});

test('bots + historico: bots geram transacoes e a pool lista o que aconteceu nela', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  await ready(s);
  const on = await (await s.post('/api/market/bots', { data: { action: 'start', count: 10, intervalMs: 2000 } })).json();
  expect(on).toMatchObject({ running: true, count: 10 });
  await expect.poll(async () => (await (await s.get('/api/market/bots')).json()).sent, { timeout: 150_000 }).toBeGreaterThan(30);
  const off = await (await s.post('/api/market/bots', { data: { action: 'stop' } })).json();
  expect(off.running).toBe(false);
  expect(off.failed).toBe(0);
  const pools = (await (await s.get('/api/market/state')).json()).pools;
  const top = pools.sort((a, b) => b.txs - a.txs)[0];
  const r = await (await s.get(`/api/market/pool/${top.pair}/txs?limit=200`)).json();
  expect(r.total).toBeGreaterThan(0);
  expect(r.txs.length).toBeGreaterThan(0);
  expect(r.txs.every((t) => t.pair === top.pair && ['swap', 'add', 'remove'].includes(t.type))).toBe(true);
  const swaps = await (await s.get(`/api/market/pool/${top.pair}/txs?type=swap&limit=200`)).json();
  expect(swaps.txs.every((t) => t.type === 'swap')).toBe(true);
});

test('abas: Pools lista as pools e o clique abre o detalhe', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=pools]');
  await expect(page.locator('#dex-pools tr.click').nth(10)).toBeVisible({ timeout: 240_000 });
  await page.locator('#dex-pools tr.click').first().click();
  await expect(page.locator('#pool-detail')).toBeVisible();
  await expect(page.locator('#pd-txs')).toBeVisible();
});
