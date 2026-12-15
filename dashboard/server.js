// Painel do laboratorio: acompanha a rede LOCAL (multi-node) e transmite blocos, transacoes, estado do protocolo e alertas
// de ataque para o navegador (SSE). Alem de observar, hospeda o mercado AMM (muitas pools + bots), as paginas de cada pool
// e os ataques do laboratorio: enviam tx com as contas da mnemonica PUBLICA (#0 faucet, #9 Eve) ou com a carteira do visitante.
// Escuta apenas em 127.0.0.1 e recusa requisicoes cujo Host/Origin nao sejam o proprio painel.
//
// Variaveis: RPC_URL e CHAIN_ID (do chain.env), DASH_PORT (8787),
// BEACON_URL (Beacon API da rede multi-node: slots/epocas/validadores REAIS).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  createPublicClient, decodeFunctionData, defineChain, formatUnits, http, parseAbi, parseEventLogs,
} from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { chainClients, makeBatcher } from './lib/chain.js';
import { allowedRequest, readBody, send as sendJson, session } from './lib/http.js';
import { createMarket } from './lib/market.js';
import { createBots } from './lib/bots.js';
import { createAttacks } from './lib/attacks.js';

const env = process.env;
// RPC_URL e CHAIN_ID vem do chain.env (./lab/chain-up.sh); sem padrao de dev node.
if (!env.RPC_URL || !env.CHAIN_ID) { console.error('[erro] defina RPC_URL e CHAIN_ID (use os scripts ./lab/*.sh, que leem o chain.env).'); process.exit(1); }
// Guarda de escopo (copia de shop/app/guard.js): so opera em RPC local 127.0.0.1/localhost.
function localUrl(value, what) {
  let u; try { u = new URL(value); } catch { u = null; }
  if (!u || !['http:', 'https:'].includes(u.protocol) || !['127.0.0.1', 'localhost'].includes(u.hostname)) {
    console.error(`[erro] ${what} '${value}' recusada: este laboratorio so opera em 127.0.0.1/localhost.`); process.exit(1);
  }
  return u.href.replace(/\/$/, '');
}
const RPC_URL = localUrl(env.RPC_URL, 'RPC_URL');
const CHAIN_ID = Number(env.CHAIN_ID);
const PORT = Number(env.DASH_PORT ?? 8787);
const BEACON_URL = env.BEACON_URL ?? '';
const MNEMONIC = 'test test test test test test test test test test test junk'; // PUBLICA (Foundry)
const root = join(import.meta.dirname, '..');
const HISTORY = 300, TX_HISTORY = 1000; // com centenas de bots um bloco tem ~100 tx

// ---------------------------------------------------------------- ABIs (so o que o painel decodifica)
const abi = parseAbi([
  'function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256)',
  'function addLiquidity(address,address,uint256,uint256,address)',
  'function removeLiquidity(address,address,uint256,address)',
  'function supply(uint256)', 'function withdraw(uint256)', 'function depositCollateral(uint256)',
  'function withdrawCollateral(uint256)', 'function borrow(uint256)', 'function repay(uint256)',
  'function liquidate(address,uint256)', 'function deposit(uint256,address)',
  'function redeem(uint256,address,address)', 'function transfer(address,uint256)',
  'function approve(address,uint256)', 'function mint(address,uint256)', 'function withdrawAll()',
  'function update()', 'function attack(uint256)', 'function claimReward()',
]);
const events = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'event Swap(address indexed to, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out)',
  'event Borrowed(address indexed user, uint256 amount)',
  'event Liquidated(address indexed liquidator, address indexed user, uint256 repaid, uint256 seized)',
  'event Withdrawn(address indexed user, uint256 amount)',
  'event WithdrawnAll(address indexed to, uint256 amount)',
]);
const stateAbi = parseAbi([
  'function getPair(address,address) view returns (address)',
  'function getReserves() view returns (uint256,uint256,uint256)',
  'function token0() view returns (address)',
  'function cash() view returns (uint256)',
  'function totalBorrows() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
]);

