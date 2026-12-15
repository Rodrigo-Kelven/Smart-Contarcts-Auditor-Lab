// Aba Pools: mercado AMM com dezenas de pools, bots, e o detalhe de cada pool (todas as transacoes feitas nela).
// Dados: /api/market/* (cache do servidor, alimentado pelos eventos de cada bloco) + eventos SSE `pools` e `pooltx` (labES, do monitor.js).
// Usa globais do wallet.js: $, el, api, rpc, wallet, cfg, toast, waitReceipt, callData, readUint, short, walletHooks.
const ERC = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];
const RTR = ['function quote(address,address,uint256) view returns (uint256)', 'function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)',
  'function addLiquidity(address,address,uint256,uint256,address) returns (uint256)', 'function removeLiquidity(address,address,uint256,address) returns (uint256,uint256)'];
const MAXU = 2n ** 256n - 1n;
let dex = null, names = {}, sel = null, tx = { rows: [], total: 0, last: null }, sort = { key: 'volume', dir: -1 }, dexBusy = false;
const sym = (a) => dex?.tokens.find((t) => t.address.toLowerCase() === a.toLowerCase())?.symbol ?? short(a);
const fmt = (v) => { const n = Number(BigInt(v) / 10n ** 12n) / 1e6; return n >= 1000 ? n.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : n.toPrecision(4); };
const num = (x, d = 4) => Number(x).toLocaleString('pt-BR', { maximumFractionDigits: d });
const usd = (x) => `US$ ${Math.round(x).toLocaleString('pt-BR')}`;
const who = (a) => (a ? (names[a.toLowerCase()] ?? short(a)) : '—');
const hhmmss = (ts) => new Date(ts * 1000).toLocaleTimeString('pt-BR');
const dlog = (m, cls = '') => { const l = $('dex-log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${m}` })); };
const options = (sel, items) => { const keep = sel.value; sel.replaceChildren(...items.map(([v, t]) => el('option', { value: v, textContent: t }))); if ([...sel.options].some((o) => o.value === keep)) sel.value = keep; };

function spark(series, w = 120, h = 32) {
  const c = el('canvas', { width: w, height: h }), g = c.getContext('2d');
  if (series.length > 1) {
    const lo = Math.min(...series), hi = Math.max(...series), rng = hi - lo || 1;
    g.strokeStyle = series.at(-1) >= series[0] ? '#3fb950' : '#f85149'; g.lineWidth = 1.5; g.beginPath();
    series.forEach((v, i) => { const x = (i / (series.length - 1)) * (w - 2) + 1, y = h - 2 - ((v - lo) / rng) * (h - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }
  return c;
}
function lineChart(points, w = 640, h = 180) { // points: [{ts, price}]
  const c = el('canvas', { width: w, height: h, className: 'chart' }), g = c.getContext('2d');
  if (points.length < 2) { g.fillStyle = '#8b96a5'; g.fillText('poucos swaps para o gráfico', 12, 20); return c; }
  const ys = points.map((p) => p.price), lo = Math.min(...ys), hi = Math.max(...ys), rng = hi - lo || 1;
  g.strokeStyle = '#58a6ff'; g.lineWidth = 1.6; g.beginPath();
  points.forEach((p, i) => { const x = 50 + (i / (points.length - 1)) * (w - 60), y = h - 18 - ((p.price - lo) / rng) * (h - 34); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke(); g.fillStyle = '#8b96a5'; g.font = '11px monospace';
  g.fillText(hi.toPrecision(5), 2, 12); g.fillText(lo.toPrecision(5), 2, h - 20);
  g.fillText(hhmmss(points[0].ts), 50, h - 4); g.fillText(hhmmss(points.at(-1).ts), w - 70, h - 4);
  return c;
}

// ---------------------------------------------------------------- estrutura da aba
function buildPools() {
  const root = $('tab-pools');
  root.append(
    el('section', { className: 'wide', id: 'mk-status' }),
    el('div', { className: 'grid2' },
      el('section', {}, el('h2', { textContent: '🤖 Bots (massa de operações)' }),
        el('div', { className: 'form' },
          el('label', {}, 'Bots ', el('input', { id: 'bt-n', type: 'number', min: '1', max: '200', value: '50', oninput: () => { if (!$('bt-ms').dataset.touched) $('bt-ms').value = Math.max(3000, Number($('bt-n').value) * 30); } })),
          el('label', {}, 'Intervalo (ms) ', el('input', { id: 'bt-ms', type: 'number', min: '500', step: '500', value: '3000', oninput: () => { $('bt-ms').dataset.touched = '1'; } })),
          ...[['swap', 'swap', 55], ['add', '+liq', 10], ['remove', '-liq', 5], ['token', 'transf. token', 20], ['eth', 'transf. ETH', 10]].map(([k, t, v]) =>
            el('label', {}, `${t} `, el('input', { id: `bt-w-${k}`, type: 'number', min: '0', value: String(v), className: 'narrow' })))),
        el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Iniciar', onclick: () => bots('start') }), el('button', { type: 'button', className: 'ghost', textContent: 'Parar', onclick: () => bots('stop') })),
        el('div', { id: 'bt-st', className: 'mono', textContent: 'parados' }), el('pre', { id: 'bt-log', className: 'mono small' })),
      el('section', {}, el('h2', { textContent: '🪙 Criar e abastecer' }),
        el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Criar token', onclick: () => createToken() }), el('button', { type: 'button', className: 'ghost', textContent: 'Faucet (1.000 de cada token)', onclick: () => faucet() })),
        el('div', { className: 'row' }, el('select', { id: 'np-a' }), el('select', { id: 'np-b' }), el('button', { type: 'button', className: 'ghost', textContent: 'Criar pool', onclick: () => createPool() })),
        el('h2', { textContent: '👛 Meus tokens' }), el('table', { id: 'dex-bal' }))),
    el('section', { className: 'wide' },
      el('h2', {}, el('span', { id: 'pl-title', textContent: '🔎 Pools' }),
        el('span', { className: 'form inline' },
          el('input', { id: 'pl-q', placeholder: 'buscar token (ex.: XMR)', oninput: renderPools }),
          el('select', { id: 'pl-sort', onchange: () => { sort = { key: $('pl-sort').value, dir: -1 }; renderPools(); } },
            ...[['volume', 'volume'], ['tvl', 'TVL'], ['swaps', 'nº de swaps'], ['txs', 'nº de transações'], ['price', 'preço']].map(([v, t]) => el('option', { value: v, textContent: `ordenar: ${t}` }))))),
      el('div', { className: 'list', style: 'max-height:380px' }, el('table', { id: 'dex-pools' }))),
    el('section', { className: 'wide', id: 'pool-detail', hidden: true }),
    el('details', { className: 'wide' }, el('summary', { textContent: '🔄 Swap e 💧 Liquidez com a minha carteira' }),
      el('div', { className: 'grid2' },
        el('section', {}, el('h2', { textContent: 'Swap' }),
          el('select', { id: 'sw-from', onchange: quote }), el('input', { id: 'sw-amt', type: 'number', min: '0', value: '100', oninput: quote }),
          el('select', { id: 'sw-to', onchange: quote }), el('div', { id: 'sw-out', className: 'mono', textContent: 'cotação: -' }),
          el('label', {}, 'Slippage máx. (%) ', el('input', { id: 'sw-slip', type: 'number', min: '0', max: '50', value: '1', className: 'narrow' })),
          el('button', { type: 'button', textContent: 'Trocar', onclick: () => swap().catch((e) => dlog(`Erro: ${e.message}`, 'err')) })),
        el('section', {}, el('h2', { textContent: 'Liquidez' }),
          el('select', { id: 'lp-pool' }), el('input', { id: 'lp-amt', type: 'number', min: '0', value: '100' }),
          el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Adicionar', onclick: () => addLiq().catch((e) => dlog(`Erro: ${e.message}`, 'err')) }),
            el('button', { type: 'button', className: 'ghost', textContent: 'Remover tudo', onclick: () => removeLiq().catch((e) => dlog(`Erro: ${e.message}`, 'err')) })),
          el('div', { id: 'lp-info', className: 'mono' }))),
      el('pre', { className: 'mono small', id: 'dex-log' })));
}

// ---------------------------------------------------------------- tabela de pools
function renderPools() {
  if (!dex) return;
  const q = $('pl-q').value.trim().toLowerCase();
  const rows = dex.pools.filter((p) => !q || `${p.sym0}/${p.sym1}`.toLowerCase().includes(q)).sort((a, b) => (a[sort.key] - b[sort.key]) * sort.dir);
  $('pl-title').textContent = `🔎 Pools (${rows.length}${q ? ` de ${dex.pools.length}` : ''})`;
  $('dex-pools').replaceChildren(el('tr', {}, ...['Par', 'Preço', 'TVL', 'Volume', 'Swaps', 'Transações', 'Preço (série)'].map((h) => el('th', { textContent: h }))),
    ...rows.map((p) => { const tr = el('tr', { className: `click${p.pair === sel ? ' sel' : ''}`, onclick: () => openPool(p.pair) },
      el('td', { textContent: `${p.sym0}/${p.sym1}` }), el('td', { textContent: `${p.price.toPrecision(4)} ${p.sym1}` }), el('td', { textContent: usd(p.tvl) }),
      el('td', { textContent: usd(p.volume) }), el('td', { textContent: p.swaps }), el('td', { textContent: p.txs }), el('td', {}, spark(p.series))); return tr; }));
}
function mergePools(list) {
  if (!dex) return;
  for (const p of list) { const i = dex.pools.findIndex((x) => x.pair === p.pair); if (i < 0) dex.pools.push(p); else dex.pools[i] = p; }
  schedule();
}
let pending = false;
function schedule() { if (pending) return; pending = true; setTimeout(() => { pending = false; renderPools(); if (sel) renderDetailHead(); }, 700); }

// ---------------------------------------------------------------- detalhe da pool (todas as transacoes)
const TYPE_NAME = { swap: 'Swap', add: 'Adicionar liquidez', remove: 'Remover liquidez' };
const txDetail = (t) => (t.type === 'swap' ? `${num(t.in.amt)} ${t.in.sym} → ${num(t.out.amt)} ${t.out.sym}` : `${num(t.in.amt)} ${t.in.sym} + ${num(t.out.amt)} ${t.out.sym}`);
function txRow(t) {
  const hash = el('td', { className: 'mono click', title: 'copiar hash', textContent: `${t.hash.slice(0, 10)}…`, onclick: () => { navigator.clipboard?.writeText(t.hash); toast('Hash copiado'); } });
  return el('tr', { className: `tx-${t.type}` }, el('td', { textContent: hhmmss(t.ts) }), el('td', { textContent: `#${t.block}` }), el('td', { textContent: TYPE_NAME[t.type] }),
    el('td', { textContent: txDetail(t) }), el('td', { textContent: usd(t.usd) }),
    el('td', { className: 'click', title: 'filtrar por esta carteira', textContent: who(t.from ?? t.who), onclick: () => { $('tx-wallet').value = t.from ?? t.who; loadTxs(true); } }), hash);
}
function renderDetailHead() {
  const p = dex.pools.find((x) => x.pair === sel); if (!p) return;
  $('pd-stats').replaceChildren(...[['Preço', `${p.price.toPrecision(5)} ${p.sym1} por ${p.sym0}`], ['TVL', usd(p.tvl)], ['Volume', usd(p.volume)], ['Swaps', p.swaps], ['Transações', p.txs],
    [`Reserva ${p.sym0}`, fmt(p.r0)], [`Reserva ${p.sym1}`, fmt(p.r1)]].map(([k, v]) => el('div', { className: 'val stat' }, el('div', { className: 'mut', textContent: k }), el('b', { textContent: String(v) }))));
}
async function openPool(pair) {
  sel = pair; renderPools();
  const p = dex.pools.find((x) => x.pair === pair), box = $('pool-detail'); box.hidden = false;
  box.replaceChildren(
    el('h2', {}, el('span', { textContent: `📈 Pool ${p.sym0}/${p.sym1}` }), el('button', { type: 'button', className: 'ghost', textContent: 'fechar ✕', onclick: () => { sel = null; box.hidden = true; renderPools(); } })),
    el('div', { className: 'mono small mut', textContent: `par ${p.pair} · ${p.sym0} ${p.token0} · ${p.sym1} ${p.token1}` }),
    el('div', { id: 'pd-stats' }), el('div', { id: 'pd-chart' }),
    el('div', { className: 'form inline' },
      el('select', { id: 'tx-type', onchange: () => loadTxs(true) }, ...[['', 'todos os tipos'], ['swap', 'Swap'], ['add', 'Adicionar liquidez'], ['remove', 'Remover liquidez']].map(([v, t]) => el('option', { value: v, textContent: t }))),
      el('input', { id: 'tx-wallet', placeholder: 'carteira (endereço)', size: 44, onchange: () => loadTxs(true) }),
      el('button', { type: 'button', className: 'ghost', textContent: 'limpar filtros', onclick: () => { $('tx-type').value = ''; $('tx-wallet').value = ''; loadTxs(true); } }),
      el('span', { id: 'tx-count', className: 'mut' })),
    el('div', { className: 'list', style: 'max-height:460px' }, el('table', { id: 'pd-txs' })),
    el('button', { type: 'button', id: 'tx-more', className: 'ghost', textContent: 'carregar mais', onclick: () => loadTxs(false) }));
  renderDetailHead(); box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  const d = await (await fetch(`/api/market/pool/${pair}`)).json();
  if (sel === pair && d.series) $('pd-chart').replaceChildren(lineChart(d.series));
  await loadTxs(true);
}
async function loadTxs(reset) {
  if (!sel) return;
  const pair = sel;
  if (reset) tx = { rows: [], total: 0, last: null };
  const qs = new URLSearchParams({ limit: '50' });
  if ($('tx-type').value) qs.set('type', $('tx-type').value);
  if ($('tx-wallet').value.trim()) qs.set('wallet', $('tx-wallet').value.trim());
  if (!reset && tx.last) qs.set('before', tx.last);
  const d = await (await fetch(`/api/market/pool/${pair}/txs?${qs}`)).json();
  if (sel !== pair || !d.txs) return;
  tx.rows.push(...d.txs); tx.total = d.total; tx.last = tx.rows.at(-1)?.seq ?? tx.last;
  $('tx-more').hidden = d.txs.length < 50;
  drawTxs();
}
function drawTxs() {
  $('pd-txs').replaceChildren(el('tr', {}, ...['Hora', 'Bloco', 'Tipo', 'Detalhe', 'Valor', 'Carteira', 'Hash'].map((h) => el('th', { textContent: h }))), ...tx.rows.map(txRow));
  $('tx-count').textContent = `${tx.rows.length} exibidas de ${tx.total} transações na pool`;
}
// transacao nova (SSE): entra no topo se bate com os filtros
function liveTx(t) {
  if (t.pair !== sel || !$('pd-txs')) return;
  const ty = $('tx-type').value, w = $('tx-wallet').value.trim().toLowerCase();
  if (tx.rows.some((r) => r.seq === t.seq)) return;
  tx.total++;
  if ((!ty || t.type === ty) && (!w || t.who === w || t.from === w)) { tx.rows.unshift(t); if (tx.rows.length > 1000) tx.rows.pop(); drawTxs(); }
  else $('tx-count').textContent = `${tx.rows.length} exibidas de ${tx.total} transações na pool`;
}

// ---------------------------------------------------------------- estado, bots e negociacao
async function refreshDex() {
  if (dexBusy) return;
  dexBusy = true;
  try {
    const d = (await api('/api/market/state')).data;
    const st = $('mk-status');
    if (d.status !== 'ready') {
      st.replaceChildren(el('h2', { textContent: d.status === 'error' ? '❌ Mercado' : '⏳ Preparando o mercado' }), el('div', { className: 'mono', textContent: d.status === 'error' ? `erro: ${d.error}` : `${d.step || 'aguardando'}… (primeira vez: 1 a 2 min; depois o mercado é reaproveitado)` }));
      st.hidden = false; setTimeout(refreshDex, 2500); return;
    }
    st.hidden = true; dex = d;
    names = { ...names, ...(await (await fetch('/api/labels')).json()) };
    options($('sw-from'), d.tokens.map((t) => [t.address, t.symbol])); options($('sw-to'), d.tokens.map((t) => [t.address, t.symbol]));
    options($('np-a'), d.tokens.map((t) => [t.address, t.symbol])); options($('np-b'), d.tokens.map((t) => [t.address, t.symbol]));
    if (!$('sw-to').dataset.init) { $('sw-to').selectedIndex = 1; $('np-b').selectedIndex = 1; $('sw-to').dataset.init = '1'; }
    options($('lp-pool'), d.pools.map((p) => [p.pair, `${p.sym0}/${p.sym1}`]));
    renderPools();
    if (wallet) {
      const rows = await Promise.all(d.tokens.slice(0, 12).map(async (t) => [t.symbol, fmt(await readUint(t.address, ERC, 'balanceOf', [wallet.address]))]));
      $('dex-bal').replaceChildren(...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: c })))));
      const p = d.pools.find((x) => x.pair === $('lp-pool').value);
      if (p) $('lp-info').textContent = `Meu LP: ${fmt(await readUint(p.pair, ERC, 'balanceOf', [wallet.address]))}`;
    }
    await quote();
  } catch (e) { $('mk-status').hidden = false; $('mk-status').replaceChildren(el('div', { className: 'mono', textContent: `mercado indisponível: ${e.message}` })); } finally { dexBusy = false; }
}
async function bots(action) {
  dlog(action === 'start' ? 'Iniciando bots (a preparação roda em segundo plano)…' : 'Parando bots…');
  const weights = Object.fromEntries(['swap', 'add', 'remove', 'token', 'eth'].map((k) => [k, Number($(`bt-w-${k}`).value)]));
  const { data } = await api('/api/market/bots', { action, count: Number($('bt-n').value), intervalMs: Number($('bt-ms').value), weights });
  if (data.error) dlog(`Erro: ${data.error}`, 'err'); else showBots(data);
}
function showBots(b) {
  $('bt-st').textContent = b.running ? `▶ ${b.phase} · ${b.count} bots · ${b.sent} tx · ${b.failed} falhas · ${b.skipped} puladas · ~${b.perMin} tx/min` : `⏹ ${b.phase.startsWith('erro') ? b.phase : 'parados'} (máx. ${b.max} bots)`;
  $('bt-log').textContent = b.recent.join('\n');
}
async function quote() {
  if (!dex || $('sw-from').value === $('sw-to').value) return ($('sw-out').textContent = 'escolha tokens diferentes');
  try {
    const amt = ethers.parseEther(String($('sw-amt').value || '0'));
    const out = await readUint(dex.router, RTR, 'quote', [$('sw-from').value, $('sw-to').value, amt]);
    $('sw-out').textContent = `você recebe ≈ ${fmt(out)} ${sym($('sw-to').value)}`; return out;
  } catch { $('sw-out').textContent = 'sem pool para este par'; return null; }
}
async function send(to, abi, fn, args, gas = '0x7a120') { const h = await wallet.send({ to, data: callData(abi, fn, args), gas }); dlog(`Tx ${fn}: ${short(h)}`); const r = await waitReceipt(h, dlog); if (r.status !== '0x1') throw new Error(`${fn} reverteu`); }
const need = () => { if (!wallet) { toast('Conecte uma carteira'); throw new Error('sem carteira'); } };
async function approveIf(token, spender, amount) {
  if (await readUint(token, ERC, 'allowance', [wallet.address, spender]) < amount) { dlog('Aprovando token…'); await send(token, ERC, 'approve', [spender, MAXU]); }
}
async function swap() {
  need(); const [tin, tout] = [$('sw-from').value, $('sw-to').value], amt = ethers.parseEther(String($('sw-amt').value || '0'));
  const out = await quote(); if (!out) throw new Error('sem cotação');
  const min = out * BigInt(Math.round((100 - Number($('sw-slip').value)) * 100)) / 10000n;
  await approveIf(tin, dex.router, amt);
  dlog(`Trocando ${$('sw-amt').value} ${sym(tin)} (mín. ${fmt(min)} ${sym(tout)})`);
  await send(dex.router, RTR, 'swapExactTokensForTokens', [amt, min, tin, tout, wallet.address, BigInt(Math.floor(Date.now() / 1000) + 3600)]);
  dlog('Swap concluído.', 'ok'); refreshDex(); refreshBalance().catch(() => {});
}
async function addLiq() {
  need(); const p = dex.pools.find((x) => x.pair === $('lp-pool').value), a0 = ethers.parseEther(String($('lp-amt').value || '0'));
  const a1 = a0 * BigInt(p.r1) / BigInt(p.r0); // proporcional as reservas atuais
  await approveIf(p.token0, dex.router, a0); await approveIf(p.token1, dex.router, a1);
  dlog(`Adicionando ${fmt(a0)} ${p.sym0} + ${fmt(a1)} ${p.sym1}`);
  await send(dex.router, RTR, 'addLiquidity', [p.token0, p.token1, a0, a1, wallet.address]); dlog('Liquidez adicionada.', 'ok'); refreshDex();
}
async function removeLiq() {
  need(); const p = dex.pools.find((x) => x.pair === $('lp-pool').value), lp = await readUint(p.pair, ERC, 'balanceOf', [wallet.address]);
  if (!lp) throw new Error('você não tem LP nesta pool');
  await approveIf(p.pair, dex.router, lp);
  await send(dex.router, RTR, 'removeLiquidity', [p.token0, p.token1, lp, wallet.address]); dlog('Liquidez removida.', 'ok'); refreshDex();
}
async function createToken() { dlog('Criando token (aguarde o bloco)…'); const { data } = await api('/api/market/token/new', {}); dlog(data.error ? `Erro: ${data.error}` : `Token ${data.symbol} criado.`, data.error ? 'err' : 'ok'); refreshDex(); }
async function createPool() {
  const [a, b] = [$('np-a').value, $('np-b').value]; if (a === b) return toast('Escolha tokens diferentes');
  dlog('Criando pool (aguarde o bloco)…'); const { data } = await api('/api/market/pool/new', { a, b }); dlog(data.error ? `Erro: ${data.error}` : 'Pool criada.', data.error ? 'err' : 'ok'); refreshDex();
}
async function faucet() { need(); dlog('Faucet: 1.000 de cada token…'); const { data } = await api('/api/market/faucet', { to: wallet.address }); dlog(data.error ? `Erro: ${data.error}` : `Recebido: ${data.minted.length} tokens`, data.error ? 'err' : 'ok'); refreshDex(); }

buildPools();
labES.addEventListener('pools', (e) => mergePools(JSON.parse(e.data)));
labES.addEventListener('pooltx', (e) => liveTx(JSON.parse(e.data)));
walletHooks.push(() => { if (dex) refreshDex(); });
refreshDex();
setInterval(() => { if (!$('tab-pools').hidden) { api('/api/market/bots').then((r) => r.data.recent && showBots(r.data)).catch(() => {}); if (wallet) refreshDex(); } }, 3000);
