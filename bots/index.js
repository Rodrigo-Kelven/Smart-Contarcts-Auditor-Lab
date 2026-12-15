// Bots autonomos do laboratorio: wallets que geram atividade aleatoria na chain
// LOCAL (multi-node), para ela parecer viva: transferencias de ETH e tokens, swaps,
// liquidez, emprestimos e vaults. Usa so as contas da mnemonica PUBLICA do Foundry.
//
// Variaveis: RPC_URL e CHAIN_ID (do chain.env), BOTS (10),
// FIRST_ACCOUNT (10), INTERVAL_MS (2000), SEED (aleatoria; fixe para reproduzir),
// QUIET=1 (so o resumo periodico), PROFILE=all|transfers (transfers: so ETH/token entre wallets),
// ETH_MIN/ETH_MAX (0.01/2, em ETH) e TOKEN_MIN/TOKEN_MAX (1/500, em tokens) = valores das transferencias.
// SHOP_URL (so 127.0.0.1/localhost, ex.: http://127.0.0.1:3002) liga a acao `shop`: o bot compra na loja
// ficticia (shop/), paga em WETH e informa o txHash. SHOP_WEIGHT (10) e o peso dela; sem SHOP_URL o peso e 0.
//
// Nota: PoS nao minera (nao ha mineracao nem hashrate). O equivalente e a PROPOSICAO de blocos:
// a cada slot um validador e sorteado para propor o bloco; o painel mostra o proposer de cada bloco.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPublicClient, createWalletClient, defineChain, formatUnits, http, maxUint256, parseAbi, parseUnits,
} from 'viem';
import { mnemonicToAccount } from 'viem/accounts';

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
const BOTS = Number(env.BOTS ?? 10);
const FIRST_ACCOUNT = Number(env.FIRST_ACCOUNT ?? 10);
const INTERVAL_MS = Number(env.INTERVAL_MS ?? 2000);
const SEED = Number(env.SEED ?? Math.floor(Math.random() * 2 ** 31));
const QUIET = env.QUIET === '1';
const PROFILE = env.PROFILE ?? 'all';
if (!['all', 'transfers'].includes(PROFILE)) { console.error(`[erro] PROFILE=${PROFILE} invalido (all|transfers).`); process.exit(1); }
const ETH_MIN = Number(env.ETH_MIN ?? 0.01), ETH_MAX = Number(env.ETH_MAX ?? 2);
const TOKEN_MIN = Number(env.TOKEN_MIN ?? 1), TOKEN_MAX = Number(env.TOKEN_MAX ?? 500);
// Mnemonica padrao do Foundry: PUBLICA, so serve para esta chain local.
const SHOP_URL = env.SHOP_URL ? shopUrl(env.SHOP_URL) : null;
const SHOP_WEIGHT = SHOP_URL ? Number(env.SHOP_WEIGHT ?? 10) : 0;
// Guarda de escopo: a loja so pode ser local.
function shopUrl(v) {
  let u; try { u = new URL(v); } catch { u = null; }
  if (!u || !['127.0.0.1', 'localhost'].includes(u.hostname)) { console.error(`[erro] SHOP_URL '${v}' recusada: so 127.0.0.1/localhost.`); process.exit(1); }
  return u.origin;
}
const MNEMONIC = 'test test test test test test test test test test test junk';