const KIND = {
  swapExactTokensForTokens: 'Swap', addLiquidity: 'Liquidez +', removeLiquidity: 'Liquidez -',
  supply: 'Emprestimo: supply', withdraw: 'Saque', depositCollateral: 'Colateral +',
  withdrawCollateral: 'Colateral -', borrow: 'Emprestimo: borrow', repay: 'Emprestimo: repay',
  liquidate: 'Liquidacao', deposit: 'Deposito', redeem: 'Resgate', transfer: 'Transferencia token',
  approve: 'Approve', mint: 'Mint', withdrawAll: 'Saque total', update: 'Atualiza TWAP',
  attack: 'Ataque (contrato)', claimReward: 'Isca de phishing',
};

// ---------------------------------------------------------------- rotulos de enderecos
const labels = new Map(); // endereco(minusculo) -> nome
const roles = new Map(); // endereco -> 'reentrancyVault' | 'treasury' | 'vault'
function label(a) { return a ? labels.get(a.toLowerCase()) ?? null : null; }
for (let i = 0; i < 30; i++) {
  const a = mnemonicToAccount(MNEMONIC, { addressIndex: i }).address.toLowerCase();
  labels.set(a, i >= 10 ? `Bot #${i - 9} (conta ${i})` : `Conta #${i}`);
}
for (let i = 100; i < 100 + 200; i++) labels.set(mnemonicToAccount(MNEMONIC, { addressIndex: i }).address.toLowerCase(), `Bot mercado #${i - 99}`); // bots do mercado (lib/bots.js)
const creators = new Map(); // contrato -> quem criou (vistos enquanto o painel roda)
let tokenA; let tokenB; let factory; const lends = []; const vaults = [];
function loadBroadcast() {
  const read = (s) => {
    try {
      return JSON.parse(readFileSync(join(root, 'broadcast', s, String(CHAIN_ID), 'run-latest.json'), 'utf8'))
        .transactions.filter((t) => t.transactionType === 'CREATE');
    } catch { return []; }
  };
  const seen = {};
  for (const t of [...read('Deploy.s.sol'), ...read('DeployProtocol.s.sol')]) {
    const n = seen[t.contractName] = (seen[t.contractName] ?? 0) + 1;
    const addr = t.contractAddress.toLowerCase();
    let name = t.contractName;
    if (name === 'MiniLend') name += n === 1 ? ' (spot, vulneravel)' : ' (TWAP, corrigido)';
    else if (name === 'MockERC20') name = n === 1 ? 'Token A' : n === 2 ? 'Token B' : `${name} #${n}`;
    labels.set(addr, name);
    if (t.contractName === 'MiniLend') lends.push({ addr: t.contractAddress, name, vulnerable: n === 1 });
    if (t.contractName.startsWith('MiniVault')) { vaults.push({ addr: t.contractAddress, name }); roles.set(addr, 'vault'); }
    if (t.contractName === 'ReentrancyVault' || t.contractName === 'ReentrancyVaultFixed') roles.set(addr, 'reentrancyVault');
    if (t.contractName === 'UnprotectedTreasury' || t.contractName === 'UnprotectedTreasuryFixed') roles.set(addr, 'treasury');
    if (t.contractName === 'MiniSwapFactory') factory = t.contractAddress;
    if (name === 'Token A') tokenA = t.contractAddress;
    if (name === 'Token B') tokenB = t.contractAddress;
  }
}

// ---------------------------------------------------------------- cliente
const chain = defineChain({
  id: CHAIN_ID, name: 'lab', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const pub = createPublicClient({ chain, transport: http(RPC_URL) });
const writer = chainClients({ rpcUrl: RPC_URL, chainId: CHAIN_ID });
const fmt = (v, d = 2) => Number(formatUnits(v, 18)).toFixed(d);
const json = (o) => JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v));

