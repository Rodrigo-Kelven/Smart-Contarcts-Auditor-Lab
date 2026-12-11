// Loja FICTICIA (so 127.0.0.1, dados falsos). Um unico codigo para as duas variantes:
// as falhas didaticas ficam SO atras de `if (MODE === 'vulnerable')`, sempre comentadas.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEventLogs, parseUnits } from 'viem';
import { dishes, restaurants } from './data.js';
import { localUrl } from './guard.js';
import { chainClients, shopAddress, transferEvent } from './chain.js';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const TX = /^0x[0-9a-fA-F]{64}$/;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createShop({ mode, payment, dashboardUrl }) {
  const MODE = mode;
  const mock = payment === 'mock';
  const chain = mock ? null : chainClients(); // RPC_URL/CHAIN_ID obrigatorios fora do modo mock
  const dash = dashboardUrl ? localUrl(dashboardUrl, 'DASHBOARD_URL') : null;
  const carts = new Map();   // sid -> { dishId: qty }
  const orders = new Map();  // id -> pedido
  const usedTx = new Set();  // txHash ja usados (so a variante fixed consulta)
  let nextId = 1;

  // Evento opcional para o painel (POST /event ja existe la). Falha silenciosa.
  const notify = (title, detail, severity = 'info') => {
    if (dash) fetch(`${dash}/event`, { method: 'POST', body: JSON.stringify({ title: `Loja: ${title}`, detail, severity }) }).catch(() => {});
  };

  async function verifyPayment(order, txHash) {
    if (mock) return true; // modo offline: sem RPC (so formato e unicidade, conferidos antes)
    const receipt = await chain.pub.getTransactionReceipt({ hash: txHash }).catch(() => null);
    if (!receipt || receipt.status !== 'success') return false;
    const need = parseUnits(String(order.total), 18);
    return parseEventLogs({ abi: [transferEvent], logs: receipt.logs }).some((l) =>
      l.address.toLowerCase() === chain.lta.toLowerCase() && l.args.to.toLowerCase() === shopAddress.toLowerCase() && l.args.value >= need
      && l.args.from.toLowerCase() === order.payer); // fixed: so conta quem pagou o pedido (vulnerable nem chega aqui)
  }

  const cartTotal = (cart) => Object.entries(cart).reduce((s, [id, q]) => s + dishes.find((d) => d.id === id).price * q, 0);

  async function handle(req, res, sid) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (code, body, type = 'application/json; charset=utf-8') => res.writeHead(code, { 'Content-Type': type }).end(typeof body === 'string' ? body : JSON.stringify(body));
    const readBody = () => new Promise((ok, bad) => {
      let b = '';
      req.on('data', (c) => { b += c; if (b.length > 4096) { bad(new Error('grande')); req.destroy(); } });
      req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } });
    });
    const p = url.pathname;

    if (req.method === 'GET' && (p === '/' || p === '/app.js')) {
      return send(200, readFileSync(join(PUBLIC, p === '/' ? 'index.html' : 'app.js'), 'utf8'), p === '/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8');
    }
    if (req.method === 'GET' && p === '/api/restaurants') return send(200, restaurants);

    // ---- busca (renderizada no servidor)
    if (req.method === 'GET' && p === '/search') {
      const q = url.searchParams.get('q') ?? '';
      const hits = dishes.filter((d) => d.name.toLowerCase().includes(q.toLowerCase()));
      // FALHA 4 (XSS refletido, OWASP A03): na vulneravel o termo vai CRU para o HTML.
      // Na fixed: escapado + CSP que bloqueia script inline (defesa em profundidade).
      const shown = MODE === 'vulnerable' ? q : esc(q);
      const li = hits.map((d) => `<li>${esc(d.name)} (${esc(d.restaurant)}) - ${d.price} LTA <button class="add" data-id="${d.id}">Adicionar</button></li>`).join('');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (MODE === 'fixed') res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; object-src 'none'");
      return send(200, `<!doctype html><meta charset="utf-8"><title>Busca</title><h1>Resultados para: ${shown}</h1><ul id="results">${li || '<li>nada encontrado</li>'}</ul><p><a href="/">Voltar a loja</a></p><script src="/app.js"></script>`, 'text/html; charset=utf-8');
    }

    // ---- carrinho (por sessao)
    if (req.method === 'GET' && p === '/api/cart') {
      const cart = carts.get(sid) ?? {};
      return send(200, { items: Object.entries(cart).map(([id, qty]) => ({ ...dishes.find((d) => d.id === id), qty })), total: cartTotal(cart) });
    }
    if (req.method === 'POST' && p === '/api/cart') {
      const { dishId, qty = 1 } = await readBody();
      if (!dishes.some((d) => d.id === dishId) || !Number.isInteger(qty) || qty < 1 || qty > 20) return send(400, { error: 'item invalido' });
      const cart = carts.get(sid) ?? {};
      cart[dishId] = (cart[dishId] ?? 0) + qty;
      carts.set(sid, cart);
      return send(200, { ok: true });
    }

    // ---- checkout
    if (req.method === 'POST' && p === '/api/checkout') {
      const body = await readBody();
      const cart = carts.get(sid) ?? {};
      if (!Object.keys(cart).length) return send(400, { error: 'carrinho vazio' });
      // Pagador (fixed): o pagamento so vale se o Transfer vier deste endereco. Obrigatorio on-chain; no mock e opcional.
      const payer = body.payer === undefined ? null : String(body.payer).toLowerCase();
      if (payer !== null && !ADDR.test(payer)) return send(400, { error: 'payer invalido' });
      if (MODE === 'fixed' && !mock && !payer) return send(400, { error: 'informe o endereco do pagador (payer)' });
      let total = cartTotal(cart); // preco calculado no servidor
      // FALHA 1 (preco vindo do cliente, OWASP A04): a vulneravel confia no `total` do corpo.
      if (MODE === 'vulnerable' && body.total !== undefined) total = Number(body.total);
      const order = { id: String(nextId++), sid, items: { ...cart }, total, status: 'aguardando_pagamento', txHash: null, payer, paying: false };
      orders.set(order.id, order); carts.set(sid, {});
      notify('pedido criado', `#${order.id} total ${order.total} LTA`);
      return send(201, { orderId: order.id, total: order.total, payTo: shopAddress, token: mock ? null : chain.lta });
    }

    // ---- pedidos
    const m = p.match(/^\/orders\/(\d+)$/);
    if (req.method === 'GET' && m) {
      const o = orders.get(m[1]);
      // FALHA 2 (IDOR / controle de acesso quebrado, OWASP A01): a vulneravel nao confere o dono do pedido.
      if (!o || (MODE === 'fixed' && o.sid !== sid)) {
        if (o) notify('acesso negado a pedido alheio', `#${o.id}`, 'warn');
        return send(404, { error: 'pedido nao encontrado' });
      }
      return send(200, { id: o.id, items: o.items, total: o.total, status: o.status, txHash: o.txHash });
    }
    const pay = p.match(/^\/api\/orders\/(\d+)\/pay$/);
    if (req.method === 'POST' && pay) {
      const o = orders.get(pay[1]);
      if (!o || o.sid !== sid) return send(404, { error: 'pedido nao encontrado' });
      if (o.status === 'pago') return send(409, { error: 'pedido ja pago' });
      if (o.paying) return send(409, { error: 'pagamento em andamento' });
      o.paying = true; // trava contra /pay concorrente no mesmo pedido; liberada no finally
      try {
      const { txHash } = await readBody();
      // FALHA 3 (pagamento nao conferido, OWASP A04/A08): a vulneravel marca "pago" com QUALQUER txHash
      // (sem checar valor, destinatario, nem se o hash ja foi usado).
      if (MODE === 'vulnerable') { o.status = 'pago'; o.txHash = String(txHash); notify('pedido pago (sem conferencia)', `#${o.id}`, 'warn'); return send(200, { status: o.status }); }
      const h = String(txHash).toLowerCase();
      if (!TX.test(h)) return send(400, { error: 'txHash invalido' });
      if (usedTx.has(h)) { notify('txHash reutilizado', `#${o.id}`, 'warn'); return send(409, { error: 'txHash ja usado' }); }
      usedTx.add(h); // reserva antes de esperar o RPC (evita corrida); libera se a conferencia falhar
      let ok = false;
      try { ok = await verifyPayment(o, h); } finally { if (!ok) usedTx.delete(h); }
      if (!ok) { notify('pagamento recusado', `#${o.id}: valor/destinatario nao conferem`, 'warn'); return send(402, { error: 'pagamento nao confere (valor, destinatario ou tx)' }); }
      o.status = 'pago'; o.txHash = h; notify('pedido pago', `#${o.id}`);
      return send(200, { status: o.status });
      } finally { o.paying = false; }
    }
    return send(404, { error: 'nao encontrado' });
  }

  return createServer((req, res) => {
    // sessao simples por cookie (dados falsos; sem login)
    let sid = /(?:^|;\s*)sid=([0-9a-f]{32})/.exec(req.headers.cookie ?? '')?.[1];
    if (!sid) { sid = randomBytes(16).toString('hex'); res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax`); }
    handle(req, res, sid).catch(() => { if (!res.headersSent) res.writeHead(400).end('{"error":"requisicao invalida"}'); });
  });
}
