// Aba Monitor: blocos, transacoes, mempool, alertas (SSE /events). Em IIFE para nao colidir com wallet.js/pools.js.
(() => {
const $ = (id) => document.getElementById(id);
const short = (s) => (/^0x[0-9a-f]{40}$/i.test(s) ? s.slice(0, 8) + '…' + s.slice(-4) : s);
function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const st = { txCount: 0, alerts: 0, times: [] };

function row(parts, cls) { const r = h('div', 'row ' + (cls || '')); parts.forEach(([t, c, g]) => r.append(h('span', (c || '') + (g ? ' grow' : ''), t))); return r; }
function prepend(el, node, max = 200) { el.prepend(node); while (el.children.length > max) el.lastChild.remove(); }

function addAlert(a, silent) {
  st.alerts++; $('s-alerts').textContent = st.alerts;
  const d = h('div', 'alert ' + a.severity);
  d.append(h('div', a.severity, `[${a.severity.toUpperCase()}] ${a.type}: ${a.title}`), h('div', 'mut', `bloco ${a.block} · ${new Date(a.time).toLocaleTimeString()}`), h('div', null, a.detail));
  prepend($('alerts'), d, 100);
}
function addTx(t) {
  st.txCount++; $('s-tx').textContent = st.txCount;
  const eth = BigInt(t.value) ? ` ${(Number(BigInt(t.value)) / 1e18).toFixed(3)} ETH` : '';
  prepend($('txs'), row([[`#${t.block}`, 'mut'], [t.status === 'success' ? '✓' : '✗ revert', t.status === 'success' ? 'ok' : 'fail'], [t.kind + eth], [`${short(t.from)} → ${short(t.to ?? '(criação)')}`, 'mut', true], [`gas ${t.gas}`, 'mut']]));
}
function addBlock(b) {
  st.times.push(b.timestamp); if (st.times.length > 30) st.times.shift();
  if (st.times.length > 1) $('s-bt').textContent = ((st.times.at(-1) - st.times[0]) / (st.times.length - 1)).toFixed(1) + ' s';
  $('s-head').textContent = b.number;
  const pct = Number(BigInt(b.gasUsed) * 100n / BigInt(b.gasLimit || 1));
  prepend($('blocks'), row([[`#${b.number}`, 'info'], [`${b.txs} tx`], [`gás ${pct}%`, 'mut'], [b.hash.slice(0, 14) + '…', 'mut', true]]), 100);
}
// ---- consenso REAL (Beacon API da rede multi-node)
function drawBeacon(b) {
  if (!b) return;
  const box = $('vals'); box.replaceChildren();
  const kv = (k, v) => { const r = h('div', 'row'); r.append(h('span', 'mut grow', k), h('span', null, String(v ?? '-'))); box.append(r); };
  kv('slot / época', `${b.slot} / ${b.epoch}  (${b.slotsPerEpoch} slots por época)`);
  kv('proponente do slot', `validador #${b.proposer}`);
  kv('atestações no bloco', b.attestations);
  kv('validadores ativos', `${b.validators.active} de ${b.validators.total}`);
  kv('época justificada / finalizada', `${b.justified} / ${b.finalized}`);
  kv('peers do nó de consenso', b.peers);
  kv('cliente', b.client);
  kv('sincronizando', b.syncing ? 'sim' : 'não');
  $('fin').textContent = b.epoch - b.finalized <= 4 ? `Finalização: época ${b.finalized} (cabeça na época ${b.epoch}, atraso ${b.epoch - b.finalized})` : 'ATENÇÃO: sem finalização (menos de 2/3 dos validadores atestando)';
}
function drawState(s) {
  if (!s) return;
  const n = $('node'); n.replaceChildren();
  const kv = (k, v) => { const r = h('div', 'row'); r.append(h('span', 'mut grow', k), h('span', null, String(v ?? '-'))); n.append(r); };
  kv('cliente', s.node.client); kv('chain id', s.node.chainId); kv('RPC', s.node.rpc); kv('peers (rede)', s.node.peers);
  kv('gas price (wei)', s.node.gasPrice); kv('tx pendentes', s.node.pending); kv('consenso', s.beacon ? 'PoS (LMD-GHOST + Casper FFG)' : 'Beacon API indisponível');
  drawBeacon(s.beacon);
  const p = $('proto'); p.replaceChildren();
  if (!s.protocol) { p.textContent = 'protocolo não encontrado (suba o ./lab/lab.sh)'; return; }
  const t = h('table'); const add = (a, b, c) => { const r = h('tr'); [a, b, c].forEach((x) => r.append(h('td', null, x ?? ''))); t.append(r); };
  add('Pool A/B', `A ${s.protocol.pool.tokenA}`, `B ${s.protocol.pool.tokenB}`);
  add('Preço spot (B por A)', s.protocol.pool.priceBinA?.toFixed(4), '');
  s.protocol.lends.forEach((l) => add(l.name, `caixa ${l.cash}`, `dívida ${l.borrows}`));
  s.protocol.vaults.forEach((v) => add(v.name, `ativos ${v.assets}`, ''));
  p.append(t);
}
async function loadCampaign() {
  const c = await (await fetch('/api/campaign')).json(); const box = $('camp');
  if (!c) { box.textContent = 'rode ./lab/campaign.sh para gerar o relatório'; return; }
  box.replaceChildren();
  const rows = c.resultados; const scales = [...new Set(rows.map((r) => r.escala))];
  const usd = (r, k) => r[k] * (r.ativo === 'ETH' ? c.nocional_usd.eth : c.nocional_usd.token);
  const t = h('table'); const hd = h('tr'); ['Escala', 'Perda sem proteção', 'Perda com proteção'].forEach((x) => hd.append(h('th', null, x))); t.append(hd);
  scales.forEach((s) => { const rs = rows.filter((r) => r.escala === s); const r = h('tr');
    [`${s}x`, '$' + Math.round(rs.reduce((a, x) => a + usd(x, 'perda_vulneravel'), 0)).toLocaleString('pt-BR'), '$' + Math.round(rs.reduce((a, x) => a + usd(x, 'perda_protegida'), 0)).toLocaleString('pt-BR')].forEach((x) => r.append(h('td', null, x))); t.append(r); });
  box.append(t, h('div', 'mut', `${c.file} · USD nocional (ETH ${c.nocional_usd.eth}, token ${c.nocional_usd.token}), não são cotações`));
}
// ---- mempool (ao vivo; idade recalculada a cada segundo no navegador)
let pool = null;
function drawMempool() {
  if (!pool) return;
  $('s-mp').textContent = pool.txs.length; $('mp-src').textContent = pool.source;
  const pr = $('mp-pairs'); pr.replaceChildren();
  pool.pairs.forEach((p) => { const d = h('div', 'alert', `[ALTA] Front/back-run pendente: ${p.attacker} cerca a troca de ${p.victim} (${short(p.front)} / ${short(p.back)})`); pr.append(d); });
  const t = h('table'); const hd = h('tr');
  ['Hash', 'De', 'Para', 'Tipo', 'Gas price', 'Max fee', 'Gorjeta (gwei)', 'Idade'].forEach((x) => hd.append(h('th', null, x))); t.append(hd);
  pool.txs.forEach((x) => {
    const r = h('tr', x.sandwich ? 'sand' : x.fn === 'swapExactTokensForTokens' ? 'swap' : '');
    const f = (v) => (v == null ? '-' : v.toFixed(3));
    [short(x.hash.slice(0, 10)), short(x.from), short(x.to ?? '(criação)'), x.kind + (x.sandwich ? ` [${x.sandwich}]` : '') + (x.queued ? ' (fila)' : ''), f(x.gasPrice), f(x.maxFee), f(x.priorityFee), ((Date.now() - x.firstSeen) / 1000).toFixed(0) + ' s']
      .forEach((c) => r.append(h('td', null, c)));
    t.append(r);
  });
  $('mp').replaceChildren(t);
}
setInterval(drawMempool, 1000);
// ---- SSE
const es = new EventSource('/events'); window.labES = es;
es.onopen = () => { $('conn').textContent = 'painel conectado'; };
es.onerror = () => { $('conn').textContent = 'painel desconectado…'; };
es.addEventListener('hello', (e) => {
  const d = JSON.parse(e.data);
  ['alerts', 'blocks', 'txs'].forEach((i) => $(i).replaceChildren()); Object.assign(st, { txCount: 0, alerts: 0, times: [] });
  d.alerts.toReversed().forEach(addAlert); d.blocks.toReversed().forEach(addBlock); d.txs.toReversed().forEach(addTx); drawState(d.state); pool = d.mempool; drawMempool();
});
es.addEventListener('block', (e) => { const d = JSON.parse(e.data); addBlock(d.block); d.txs.forEach(addTx); });
es.addEventListener('mempool', (e) => { pool = JSON.parse(e.data); drawMempool(); });
es.addEventListener('alert', (e) => addAlert(JSON.parse(e.data)));
es.addEventListener('state', (e) => drawState(JSON.parse(e.data)));
es.addEventListener('reset', () => { $('conn').textContent = 'chain restaurada (revert)'; });
es.addEventListener('head', (e) => { const d = JSON.parse(e.data); if (!d.ok) $('conn').textContent = 'sem RPC: ' + d.error; else if ($('conn').textContent.startsWith('sem RPC')) $('conn').textContent = 'painel conectado'; });
$('reload').onclick = loadCampaign; loadCampaign();
})();