// ---------------------------------------------------------------- aleatoriedade com semente
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const between = (a, b) => a + rand() * (b - a);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const units = (x) => parseUnits(x.toFixed(4), 18);
const fmt = (v) => Number(formatUnits(v, 18)).toFixed(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- ABIs minimas
const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function transfer(address,uint256) returns (bool)',
  'function mint(address,uint256)',
]);
const routerAbi = parseAbi([
  'function quote(address,address,uint256) view returns (uint256)',
  'function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)',
  'function addLiquidity(address,address,uint256,uint256,address) returns (uint256)',
  'function removeLiquidity(address,address,uint256,address) returns (uint256,uint256)',
]);
const factoryAbi = parseAbi(['function getPair(address,address) view returns (address)']);
const pairAbi = parseAbi([
  'function getReserves() view returns (uint256,uint256,uint256)',
  'function token0() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
]);
const lendAbi = parseAbi([
  'function supply(uint256) returns (uint256)',
  'function depositCollateral(uint256)',
  'function borrow(uint256)',
  'function repay(uint256)',
  'function maxBorrow(address) view returns (uint256)',
  'function debtOf(address) view returns (uint256)',
  'function cash() view returns (uint256)',
  'function totalBorrows() view returns (uint256)',
]);
const twapAbi = parseAbi(['function snapTime() view returns (uint256)', 'function period() view returns (uint256)', 'function update()']);
// Pools de ETH do ataque de reentrancia (3 instancias de ReentrancyVault, so para os bots
// manterem o saldo vivo -- deposit() nao recebe parametro, withdraw() saca TUDO do chamador).
const poolAbi = parseAbi([
  'function deposit() payable',
  'function withdraw()',
  'function balanceOf(address) view returns (uint256)',
]);
const vaultAbi = parseAbi([
  'function deposit(uint256,address) returns (uint256)',
  'function redeem(uint256,address,address) returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);

// ---------------------------------------------------------------- enderecos (broadcast do forge script)
const root = join(import.meta.dirname, '..');
function created(script) {
  const file = join(root, 'broadcast', script, String(CHAIN_ID), 'run-latest.json');
  try {
    return JSON.parse(readFileSync(file, 'utf8')).transactions.filter((t) => t.transactionType === 'CREATE');
  } catch {
    throw new Error(`nao achei ${file}. O ./lab/lab.sh ja terminou o deploy? (CHAIN_ID=${CHAIN_ID})`);
  }
}
const nth = (list, name, i = 0) => {
  const a = list.filter((t) => t.contractName === name)[i]?.contractAddress;
  if (!a) throw new Error(`contrato ${name}#${i} nao encontrado no broadcast`);
  return a;
};
const dep = created('Deploy.s.sol');
const prot = created('DeployProtocol.s.sol');
const tokenA = nth(dep, 'MockERC20', 0);
const tokenB = nth(dep, 'MockERC20', 1);
const router = nth(prot, 'MiniSwapRouter');
const factory = nth(prot, 'MiniSwapFactory');
const twap = nth(prot, 'TwapPriceSource');
const lends = [nth(prot, 'MiniLend', 0), nth(prot, 'MiniLend', 1)]; // [vulneravel/spot, corrigido/TWAP]
const vaults = [nth(prot, 'MiniVaultVulnerable'), nth(prot, 'MiniVaultFixed')];
const pools = [nth(dep, 'ReentrancyVault', 0), nth(dep, 'ReentrancyVault', 1), nth(dep, 'ReentrancyVault', 2)]; // pools Alfa/Beta/Gama

// ---------------------------------------------------------------- clientes
const chain = defineChain({
  id: CHAIN_ID, name: 'lab', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const pub = createPublicClient({ chain, transport: http(RPC_URL) });
const read = (address, abi, functionName, args = []) => pub.readContract({ address, abi, functionName, args });
const chainNow = async () => Number((await pub.getBlock()).timestamp);

const code = await pub.getCode({ address: router }).catch(() => undefined);
if (!code || code === '0x') throw new Error('contratos nao encontrados na chain (deploy antigo?). Reinicie o ./lab/lab.sh.');
const pairAddr = await read(factory, factoryAbi, 'getPair', [tokenA, tokenB]);
const pairToken0 = await read(pairAddr, pairAbi, 'token0');

// ---------------------------------------------------------------- bots
const stats = { ok: 0, fail: 0, byAction: {} };
const flow = {}; // matriz de fluxo origem -> destino: flow[de][para] = { n, eth, tok }
const bots = [];
for (let i = 0; i < BOTS; i++) {
  const account = mnemonicToAccount(MNEMONIC, { addressIndex: FIRST_ACCOUNT + i });
  const wallet = createWalletClient({ account, chain, transport: http(RPC_URL) });
  bots.push({ n: i, name: `bot${String(i).padStart(2, '0')}`, account, address: account.address, wallet });
}
if ((await pub.getBalance({ address: bots.at(-1).address })) === 0n) {
  throw new Error(`a conta #${FIRST_ACCOUNT + BOTS - 1} nao tem saldo. A rede financia 20 contas (lab/network.yaml): reduza BOTS.`);
}
const other = (b) => pick(bots.filter((x) => x !== b));

async function run(b, action, label, fn, onOk) {
  try {
    const hash = await fn();
    await pub.waitForTransactionReceipt({ hash });
    stats.ok++;
    onOk?.();
    stats.byAction[action] = (stats.byAction[action] ?? 0) + 1;
    if (!QUIET) console.log(`[${b.name}] ${label}`);
  } catch (e) {
    stats.fail++;
    if (!QUIET) console.log(`[${b.name}] falhou (${action}): ${(e.shortMessage ?? e.message).split('\n')[0].slice(0, 110)}`);
  }
}
const send = (b, address, abi, functionName, args, value) =>
  b.wallet.writeContract({ address, abi, functionName, args, value });

// garante saldo (faucet livre do MockERC20) e aprovacao
async function ensure(b, token, need) {
  const bal = await read(token, erc20, 'balanceOf', [b.address]);
  if (bal < need) await pub.waitForTransactionReceipt({ hash: await send(b, token, erc20, 'mint', [b.address, 50_000n * 10n ** 18n]) });
}
// Saldo + aprovacoes de um bot: envia tudo em lote (o nonce 'pending' encadeia as txs) e espera os
// recibos no fim. Numa rede com blocos de segundos isso evita ~13 esperas seguidas por bot.
async function prepare(b) {
  const hashes = [];
  if (PROFILE === 'transfers') { // so precisa de saldo de tokens, sem aprovacoes de DeFi
    for (const token of [tokenA, tokenB]) {
      if ((await read(token, erc20, 'balanceOf', [b.address])) < 1n) hashes.push(await send(b, token, erc20, 'mint', [b.address, 50_000n * 10n ** 18n]));
    }
    await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash })));
    return;
  }
  for (const token of [tokenA, tokenB]) {
    if ((await read(token, erc20, 'balanceOf', [b.address])) < 1n) hashes.push(await send(b, token, erc20, 'mint', [b.address, 50_000n * 10n ** 18n]));
  }
  for (const token of [tokenA, tokenB]) {
    for (const spender of [router, ...lends, ...vaults]) hashes.push(await send(b, token, erc20, 'approve', [spender, maxUint256]));
  }
  hashes.push(await send(b, pairAddr, pairAbi, 'approve', [router, maxUint256]));
  await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash })));
}

