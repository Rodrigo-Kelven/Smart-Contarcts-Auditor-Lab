// Bots autonomos do laboratorio: wallets que geram atividade aleatoria na chain
// LOCAL (multi-node), para ela parecer viva: transferencias de ETH e tokens, swaps,
// liquidez, emprestimos e vaults. Usa so as contas da mnemonica PUBLICA do Foundry.
//
// Variaveis: RPC_URL e CHAIN_ID (do chain.env), BOTS (10),
// FIRST_ACCOUNT (10), INTERVAL_MS (2000), SEED (aleatoria; fixe para reproduzir),
// QUIET=1 (so o resumo periodico).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPublicClient, createWalletClient, defineChain, formatUnits, http, maxUint256, parseAbi, parseUnits,
} from 'viem';
import { mnemonicToAccount } from 'viem/accounts';

const env = process.env;
// RPC_URL e CHAIN_ID vem do chain.env (./lab/chain-up.sh); sem padrao de dev node.
if (!env.RPC_URL || !env.CHAIN_ID) { console.error('[erro] defina RPC_URL e CHAIN_ID (use os scripts ./lab/*.sh, que leem o chain.env).'); process.exit(1); }
const RPC_URL = env.RPC_URL;
const CHAIN_ID = Number(env.CHAIN_ID);
const BOTS = Number(env.BOTS ?? 10);
const FIRST_ACCOUNT = Number(env.FIRST_ACCOUNT ?? 10);
const INTERVAL_MS = Number(env.INTERVAL_MS ?? 2000);
const SEED = Number(env.SEED ?? Math.floor(Math.random() * 2 ** 31));
const QUIET = env.QUIET === '1';
// Mnemonica padrao do Foundry: PUBLICA, so serve para esta chain local.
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

async function run(b, action, label, fn) {
  try {
    const hash = await fn();
    await pub.waitForTransactionReceipt({ hash });
    stats.ok++;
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
const sym = (t) => (t === tokenA ? 'LTA' : 'LTB');
const actions = [
  [30, 'eth', async (b) => {
    const to = other(b); const v = units(between(0.01, 2));
    await run(b, 'eth', `envia ${fmt(v)} ETH -> ${to.name}`, () => b.wallet.sendTransaction({ to: to.address, value: v }));
  }],
  [20, 'token', async (b) => {
    const t = pick([tokenA, tokenB]); const to = other(b); const v = units(between(1, 500));
    await ensure(b, t, v);
    await run(b, 'token', `envia ${fmt(v)} ${sym(t)} -> ${to.name}`, () => send(b, t, erc20, 'transfer', [to.address, v]));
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
    await run(b, 'liquidez+', `adiciona liquidez ${fmt(a)} LTA + ${fmt(bAmt)} LTB`,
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
    await run(b, 'supply', `fornece ${fmt(v)} LTA ao mercado ${m.slice(0, 8)}`, () => send(b, m, lendAbi, 'supply', [v]));
  }],
  [5, 'borrow', async (b) => {
    const m = pick(lends); const c = units(between(100, 1000));
    await ensure(b, tokenB, c);
    await run(b, 'borrow', `deposita ${fmt(c)} LTB de colateral`, () => send(b, m, lendAbi, 'depositCollateral', [c]));
    const max = await read(m, lendAbi, 'maxBorrow', [b.address]);
    const take = (max * 50n) / 100n; // 50% do limite: posicao confortavel
    if (take > 0n) await run(b, 'borrow', `toma emprestado ${fmt(take)} LTA`, () => send(b, m, lendAbi, 'borrow', [take]));
  }],
  [3, 'repay', async (b) => {
    const m = pick(lends); const d = await read(m, lendAbi, 'debtOf', [b.address]);
    if (d === 0n) return;
    await ensure(b, tokenA, d);
    await run(b, 'repay', `paga ${fmt(d)} LTA da divida`, () => send(b, m, lendAbi, 'repay', [d + d / 100n]));
  }],
  [3, 'vault+', async (b) => {
    const v = pick(vaults); const a = units(between(100, 1000));
    await ensure(b, tokenA, a);
    await run(b, 'vault+', `deposita ${fmt(a)} LTA no vault ${v.slice(0, 8)}`, () => send(b, v, vaultAbi, 'deposit', [a, b.address]));
  }],
  [2, 'vault-', async (b) => {
    const v = pick(vaults); const s = await read(v, vaultAbi, 'balanceOf', [b.address]);
    if (s === 0n) return;
    await run(b, 'vault-', `resgata ${fmt(s / 2n)} cotas do vault`, () => send(b, v, vaultAbi, 'redeem', [s / 2n, b.address, b.address]));
  }],
];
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

async function summary() {
  try {
    const [r0, r1] = await read(pairAddr, pairAbi, 'getReserves');
    const cash = await Promise.all(lends.map((m) => read(m, lendAbi, 'cash')));
    const borrows = await Promise.all(lends.map((m) => read(m, lendAbi, 'totalBorrows')));
    const acts = Object.entries(stats.byAction).map(([k, v]) => `${k}:${v}`).join(' ');
    console.log(`\n=== bloco ${await pub.getBlockNumber()} | tx ok ${stats.ok}, falhas ${stats.fail} | ${acts}`);
    console.log(`    pool LTA/LTB: ${fmt(r0)} / ${fmt(r1)} | caixa dos mercados: ${cash.map(fmt).join(' / ')} | emprestado: ${borrows.map(fmt).join(' / ')}\n`);
  } catch { /* chain indisponivel agora */ }
}

console.log(`Bots no ar: ${BOTS} bots (contas #${FIRST_ACCOUNT}..#${FIRST_ACCOUNT + BOTS - 1}), SEED=${SEED}, intervalo ~${INTERVAL_MS} ms. Ctrl+C encerra.`);
console.log('Preparando (saldo de tokens e aprovacoes)...');
await Promise.all(bots.map(prepare)); // bots em paralelo: cada um tem o proprio nonce
console.log('Pronto.');

const summaryTimer = setInterval(summary, 15_000);
await Promise.all([keeper(), ...bots.map(botLoop)]);
clearInterval(summaryTimer);
await summary();
console.log('Bots encerrados.');
