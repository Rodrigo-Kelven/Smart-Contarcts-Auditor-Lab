// Aba Swap/Pool (estilo Uniswap): Explorar (tokens/pools), Swap e Liquidez com a carteira conectada.
// Le o estado em /api/market/state (servidor/conta #0 criam tokens e pools); a carteira assina approve/swap/liquidez.
// Usa globais do app.js: $, el, api, rpc, wallet, cfg, toast, waitReceipt, callData, readUint, short.
const ERC = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];
const RTR = ['function quote(address,address,uint256) view returns (uint256)', 'function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)',
  'function addLiquidity(address,address,uint256,uint256,address) returns (uint256)', 'function removeLiquidity(address,address,uint256,address) returns (uint256,uint256)'];
const PAIR_ABI = ['function totalSupply() view returns (uint256)'];
const MAXU = 2n ** 256n - 1n;
let dex = null, dexBusy = false;
const sym = (a) => dex.tokens.find((t) => t.address.toLowerCase() === a.toLowerCase())?.symbol ?? short(a);
const fmt = (v) => { const n = Number(BigInt(v) / 10n ** 12n) / 1e6; return n >= 1000 ? n.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : n.toPrecision(4); };
const usd = (x) => `US$ ${Math.round(x).toLocaleString('pt-BR')}`;
const dlog = (m, cls = '') => { const l = $('dex-log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${m}` })); };

function spark(series) {
  const c = el('canvas', { width: 180, height: 52 }), g = c.getContext('2d');
  if (series.length > 1) {
    const lo = Math.min(...series), hi = Math.max(...series), rng = hi - lo || 1;
    g.strokeStyle = series.at(-1) >= series[0] ? '#1a9c52' : '#ea1d2c'; g.lineWidth = 2; g.beginPath();
    series.forEach((v, i) => { const x = (i / (series.length - 1)) * 178 + 1, y = 50 - ((v - lo) / rng) * 48; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }
  return c;
}
const options = (sel, items, label) => { const keep = sel.value; sel.replaceChildren(...items.map(([v, t]) => el('option', { value: v, textContent: t }))); if ([...sel.options].some((o) => o.value === keep)) sel.value = keep; };

function buildDex() {
  const root = $('swap-root');
  root.append(el('div', { className: 'dex' },
    el('section', { className: 'card wide', id: 'dex-explore' }, el('h3', { textContent: '🔎 Explorar pools' }), el('table', { id: 'dex-pools' }),
      el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Criar token', onclick: () => createToken() }), el('button', { type: 'button', className: 'ghost', textContent: 'Pegar tokens de teste (faucet)', onclick: () => faucet() }))),
    el('section', { className: 'card' }, el('h3', { textContent: '🔄 Swap' }),
      el('select', { id: 'sw-from', onchange: quote }), el('input', { id: 'sw-amt', type: 'number', min: '0', value: '100', placeholder: 'quantidade', oninput: quote }),
      el('select', { id: 'sw-to', onchange: quote }), el('div', { id: 'sw-out', className: 'mono', textContent: 'cotação: -' }),
      el('label', {}, 'Slippage máx. (%) ', el('input', { id: 'sw-slip', type: 'number', min: '0', max: '50', value: '1' })),
      el('button', { type: 'button', textContent: 'Trocar', onclick: () => swap().catch((e) => dlog(`Erro: ${e.message}`, 'err')) })),
    el('section', { className: 'card' }, el('h3', { textContent: '💧 Liquidez' }),
      el('select', { id: 'lp-pool' }), el('input', { id: 'lp-amt', type: 'number', min: '0', value: '100', placeholder: 'quantidade do 1º token' }),
      el('div', { className: 'row' },
        el('button', { type: 'button', textContent: 'Adicionar', onclick: () => addLiq().catch((e) => dlog(`Erro: ${e.message}`, 'err')) }),
        el('button', { type: 'button', className: 'ghost', textContent: 'Remover tudo', onclick: () => removeLiq().catch((e) => dlog(`Erro: ${e.message}`, 'err')) })),
      el('div', { id: 'lp-info', className: 'mono' }),
      el('hr'), el('b', { textContent: 'Nova pool' }), el('select', { id: 'np-a' }), el('select', { id: 'np-b' }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Criar pool', onclick: () => createPool() })),
    el('section', { className: 'card' }, el('h3', { textContent: '🤖 Bots (massa de operações)' }),
      el('label', {}, 'Quantidade de bots ', el('input', { id: 'bt-n', type: 'number', min: '1', value: '20' })),
      el('label', {}, 'Intervalo entre ações (ms) ', el('input', { id: 'bt-ms', type: 'number', min: '500', step: '500', value: '3000' })),
      el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Iniciar', onclick: () => bots('start') }), el('button', { type: 'button', className: 'ghost', textContent: 'Parar', onclick: () => bots('stop') })),
      el('div', { id: 'bt-st', className: 'mono', textContent: 'parados' }), el('pre', { id: 'bt-log', className: 'mono' })),
    el('section', { className: 'card' }, el('h3', { textContent: '👛 Meus tokens' }), el('table', { id: 'dex-bal' })),
    el('section', { className: 'card wide' }, el('h3', { textContent: '📜 Atividade recente' }), el('pre', { className: 'mono', id: 'dex-feed' }), el('h3', { textContent: 'Log' }), el('pre', { className: 'mono', id: 'dex-log' }))));
}

async function refreshDex() {
  if (cfg.payment !== 'chain' || dexBusy) return;
  dexBusy = true;
  try {
    api('/api/market/bots').then((r) => r.data.recent && showBots(r.data)).catch(() => {});
    dex = (await api('/api/market/state')).data; if (dex.error) throw new Error(dex.error);
    const pools = $('dex-pools');
    pools.replaceChildren(el('tr', {}, ...['Par', 'Preço', 'TVL', 'Volume', 'Swaps', 'Preço (série)'].map((h) => el('th', { textContent: h }))),
      ...dex.pools.map((p) => el('tr', {}, el('td', { textContent: `${sym(p.token0)}/${sym(p.token1)}` }), el('td', { textContent: `${p.price.toPrecision(4)} ${sym(p.token1)}` }), el('td', { textContent: usd(p.tvl) }),
        el('td', { textContent: usd(p.volume) }), el('td', { textContent: p.swaps }), el('td', {}, spark(p.series)))));
    const toks = dex.tokens.map((t) => [t.address, t.symbol]);
    for (const id of ['sw-from', 'sw-to', 'np-a', 'np-b']) options($(id), toks);
    if (!$('sw-to').dataset.init) { $('sw-to').selectedIndex = 1; $('np-b').selectedIndex = 1; $('sw-to').dataset.init = '1'; }
    options($('lp-pool'), dex.pools.map((p) => [p.pair, `${sym(p.token0)}/${sym(p.token1)}`]));
    $('dex-feed').textContent = dex.feed.map((f) => `bloco ${f.block} · ${f.kind === 'swap' ? 'swap' : f.kind === 'add' ? '+liq' : '-liq'} ${f.pool} · ${short(f.who)} · ${f.detail}`).join('\n') || 'sem atividade ainda';
    if (wallet) {
      const rows = await Promise.all(dex.tokens.map(async (t) => [t.symbol, fmt(await readUint(t.address, ERC, 'balanceOf', [wallet.address]))]));
      $('dex-bal').replaceChildren(...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: c })))));
      const p = dex.pools.find((x) => x.pair === $('lp-pool').value);
      if (p) $('lp-info').textContent = `Meu LP: ${fmt(await readUint(p.pair, ERC, 'balanceOf', [wallet.address]))}`;
    }
    await quote();
  } catch (e) { $('dex-feed').textContent = `mercado indisponível: ${e.message}`; } finally { dexBusy = false; }
}
async function bots(action) {
  dlog(action === 'start' ? 'Iniciando bots (financiando carteiras, aguarde)…' : 'Parando bots…');
  const { data } = await api('/api/market/bots', { action, count: Number($('bt-n').value), intervalMs: Number($('bt-ms').value) });
  if (data.error) dlog(`Erro: ${data.error}`, 'err'); else showBots(data);
}
function showBots(b) {
  $('bt-st').textContent = b.running ? `▶ ${b.count} bots · ${b.sent} tx enviadas · ${b.failed} falhas · ~${b.perMin} tx/min (máx. ${b.max})` : `⏹ parados (máx. ${b.max} bots)`;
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
  dlog(`Adicionando ${fmt(a0)} ${sym(p.token0)} + ${fmt(a1)} ${sym(p.token1)}`);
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
async function faucet() { need(); dlog('Faucet: 1.000 de cada token…'); const { data } = await api('/api/market/faucet', { to: wallet.address }); dlog(data.error ? `Erro: ${data.error}` : `Recebido: ${data.minted.join(', ')}`, data.error ? 'err' : 'ok'); refreshDex(); }

if ($('swap-root')) {
  buildDex();
  fetch('/api/config').then((r) => r.json()).then((c) => {
    if (c.payment !== 'chain') { $('swap-root').replaceChildren(el('p', { textContent: 'O mercado exige a chain (SHOP_PAYMENT=chain).' })); return; }
    refreshDex(); setInterval(() => { if (!$('tab-swap').hidden) refreshDex(); }, 6000);
  });
  $('tabs')?.addEventListener('click', (e) => { if (e.target.dataset?.tab === 'swap') refreshDex(); });
}