// ---------------------------------------------------------------- acoes (peso, funcao)
function track(from, to, kind, v) {
  const c = ((flow[from.n] ??= {})[to.n] ??= { n: 0, eth: 0n, tok: 0n });
  c.n++; c[kind] += v;
}
const sym = (t) => (t === tokenA ? 'WETH' : 'XMR');
const actions = [
  [30, 'eth', async (b) => {
    const to = other(b); const v = units(between(ETH_MIN, ETH_MAX));
    await run(b, 'eth', `envia ${fmt(v)} ETH -> ${to.name}`, () => b.wallet.sendTransaction({ to: to.address, value: v }), () => track(b, to, 'eth', v));
  }],
  [20, 'token', async (b) => {
    const t = pick([tokenA, tokenB]); const to = other(b); const v = units(between(TOKEN_MIN, TOKEN_MAX));
    await ensure(b, t, v);
    await run(b, 'token', `envia ${fmt(v)} ${sym(t)} -> ${to.name}`, () => send(b, t, erc20, 'transfer', [to.address, v]), () => track(b, to, 'tok', v));
  }],
  [20, 'swap', async (b) => {
    const [tin, tout] = rand() < 0.5 ? [tokenA, tokenB] : [tokenB, tokenA]; const v = units(between(10, 1000));
    await ensure(b, tin, v);
    const q = await read(router, routerAbi, 'quote', [tin, tout, v]);
    const deadline = BigInt((await chainNow()) + 600);
    await run(b, 'swap', `troca ${fmt(v)} ${sym(tin)} -> ${fmt(q)} ${sym(tout)}`,
      () => send(b, router, routerAbi, 'swapExactTokensForTokens', [v, (q * 97n) / 100n, tin, tout, b.address, deadline]));
  }],
  [8, 'liquidez+', async (b) => {
    const a = units(between(50, 500)); const [r0, r1] = await read(pairAddr, pairAbi, 'getReserves');
    const [rA, rB] = pairToken0.toLowerCase() === tokenA.toLowerCase() ? [r0, r1] : [r1, r0];
    const bAmt = (a * rB) / rA;
    await ensure(b, tokenA, a); await ensure(b, tokenB, bAmt);
    await run(b, 'liquidez+', `adiciona liquidez ${fmt(a)} WETH + ${fmt(bAmt)} XMR`,
      () => send(b, router, routerAbi, 'addLiquidity', [tokenA, tokenB, a, bAmt, b.address]));
  }],
  [4, 'liquidez-', async (b) => {
    const lp = await read(pairAddr, pairAbi, 'balanceOf', [b.address]);
    if (lp === 0n) return;
    await run(b, 'liquidez-', `remove ${fmt(lp / 2n)} cotas LP`, () => send(b, router, routerAbi, 'removeLiquidity', [tokenA, tokenB, lp / 2n, b.address]));
  }],
  [5, 'supply', async (b) => {
    const m = pick(lends); const v = units(between(100, 2000));
    await ensure(b, tokenA, v);
    await run(b, 'supply', `fornece ${fmt(v)} WETH ao mercado ${m.slice(0, 8)}`, () => send(b, m, lendAbi, 'supply', [v]));
  }],
  [5, 'borrow', async (b) => {
    const m = pick(lends); const c = units(between(100, 1000));
    await ensure(b, tokenB, c);
    await run(b, 'borrow', `deposita ${fmt(c)} XMR de colateral`, () => send(b, m, lendAbi, 'depositCollateral', [c]));
    const max = await read(m, lendAbi, 'maxBorrow', [b.address]);
    const take = (max * 50n) / 100n; // 50% do limite: posicao confortavel
    if (take > 0n) await run(b, 'borrow', `toma emprestado ${fmt(take)} WETH`, () => send(b, m, lendAbi, 'borrow', [take]));
  }],
  [3, 'repay', async (b) => {
    const m = pick(lends); const d = await read(m, lendAbi, 'debtOf', [b.address]);
    if (d === 0n) return;
    await ensure(b, tokenA, d);
    await run(b, 'repay', `paga ${fmt(d)} WETH da divida`, () => send(b, m, lendAbi, 'repay', [d + d / 100n]));
  }],
  [3, 'vault+', async (b) => {
    const v = pick(vaults); const a = units(between(100, 1000));
    await ensure(b, tokenA, a);
    await run(b, 'vault+', `deposita ${fmt(a)} WETH no vault ${v.slice(0, 8)}`, () => send(b, v, vaultAbi, 'deposit', [a, b.address]));
  }],
  [2, 'vault-', async (b) => {
    const v = pick(vaults); const s = await read(v, vaultAbi, 'balanceOf', [b.address]);
    if (s === 0n) return;
    await run(b, 'vault-', `resgata ${fmt(s / 2n)} cotas do vault`, () => send(b, v, vaultAbi, 'redeem', [s / 2n, b.address, b.address]));
  }],
  [3, 'pool+', async (b) => {
    const p = pick(pools); const v = units(between(0.05, 0.5));
    await run(b, 'pool+', `deposita ${fmt(v)} ETH na pool de reentrancia ${p.slice(0, 8)}`, () => send(b, p, poolAbi, 'deposit', [], v));
  }],
  [2, 'pool-', async (b) => {
    const p = pick(pools); const s = await read(p, poolAbi, 'balanceOf', [b.address]);
    if (s === 0n) return;
    await run(b, 'pool-', `saca ${fmt(s)} ETH da pool de reentrancia ${p.slice(0, 8)}`, () => send(b, p, poolAbi, 'withdraw', []));
  }],
];
if (PROFILE === 'transfers') actions.splice(2); // so 'eth' e 'token' (as duas primeiras)
else {
  // Cliente da loja ficticia (peso 0 sem SHOP_URL): carrinho -> checkout -> deposit() de ETH na tesouraria -> informa o txHash.
  actions.push([SHOP_WEIGHT, 'shop', async (b) => {
    const jar = (b.shopCookie ??= {});
    const call = async (path, body) => {
      const r = await fetch(SHOP_URL + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { cookie: jar.v ?? '' } });
      jar.v = r.headers.get('set-cookie')?.split(';')[0] ?? jar.v;
      return { ok: r.ok, data: await r.json() };
    };
    const dish = pick(['d1', 'd2', 'd3', 'd4', 'd5', 'd6']);
    await call('/api/cart', { dishId: dish, qty: 1 });
    await call('/api/mode', { mode: 'fixed' }); // bots sao clientes legitimos: pagam na tesouraria corrigida
    const { ok, data: o } = await call('/api/checkout', { payer: b.address });
    if (!ok || !o.payTo) return; // sem payTo = loja em modo mock (nao ha o que pagar na chain)
    let hash;
    await run(b, 'shop', `paga pedido #${o.orderId} da loja (${o.totalEth} ETH)`, async () => (hash = await b.wallet.sendTransaction({ to: o.payTo, data: '0xd0e30db0', value: BigInt(o.totalWei) })));
    if (hash) await call(`/api/orders/${o.orderId}/pay`, { txHash: hash });
  }]);
}
const totalWeight = actions.reduce((s, a) => s + a[0], 0);
function chooseAction() {
  let r = rand() * totalWeight;
  for (const a of actions) { if ((r -= a[0]) < 0) return a; }
  return actions[0];
}