// ---------------------------------------------------------------- memoria e SSE
const hist = { blocks: [], txs: [], alerts: [] };
const clients = new Set();
function push(list, item) { list.unshift(item); if (list.length > HISTORY) list.pop(); }
function send(type, data) {
  const msg = `event: ${type}\ndata: ${json(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
function alert(a) {
  const item = { time: Date.now(), ...a };
  push(hist.alerts, item);
  send('alert', item);
}

// ---------------------------------------------------------------- mercado, bots e ataques (lib/)
const labBatch = makeBatcher(writer);
const market = createMarket({ chain: writer, labBatch, emit: send, file: join(import.meta.dirname, `.market-${CHAIN_ID}.json`) });
const bots = createBots({ chain: writer, market });
const attacks = createAttacks({ chain: writer, labBatch, defaultMode: env.DASH_MODE === 'fixed' ? 'fixed' : 'vulnerable' });
let labeled = 0;
function labelMarket() { // da nome (simbolo) a tokens e pools do mercado nas tabelas do monitor
  if (labeled === market.m.tokens.length + market.m.pairs.length) return;
  for (const t of market.m.tokens) if (t.address) labels.set(t.address.toLowerCase(), `${t.symbol} (token)`);
  for (const p of market.m.pairs) labels.set(p.pair.toLowerCase(), `Pool ${market.tok(p.token0)?.symbol}/${market.tok(p.token1)?.symbol}`);
  if (market.m.router) labels.set(market.m.router.toLowerCase(), 'Router (mercado)');
  labeled = market.m.tokens.length + market.m.pairs.length;
}
const codeCache = new Map(); // endereco -> e contrato? (so guarda "sim": EOA pode virar contrato por EIP-7702)

// ---------------------------------------------------------------- processamento de blocos
function decodeTx(tx) {
  if (!tx.to) return { kind: 'Deploy de contrato', fn: null, args: [] };
  if (!tx.input || tx.input === '0x') return { kind: 'Transferencia de ETH', fn: null, args: [] };
  try {
    const d = decodeFunctionData({ abi, data: tx.input });
    return { kind: KIND[d.functionName] ?? d.functionName, fn: d.functionName, args: d.args ?? [] };
  } catch { return { kind: 'Chamada de contrato', fn: null, args: [] }; }
}

// Heuristica de sanduiche sobre swaps em ordem de execucao: A compra X->Y, vitima X->Y, A faz Y->X.
// Serve para blocos (detect) e para o mempool (ordem estimada). Devolve [a, vitima, b] ou null.
function findSandwich(swaps) {
  for (let i = 0; i < swaps.length; i++) {
    for (let k = i + 2; k < swaps.length; k++) {
      const [a, v, b] = [swaps[i], swaps[i + 1], swaps[k]];
      if (a.from === b.from && a.from !== v.from && a.args[2] === v.args[2] && a.args[2] === b.args[3]) return [a, v, b];
    }
  }
  return null;
}

// Heuristicas por padrao de transacao: servem para a demonstracao, nao substituem uma analise real.
function detect(block, txs) {
  const n = Number(block.number);
  // 1) sanduiche: A compra X->Y, vitima X->Y, A faz Y->X, tudo no mesmo bloco
  const sw = findSandwich(txs.filter((t) => t.fn === 'swapExactTokensForTokens' && t.status === 'success'));
  if (sw) {
    const [a, v] = sw;
    alert({ severity: 'alta', type: 'Sanduiche (MEV)', block: n, tx: v.hash, title: 'Possivel sanduiche', detail: `${label(a.from) ?? a.from} comprou antes e vendeu depois da troca de ${label(v.from) ?? v.from} no mesmo bloco.` });
  }
  for (const t of txs) {
    // 2) reentrancia: varios Withdrawn do mesmo contrato numa unica tx
    const per = {};
    for (const e of t.events.filter((x) => x.name === 'Withdrawn')) per[e.address] = (per[e.address] ?? 0) + 1;
    for (const [addr, c] of Object.entries(per)) {
      if (c >= 3) alert({ severity: 'critica', type: 'Reentrancia', block: n, tx: t.hash, title: 'Saques repetidos na mesma tx', detail: `${c} saques de ${label(addr) ?? addr} numa unica transacao de ${label(t.from) ?? t.from}.` });
    }
    // 2b) isca de phishing (tx.origin): chamada claimReward() num contrato nao catalogado
    if (t.fn === 'claimReward' && !label(t.to)) {
      alert({ severity: 'alta', type: 'Phishing (tx.origin)', block: n, tx: t.hash, title: 'Isca claimReward() executada', detail: `${label(t.from) ?? t.from} chamou uma isca que pode agir em nome dele se algum contrato confiar em tx.origin.` });
    }
    // 3) liquidacao
    for (const e of t.events.filter((x) => x.name === 'Liquidated')) {
      const l = lends.find((x) => x.addr.toLowerCase() === e.address);
      alert({ severity: l?.vulnerable ? 'alta' : 'media', type: 'Liquidacao', block: n, tx: t.hash, title: `Liquidacao em ${label(e.address) ?? e.address}`, detail: `Colateral tomado: ${fmt(e.args.seized)} por divida paga de ${fmt(e.args.repaid)}.` });
    }
    // 4) flash loan + manipulacao: contrato sem rotulo fazendo Swap e Borrowed na mesma tx
    if (t.toIsContract && !label(t.to) && t.events.some((e) => e.name === 'Swap') && t.events.some((e) => e.name === 'Borrowed')) {
      alert({ severity: 'critica', type: 'Flash loan + oraculo', block: n, tx: t.hash, title: 'Swap e emprestimo na mesma tx', detail: `Contrato nao catalogado ${t.to} moveu o preco da pool e emprestou na mesma transacao (padrao de manipulacao de oraculo).` });
    }
    // 5) tesouraria: saque total por quem nao criou o contrato (se o criador e desconhecido, so Conta #0 vale)
    for (const e of t.events.filter((x) => x.name === 'WithdrawnAll')) {
      const legit = creators.has(e.address) ? creators.get(e.address) === t.from : label(t.from) === 'Conta #0';
      if (!legit) alert({ severity: 'critica', type: 'Controle de acesso', block: n, tx: t.hash, title: 'Saque total da tesouraria', detail: `${label(t.from) ?? t.from} esvaziou ${label(e.address) ?? e.address} sem ser quem a criou.` });
    }
    // 6) doacao direta a um vault (inflacao do primeiro depositor)
    if (t.fn === 'transfer' && roles.get(String(t.args[0]).toLowerCase()) === 'vault') {
      alert({ severity: 'media', type: 'Inflacao do vault', block: n, tx: t.hash, title: 'Doacao direta ao vault', detail: `${label(t.from) ?? t.from} transferiu tokens direto para ${label(t.args[0])}, sem depositar (possivel inflacao do preco da cota).` });
    }
  }
}

async function processBlock(number) {
  const block = await pub.getBlock({ blockNumber: number, includeTransactions: true });
  const logs = block.transactions.length ? await pub.getLogs({ fromBlock: number, toBlock: number }) : [];
  const txs = await Promise.all(block.transactions.map(async (tx) => {
    const r = await pub.getTransactionReceipt({ hash: tx.hash });
    const toLow = tx.to?.toLowerCase();
    const code = toLow ? (codeCache.has(toLow) ? '0x01' : await pub.getCode({ address: tx.to })) : undefined;
    if (code && code !== '0x') codeCache.set(toLow, true);
    const d = decodeTx(tx);
    if (!tx.to && r.contractAddress) creators.set(r.contractAddress.toLowerCase(), tx.from.toLowerCase());
    const evs = parseEventLogs({ abi: events, logs: logs.filter((l) => l.transactionHash === tx.hash), strict: false })
      .map((e) => ({ name: e.eventName, address: e.address.toLowerCase(), args: e.args ?? {} }));
    return {
      hash: tx.hash, from: tx.from.toLowerCase(), to: tx.to?.toLowerCase() ?? null, value: tx.value, block: Number(block.number),
      kind: d.kind, fn: d.fn, args: d.args.map((a) => (typeof a === 'string' ? a.toLowerCase() : a)),
      status: r.status, gasUsed: r.gasUsed, toIsContract: !!code && code !== '0x', events: evs,
    };
  }));
  labelMarket();
  detect(block, txs);
  await market.ingest(Number(block.number), Number(block.timestamp), logs, txs.map((t) => ({ hash: t.hash, from: t.from }))).catch((e) => console.error('[mercado]', e.shortMessage ?? e.message));
  const view = txs.map((t) => ({
    hash: t.hash, block: t.block, status: t.status, kind: t.kind, gas: t.gasUsed, value: t.value,
    from: label(t.from) ?? t.from, to: label(t.to) ?? t.to,
  }));
  const b = {
    number: Number(block.number), hash: block.hash, timestamp: Number(block.timestamp), txs: txs.length,
    gasUsed: block.gasUsed, gasLimit: block.gasLimit, miner: block.miner,
  };
  push(hist.blocks, b);
  for (const t of view.toReversed()) { hist.txs.unshift(t); if (hist.txs.length > TX_HISTORY) hist.txs.pop(); }
  send('block', { block: b, txs: view });
}

// ---------------------------------------------------------------- mempool (somente leitura)
let lastPool = { time: 0, source: null, txs: [], pairs: [] };
const firstSeen = new Map(); // hash -> ms em que o painel viu a tx pela primeira vez
const gwei = (w) => (w == null ? null : Number(w) / 1e9);
async function fetchPending() {
  try { // geth: txpool_content = { pending: {addr: {nonce: tx}}, queued: {...} }
    const c = await pub.request({ method: 'txpool_content' });
    const out = [];
    for (const [pool, byAddr] of Object.entries(c))
      for (const byNonce of Object.values(byAddr)) for (const tx of Object.values(byNonce)) out.push({ tx, queued: pool === 'queued' });
    return { source: 'txpool_content', list: out };
  } catch { // sem o namespace txpool: bloco 'pending'
    const b = await pub.getBlock({ blockTag: 'pending', includeTransactions: true });
    return { source: 'bloco pending', list: b.transactions.map((tx) => ({ tx, queued: false })) };
  }
}
let polling = false; // trava: um tick lento nao pode se sobrepor ao proximo
async function pollMempool() {
  if (polling) return;
  polling = true;
  try {
    const { source, list } = await fetchPending();
    const base = (await pub.getBlock()).baseFeePerGas ?? 0n;
    const now = Date.now(); const live = new Set();
    const txs = list.map(({ tx, queued }) => {
      live.add(tx.hash); if (!firstSeen.has(tx.hash)) firstSeen.set(tx.hash, now);
      const price = BigInt(tx.gasPrice ?? tx.maxFeePerGas ?? 0); const max = tx.maxFeePerGas != null ? BigInt(tx.maxFeePerGas) : null;
      const tip = tx.maxPriorityFeePerGas != null ? BigInt(tx.maxPriorityFeePerGas) : (price > base ? price - base : 0n);
      const d = decodeTx(tx);
      return {
        hash: tx.hash, from: tx.from.toLowerCase(), to: tx.to?.toLowerCase() ?? null, nonce: Number(BigInt(tx.nonce)), queued,
        kind: d.kind, fn: d.fn, args: d.args.map((a) => (typeof a === 'string' ? a.toLowerCase() : a)),
        gasPrice: gwei(price), maxFee: gwei(max), priorityFee: gwei(tip), firstSeen: firstSeen.get(tx.hash),
      };
    });
    for (const h of firstSeen.keys()) if (!live.has(h)) firstSeen.delete(h);
    // ordem estimada de execucao: maior gorjeta primeiro, mesmo remetente por nonce
    // ponytail: aproximacao, o builder real pode ordenar diferente (bundles/MEV-Boost); sem simulacao.
    // (um comparador unico seria nao transitivo: agrupa por remetente+nonce e escolhe sempre a cabeca de fila com maior gorjeta)
    const queues = new Map();
    for (const t of txs) (queues.get(t.from) ?? queues.set(t.from, []).get(t.from)).push(t);
    for (const q of queues.values()) q.sort((x, y) => x.nonce - y.nonce);
    txs.length = 0;
    while (queues.size) {
      let bk;
      for (const [k, q] of queues) if (bk === undefined || q[0].priorityFee > queues.get(bk)[0].priorityFee) bk = k;
      const q = queues.get(bk); txs.push(q.shift());
      if (!q.length) queues.delete(bk);
    }
    const pairs = [];
    const swaps = txs.filter((t) => t.fn === 'swapExactTokensForTokens' && !t.queued);
    const sw = findSandwich(swaps);
    if (sw) {
      const [a, v, b] = sw;
      for (const t of [a, v, b]) t.sandwich = t === v ? 'vitima' : t === a ? 'front-run' : 'back-run';
      pairs.push({ attacker: label(a.from) ?? a.from, victim: label(v.from) ?? v.from, front: a.hash, victim_tx: v.hash, back: b.hash });
    }
    const view = txs.map((t) => ({ ...t, args: undefined, from: label(t.from) ?? t.from, to: label(t.to) ?? t.to }));
    const sig = view.map((t) => t.hash + (t.sandwich ?? '')).join();
    if (sig !== lastPool.sig || source !== lastPool.source) {
      lastPool = { time: now, source, txs: view, pairs, sig };
      send('mempool', lastPool);
    }
  } catch { /* RPC fora do ar: o tick() ja informa */ } finally { polling = false; }
}

// ---------------------------------------------------------------- consenso real (Beacon API)
const tryIt = async (f) => { try { return await f(); } catch { return null; } };
const beacon = async (path) => {
  const r = await fetch(BEACON_URL + path, { signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`beacon ${path}: ${r.status}`);
  return r.json();
};
let slotsPerEpoch = 0;
async function beaconSnapshot() {
  if (!BEACON_URL) return null;
  return tryIt(async () => {
    if (!slotsPerEpoch) slotsPerEpoch = Number((await beacon('/eth/v1/config/spec')).data.SLOTS_PER_EPOCH);
    const [hdr, fin, peers, ver, sync, vals, blk] = await Promise.all([
      beacon('/eth/v1/beacon/headers/head'), beacon('/eth/v1/beacon/states/head/finality_checkpoints'),
      beacon('/eth/v1/node/peer_count'), beacon('/eth/v1/node/version'), beacon('/eth/v1/node/syncing'),
      beacon('/eth/v1/beacon/states/head/validators'), beacon('/eth/v2/beacon/blocks/head'),
    ]);
    const slot = Number(hdr.data.header.message.slot);
    const active = vals.data.filter((v) => v.status.startsWith('active')).length;
    return {
      slot, epoch: Math.floor(slot / slotsPerEpoch), slotsPerEpoch,
      proposer: Number(hdr.data.header.message.proposer_index),
      attestations: blk.data.message.body.attestations.length,
      justified: Number(fin.data.current_justified.epoch), finalized: Number(fin.data.finalized.epoch),
      validators: { active, total: vals.data.length }, peers: Number(peers.data.connected),
      client: ver.data.version, syncing: sync.data.is_syncing, optimistic: sync.data.is_optimistic ?? false,
    };
  });
}

// ---------------------------------------------------------------- estado do protocolo e do no
async function snapshot() {
  const s = { node: {}, protocol: null, beacon: await beaconSnapshot() };
  s.node = {
    client: await tryIt(() => pub.request({ method: 'web3_clientVersion' })),
    chainId: CHAIN_ID, rpc: RPC_URL,
    peers: await tryIt(async () => Number(await pub.request({ method: 'net_peerCount' }))),
    gasPrice: await tryIt(async () => Number(await pub.getGasPrice())),
    pending: await tryIt(async () => (await pub.getBlock({ blockTag: 'pending' })).transactions.length),
  };
  if (factory && tokenA && tokenB) {
    s.protocol = await tryIt(async () => {
      const read = (address, functionName, args = []) => pub.readContract({ address, abi: stateAbi, functionName, args });
      const pair = await read(factory, 'getPair', [tokenA, tokenB]);
      const [r0, r1] = await read(pair, 'getReserves');
      const aIs0 = (await read(pair, 'token0')).toLowerCase() === tokenA.toLowerCase();
      const [ra, rb] = aIs0 ? [r0, r1] : [r1, r0];
      return {
        pool: { tokenA: fmt(ra), tokenB: fmt(rb), priceBinA: ra ? Number(rb) / Number(ra) : null },
        lends: await Promise.all(lends.map(async (l) => ({ name: l.name, cash: fmt(await read(l.addr, 'cash')), borrows: fmt(await read(l.addr, 'totalBorrows')) }))),
        vaults: await Promise.all(vaults.map(async (v) => ({ name: v.name, assets: fmt(await read(v.addr, 'totalAssets')) }))),
      };
    });
  }
  return s;
}

// ---------------------------------------------------------------- laco principal
let lastState = null;
let lastNum = -1;
async function tick() {
  try {
    const head = Number(await pub.getBlockNumber());
    if (lastNum >= 0 && head < lastNum) { // chain reiniciada ou reimplantada (head recuou)
      hist.blocks.length = 0; hist.txs.length = 0; market.reset(); bots.stop();
      send('reset', { head });
      lastNum = head;
    }
    if (lastNum < 0) lastNum = Math.max(0, head - 20); // primeiro contato: ultimos blocos
    if (!factory) loadBroadcast(); // o deploy pode terminar depois do painel subir
    while (lastNum < head) { lastNum++; await processBlock(BigInt(lastNum)); }
    send('head', { head, ok: true });
  } catch (e) {
    send('head', { ok: false, error: String(e.shortMessage ?? e.message).slice(0, 200) });
  }
}
async function stateLoop() {
  try { lastState = await snapshot(); send('state', lastState); } catch { /* proximo ciclo */ }
}

// ---------------------------------------------------------------- HTTP
const PUBLIC = join(import.meta.dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
function campaign() {
  try {
    const dir = join(root, 'reports');
    const f = readdirSync(dir).filter((n) => n.startsWith('campaign-') && n.endsWith('.json')).sort().at(-1);
    return f ? { file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) } : null;
  } catch { return null; }
}
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  if (!allowedRequest(req, PORT)) return sendJson(res, 403, { error: 'origem nao permitida: este painel so atende 127.0.0.1/localhost' });
  try {
    if (req.method === 'GET' && p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${json({ ...hist, state: lastState, mempool: lastPool, chainId: CHAIN_ID })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'GET' && p === '/api/labels') return sendJson(res, 200, Object.fromEntries(labels));
    if (req.method === 'GET' && p === '/api/campaign') return sendJson(res, 200, campaign());
    if (req.method === 'POST' && p === '/event') { // marcador manual (ex.: demo.sh)
      const { title = 'Evento', detail = '', severity = 'info' } = await readBody(req);
      alert({ severity: String(severity).slice(0, 10), type: 'Demo', block: lastNum, title: String(title).slice(0, 120), detail: String(detail).slice(0, 300) });
      return res.writeHead(204).end();
    }
    // mercado AMM (pools, historico por pool) e bots
    if (p.startsWith('/api/market/')) {
      try {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const out = await (p === '/api/market/bots' ? bots.route(req.method, body) : market.route(req.method, p, body, url.searchParams));
        return out === null ? sendJson(res, 404, { error: 'nao encontrado' }) : sendJson(res, out?.error && !out.status ? 404 : 200, out);
      } catch (e) { return sendJson(res, 500, { error: e.shortMessage ?? e.message }); }
    }
    // ataques, faucet, proxy RPC, modo e config
    if (await attacks.handle(req, res, p, url, session(req, res))) return;
    if (req.method === 'GET' && p === '/vendor/ethers.js') return sendJson(res, 200, readFileSync(join(import.meta.dirname, 'node_modules', 'ethers', 'dist', 'ethers.umd.min.js'), 'utf8'), TYPES['.js']);
    // estaticos: so arquivos diretamente em public/ (sem subpastas, sem "..")
    const name = p === '/' ? 'index.html' : p.slice(1);
    if (req.method === 'GET' && /^[\w-]+\.(html|js|css)$/.test(name) && existsSync(join(PUBLIC, name))) {
      return sendJson(res, 200, readFileSync(join(PUBLIC, name), 'utf8'), TYPES[name.slice(name.lastIndexOf('.'))]);
    }
    res.writeHead(404).end();
  } catch (e) { if (!res.headersSent) sendJson(res, 400, { error: 'requisicao invalida' }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Painel em http://127.0.0.1:${PORT}  (chain ${RPC_URL})`));

setInterval(tick, 1000);
setInterval(pollMempool, 1000);
setInterval(stateLoop, 2000);
setInterval(() => send('ping', {}), 15000);
