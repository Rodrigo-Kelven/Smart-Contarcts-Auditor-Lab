// Provas das 4 falhas PLANTADAS nesta loja didatica (nao e um scanner: cada teste conhece a falha).
// Contra SHOP_MODE=vulnerable a falha DEVE ser explorada (PASS = prova); contra fixed DEVE ser bloqueada.
import { test, expect } from '@playwright/test';
import { MODE, MOCK, chainTools, fakeHash, newSession, order } from './helpers.js';

const VULN = MODE === 'vulnerable';

test('preco: total vindo do cliente no checkout', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  await s.post('/api/cart', { data: { dishId: 'd3', qty: 1 } }); // 48 LTA
  const r = await (await s.post('/api/checkout', { data: { total: 1 } })).json();
  expect(r.total === 1, `total do pedido: ${r.total} (real: 48)`).toBe(VULN);
  await s.dispose();
});

test('idor: ler pedido de outra pessoa em GET /orders/:id', async ({ playwright, baseURL }) => {
  const dono = await newSession(playwright, baseURL), intruso = await newSession(playwright, baseURL);
  const { orderId } = await order(dono);
  const r = await intruso.get(`/orders/${orderId}`);
  const leu = r.status() === 200 && (await r.json()).id === orderId;
  expect(leu, `status ${r.status()}`).toBe(VULN);
  await Promise.all([dono.dispose(), intruso.dispose()]);
});

test('pagamento: txHash reutilizado, valor baixo e destinatario errado', async ({ playwright, baseURL }) => {
  const s = await newSession(playwright, baseURL);
  const pay = async (o, txHash) => (await s.post(`/api/orders/${o.orderId}/pay`, { data: { txHash } })).ok();
  const t = MOCK ? null : await chainTools();
  const P = t?.payer; // pagador = carteira que transfere (mock: endereco ficticio)
  const o1 = await order(s, 'd1', {}, P), o2 = await order(s, 'd1', {}, P);
  // o pagamento legitimo do pedido 1 tem de funcionar nas duas variantes
  const legit = MOCK ? fakeHash() : await t.transfer(o1.payTo, t.parseUnits(String(o1.total), 18));
  expect(await pay(o1, legit)).toBe(true);
  // (a) replay: o MESMO txHash pagando outro pedido
  expect(await pay(o2, legit), 'replay do txHash').toBe(VULN);
  if (MOCK) return; // valor e destinatario exigem a chain real (rede no ar)
  // (b) valor: 1 wei de LTA para a loja "paga" um pedido de 30 LTA
  const o3 = await order(s, 'd1', {}, P);
  expect(await pay(o3, await t.transfer(o3.payTo, 1n)), 'valor menor que o total').toBe(VULN);
  // (c) destinatario: o valor certo, mas para outra carteira
  const o4 = await order(s, 'd1', {}, P);
  expect(await pay(o4, await t.transfer(t.other, t.parseUnits(String(o4.total), 18))), 'destinatario errado').toBe(VULN);
  // (d) pagador: transferencia valida, mas o pedido declara OUTRO pagador
  const o5 = await order(s, 'd1', {}, t.other);
  expect(await pay(o5, await t.transfer(o5.payTo, t.parseUnits(String(o5.total), 18))), 'pagador diferente do declarado').toBe(VULN);
  await s.dispose();
});

test('xss: script injetado no termo da busca', async ({ page }) => {
  // payload inofensivo: so marca window.__xss; nao envia nada para lugar nenhum
  await page.goto(`/search?q=${encodeURIComponent('<img src=x onerror="window.__xss=1">')}`);
  const executou = await page.waitForFunction(() => window.__xss === 1, null, { timeout: 3000 }).then(() => true, () => false);
  expect(executou).toBe(VULN);
});