// ---------------------------------------------------------------- laco principal
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });

async function botLoop(b) {
  await sleep(rand() * INTERVAL_MS); // desencontra os bots
  let backoff = 1000;
  while (!stopping) {
    try {
      await chooseAction()[2](b);
      backoff = 1000;
      await sleep(INTERVAL_MS * between(0.5, 1.5));
    } catch (e) { // RPC fora do ar, chain reiniciada, etc.: espera e tenta de novo
      if (!QUIET) console.log(`[${b.name}] erro de RPC: ${(e.shortMessage ?? e.message).split('\n')[0].slice(0, 80)}; nova tentativa em ${backoff} ms`);
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}

// Mantem o TWAP vivo: qualquer um pode chamar update() quando o periodo completa.
async function keeper() {
  if (PROFILE === 'transfers') return; // TWAP so importa para os cenarios DeFi
  while (!stopping) {
    try {
      const [snap, period, now] = await Promise.all([read(twap, twapAbi, 'snapTime'), read(twap, twapAbi, 'period'), chainNow()]);
      if (BigInt(now) - snap >= period) {
        await run(bots[0], 'twap', 'atualiza o TWAP', () => send(bots[0], twap, twapAbi, 'update', []));
      }
    } catch { /* tenta de novo no proximo ciclo */ }
    await sleep(10_000);
  }
}

// Transferencias confirmadas por par (linha = origem, coluna = destino); entre parenteses, ETH enviado.
function flowMatrix() {
  const pad = (x) => String(x).padStart(8);
  const head = bots.map((b) => pad(`#${b.n}`)).join('');
  const rows = bots.map((f) => `    #${String(f.n).padEnd(2)} ->${bots.map((t) => {
    const c = flow[f.n]?.[t.n];
    return pad(c ? `${c.n}/${Number(formatUnits(c.eth, 18)).toFixed(1)}` : '.');
  }).join('')}`);
  return `    fluxo origem->destino (txs/ETH):\n          ${head}\n${rows.join('\n')}\n`;
}

async function summary() {
  try {
    const [r0, r1] = await read(pairAddr, pairAbi, 'getReserves');
    const cash = await Promise.all(lends.map((m) => read(m, lendAbi, 'cash')));
    const borrows = await Promise.all(lends.map((m) => read(m, lendAbi, 'totalBorrows')));
    const acts = Object.entries(stats.byAction).map(([k, v]) => `${k}:${v}`).join(' ');
    console.log(`\n=== bloco ${await pub.getBlockNumber()} | tx ok ${stats.ok}, falhas ${stats.fail} | ${acts}`);
    console.log(`    pool WETH/XMR: ${fmt(r0)} / ${fmt(r1)} | caixa dos mercados: ${cash.map(fmt).join(' / ')} | emprestado: ${borrows.map(fmt).join(' / ')}`);
    console.log(flowMatrix());
  } catch { /* chain indisponivel agora */ }
}

console.log(`Bots no ar [${PROFILE}]: ${BOTS} bots (contas #${FIRST_ACCOUNT}..#${FIRST_ACCOUNT + BOTS - 1}), SEED=${SEED}, intervalo ~${INTERVAL_MS} ms. Ctrl+C encerra.`);
console.log('Preparando (saldo de tokens e aprovacoes)...');
await Promise.all(bots.map(prepare)); // bots em paralelo: cada um tem o proprio nonce
console.log('Pronto.');

const summaryTimer = setInterval(summary, 15_000);
await Promise.all([keeper(), ...bots.map(botLoop)]);
clearInterval(summaryTimer);
await summary();
console.log('Bots encerrados.');
