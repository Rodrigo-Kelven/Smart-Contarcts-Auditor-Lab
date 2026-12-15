// Bots do mercado (aba Swap/Pool): N carteiras da mnemonica PUBLICA (indices 100+, longe dos bots/index.js que usam #10+) fazem
// swaps, adicionam e removem liquidez de forma aleatoria nas pools do mercado. Cada bot envia tx sem esperar o bloco (nonce proprio).
// So chain local. Numero de bots e intervalo vem da UI; o estado e em memoria.
import { createWalletClient, http, parseAbi } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { MNEMONIC } from './chain.js';

const E18 = 10n ** 18n, MAX = 2n ** 256n - 1n, FIRST = 100, GAS = 600_000n;
export const BOTS_MAX = Number(process.env.BOTS_MAX ?? 100);
const ABI = parseAbi([
  'function mint(address,uint256)', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)',
  'function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)',
  'function addLiquidity(address,address,uint256,uint256,address) returns (uint256)', 'function removeLiquidity(address,address,uint256,address) returns (uint256,uint256)',
  'function getReserves() view returns (uint256,uint256,uint256)',
]);

export function createBots({ chain, market, rand = Math.random }) {
  const st = { running: false, count: 0, intervalMs: 3000, sent: 0, failed: 0, recent: [], since: 0 };
  let bots = [], timer = null, ticking = false;
  const note = (m) => { st.recent.unshift(`${new Date().toLocaleTimeString()} ${m}`); st.recent.length = Math.min(st.recent.length, 12); };

  const mkBot = async (i) => {
    const account = mnemonicToAccount(MNEMONIC, { addressIndex: FIRST + i });
    const client = createWalletClient({ account, chain: chain.chain, transport: http(chain.rpcUrl) });
    return { i, account, client, nonce: await chain.pub.getTransactionCount({ address: account.address, blockTag: 'pending' }), ready: new Set(), lp: new Set() };
  };
  // envia uma tx sem esperar o bloco; em falha de envio refaz o nonce na proxima vez
  const tx = async (bot, address, functionName, args) => {
    try { await bot.client.writeContract({ address, abi: ABI, functionName, args, nonce: bot.nonce, gas: GAS }); bot.nonce++; st.sent++; return true; }
    catch (e) { st.failed++; bot.nonce = await chain.pub.getTransactionCount({ address: bot.account.address, blockTag: 'pending' }); note(`bot ${bot.i}: ${functionName} falhou (${(e.shortMessage ?? e.message).slice(0, 60)})`); return false; }
  };
  // 1o uso de um token: mint aberto + approve no router (2 txs, na ordem do nonce)
  const prep = async (bot, token) => {
    if (bot.ready.has(token)) return true;
    if (!(await tx(bot, token, 'mint', [bot.account.address, 1_000_000_000n * E18])) || !(await tx(bot, token, 'approve', [market.m.router, MAX]))) return false;
    bot.ready.add(token); return true;
  };

  async function act(bot, pools) {
    const p = pools[Math.floor(rand() * pools.length)], r = rand(), me = bot.account.address, deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const sym = (a) => market.tok(a)?.symbol ?? '?', label = `${sym(p.token0)}/${sym(p.token1)}`;
    if (!(await prep(bot, p.token0)) || !(await prep(bot, p.token1))) return;
    const frac = 0.001 + rand() * 0.02; // 0,1% a 2,1% da reserva
    if (r < 0.75) { // swap em direcao aleatoria; bots aceitam qualquer preco (amountOutMin = 0): sao as "vitimas" naturais de sanduiche
      const zero = rand() < 0.5, [tin, tout, rin] = zero ? [p.token0, p.token1, p.r0] : [p.token1, p.token0, p.r1];
      const amt = BigInt(Math.max(1, Math.floor(Number(rin / E18) * frac))) * E18;
      if (await tx(bot, market.m.router, 'swapExactTokensForTokens', [amt, 0n, tin, tout, me, deadline])) note(`bot ${bot.i} swap ${label}`);
    } else if (r < 0.9 || !bot.lp.has(p.pair)) { // adiciona liquidez proporcional as reservas
      const a0 = BigInt(Math.max(1, Math.floor(Number(p.r0 / E18) * frac))) * E18, a1 = a0 * p.r1 / p.r0;
      if (await tx(bot, market.m.router, 'addLiquidity', [p.token0, p.token1, a0, a1, me])) { bot.lp.add(p.pair); await tx(bot, p.pair, 'approve', [market.m.router, MAX]); note(`bot ${bot.i} +liq ${label}`); }
    } else { // remove metade do LP
      const lp = await chain.pub.readContract({ address: p.pair, abi: ABI, functionName: 'balanceOf', args: [me] });
      if (lp > 1n && await tx(bot, market.m.router, 'removeLiquidity', [p.token0, p.token1, lp / 2n, me])) note(`bot ${bot.i} -liq ${label}`);
    }
  }

  async function tick() {
    if (ticking || !st.running) return;
    ticking = true;
    try {
      const pools = await Promise.all(market.m.pairs.map(async (p) => { const [r0, r1] = await chain.pub.readContract({ address: p.pair, abi: ABI, functionName: 'getReserves' }); return { ...p, r0, r1 }; }));
      const live = pools.filter((p) => p.r0 > 0n && p.r1 > 0n);
      if (live.length) await Promise.all(bots.map((b) => act(b, live).catch((e) => { st.failed++; note(`bot ${b.i}: ${e.shortMessage ?? e.message}`.slice(0, 90)); })));
    } finally { ticking = false; }
  }

  async function stop() { clearInterval(timer); timer = null; st.running = false; note('bots parados'); }
  async function start(count, intervalMs) {
    if (st.running) await stop();
    count = Math.max(1, Math.min(BOTS_MAX, Math.floor(Number(count) || 0))); intervalMs = Math.max(500, Math.min(60_000, Math.floor(Number(intervalMs) || 3000)));
    await market.ensure();
    bots = await Promise.all(Array.from({ length: count }, (_, i) => mkBot(i)));
    await market.fund(bots.map((b) => b.account.address), 1n); // 1 ETH de gas para cada bot
    Object.assign(st, { running: true, count, intervalMs, sent: 0, failed: 0, recent: [], since: Date.now() });
    timer = setInterval(() => tick().catch((e) => note(`tick: ${e.message}`)), intervalMs);
    note(`${count} bots iniciados (a cada ${intervalMs} ms)`);
  }

  const status = () => ({ ...st, max: BOTS_MAX, perMin: st.running ? Math.round(st.sent / Math.max(1, (Date.now() - st.since) / 60_000)) : 0 });
  // rotas /api/market/bots: GET status; POST {action: start|stop, count, intervalMs}
  async function route(method, body) {
    if (method === 'POST') { if (body.action === 'start') await start(body.count, body.intervalMs); else if (body.action === 'stop') await stop(); else throw new Error('acao invalida'); }
    return status();
  }
  return { route, status, stop };
}
