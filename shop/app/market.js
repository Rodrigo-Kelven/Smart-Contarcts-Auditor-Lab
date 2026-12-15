// Mercado AMM do laboratorio (aba Swap/Pool): varios MockERC20 + pares do MiniSwap (factory/router proprios, router CORRIGIDO
// com slippage/deadline), criados na 1a chamada pela conta #0 (faucet). So chain local. Estado em memoria: ao reiniciar a
// loja o mercado e recriado. Cada token tem um preco de referencia em US$ (`usd`) so para dimensionar liquidez, TVL e volume.
import { getContractAddress, parseAbi, formatUnits } from 'viem';
import { readArtifact } from './chain.js';

const E18 = 10n ** 18n, MAX = 2n ** 256n - 1n, GAS = 3_000_000n;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const ZERO = '0x0000000000000000000000000000000000000000';
const ERC20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)']);
const ROUTER = parseAbi(['function addLiquidity(address,address,uint256,uint256,address) returns (uint256)']);
const FACTORY = parseAbi(['function createPair(address,address) returns (address)', 'function getPair(address,address) view returns (address)']);
const PAIR = parseAbi([
  'function getReserves() view returns (uint256,uint256,uint256)', 'function token0() view returns (address)',
  'event Mint(address indexed to, uint256 amount0, uint256 amount1, uint256 liquidity)',
  'event Burn(address indexed to, uint256 amount0, uint256 amount1)',
  'event Swap(address indexed to, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out)',
]);
const TOKENS = [['Monero', 'XMR'], ['Wrapped Ether', 'WETH'], ['Thala', 'THL'], ['Solana', 'SOL'], ['Chainlink', 'LINK'], ['Cosmos', 'ATOM'], ['Polkadot', 'DOT'], ['Uniswap', 'UNI'], ['Aave', 'AAVE'], ['Maker', 'MKR'],
  ['Curve', 'CRV'], ['Cardano', 'ADA'], ['Avalanche', 'AVAX'], ['Arbitrum', 'ARB'], ['Optimism', 'OP'], ['Lido', 'LDO'], ['Synthetix', 'SNX'], ['Compound', 'COMP'], ['Litecoin', 'LTC'], ['Stellar', 'XLM']].map(([name, symbol]) => ({ name, symbol }));
const SEED_POOLS = [[0, 1], [1, 2], [2, 3], [0, 2], [0, 3]]; // pares iniciais (indices dos 4 tokens semeados)
const num = (v) => Number(formatUnits(v, 18));
const tokens18 = (x) => BigInt(Math.max(1, Math.floor(x))) * E18;

export function createMarket({ chain, labBatch, rand = Math.random }) {
  const f = chain.funder, from = f.account.address;
  const m = { factory: null, router: null, tokens: [], pairs: [], swaps: new Map(), feed: [], cursor: null };
  let ready = null, queue = Promise.resolve();
  const serial = (fn) => (queue = queue.then(fn, fn)); // so uma escrita da conta #0 por vez (nonce)
  const dep = (name, args) => (n) => { const { abi, bytecode } = readArtifact(name, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas: GAS }); };
  const call = (address, abi, functionName, args) => (n) => f.writeContract({ address, abi, functionName, args, nonce: n, gas: GAS });
  const nextNonce = async () => BigInt(await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' }));
  const tok = (a) => m.tokens.find((t) => t.address?.toLowerCase() === String(a).toLowerCase());
  const newTokenSpec = () => {
    const used = new Set(m.tokens.map((t) => t.symbol)), free = TOKENS.filter((t) => !used.has(t.symbol));
    const { name, symbol } = free.length ? free[Math.floor(rand() * free.length)] : { name: `Token${m.tokens.length + 1}`, symbol: `TK${m.tokens.length + 1}` };
    return { name, symbol, usd: Math.round(Math.exp(Math.log(0.25) + rand() * Math.log(3000 / 0.25)) * 100) / 100 };
  };
  // liquidez inicial equivalente a ~US$ 20 mil..100 mil por lado
  const seedAmounts = (a, b) => { const usd = 20_000 + rand() * 80_000; return [tokens18(usd / a.usd), tokens18(usd / b.usd)]; };

  async function init() {
    const start = await chain.pub.getBlockNumber();
    const specs = [0, 1, 2, 3].map(() => { const s = newTokenSpec(); m.tokens.push({ ...s, address: null }); return s; });
    const n0 = await nextNonce(), addr = (i) => getContractAddress({ from, nonce: n0 + BigInt(i) });
    const [factory, router] = [addr(4), addr(5)];
    await labBatch(f, [...specs.map((s) => dep('MockERC20', [s.name, s.symbol])), dep('MiniSwapFactory', []), dep('MiniSwapRouter', [factory]),
      ...SEED_POOLS.map(([a, b]) => call(factory, FACTORY, 'createPair', [addr(a), addr(b)]))]);
    m.factory = factory; m.router = router; m.tokens.forEach((t, i) => { t.address = addr(i); });
    const amounts = SEED_POOLS.map(([a, b]) => seedAmounts(m.tokens[a], m.tokens[b]));
    await labBatch(f, [...m.tokens.flatMap((t) => [call(t.address, ERC20, 'mint', [from, 1_000_000_000n * E18]), call(t.address, ERC20, 'approve', [router, MAX])]),
      ...SEED_POOLS.map(([a, b], i) => call(router, ROUTER, 'addLiquidity', [m.tokens[a].address, m.tokens[b].address, amounts[i][0], amounts[i][1], from]))]);
    for (const [a, b] of SEED_POOLS) await register(m.tokens[a].address, m.tokens[b].address);
    m.cursor = start;
  }
  async function register(a, b) {
    const pair = await chain.pub.readContract({ address: m.factory, abi: FACTORY, functionName: 'getPair', args: [a, b] });
    const t0 = await chain.pub.readContract({ address: pair, abi: PAIR, functionName: 'token0' });
    const [token0, token1] = t0.toLowerCase() === a.toLowerCase() ? [a, b] : [b, a];
    m.pairs.push({ pair, token0, token1 }); m.swaps.set(pair, []);
  }
  const ensure = () => (ready ??= init().catch((e) => { ready = null; m.tokens.length = 0; m.pairs.length = 0; throw e; }));

  // volume e serie de preco vem dos eventos do par (lidos de forma incremental)
  async function pullLogs() {
    const head = await chain.pub.getBlockNumber();
    if (head < m.cursor) return;
    const logs = await chain.pub.getLogs({ address: m.pairs.map((p) => p.pair), events: PAIR.filter((x) => x.type === 'event'), fromBlock: m.cursor, toBlock: head });
    m.cursor = head + 1n;
    for (const l of logs) {
      const p = m.pairs.find((x) => x.pair.toLowerCase() === l.address.toLowerCase()), a = l.args, t0 = tok(p.token0), t1 = tok(p.token1);
      const pool = `${t0.symbol}/${t1.symbol}`, block = Number(l.blockNumber), fx = (v) => num(v).toFixed(2);
      if (l.eventName === 'Swap') {
        const in0 = a.amount0In > 0n;
        m.swaps.get(p.pair).push({ block, price: in0 ? num(a.amount1Out) / num(a.amount0In) : num(a.amount1In) / num(a.amount0Out), vol: num(in0 ? a.amount0In : a.amount0Out) * t0.usd });
        m.feed.push({ kind: 'swap', pool, who: a.to, block, detail: in0 ? `${fx(a.amount0In)} ${t0.symbol} → ${fx(a.amount1Out)} ${t1.symbol}` : `${fx(a.amount1In)} ${t1.symbol} → ${fx(a.amount0Out)} ${t0.symbol}` });
      } else m.feed.push({ kind: l.eventName === 'Mint' ? 'add' : 'remove', pool, who: a.to, block, detail: `${fx(a.amount0)} ${t0.symbol} + ${fx(a.amount1)} ${t1.symbol}` });
    }
    m.feed = m.feed.slice(-40);
  }

  async function state() {
    await ensure(); await pullLogs();
    const pools = await Promise.all(m.pairs.map(async (p) => {
      const [r0, r1] = await chain.pub.readContract({ address: p.pair, abi: PAIR, functionName: 'getReserves' });
      const t0 = tok(p.token0), t1 = tok(p.token1), s = m.swaps.get(p.pair);
      return { pair: p.pair, token0: p.token0, token1: p.token1, r0: r0.toString(), r1: r1.toString(), price: r0 ? num(r1) / num(r0) : 0,
        tvl: num(r0) * t0.usd + num(r1) * t1.usd, volume: s.reduce((x, y) => x + y.vol, 0), swaps: s.length, series: s.slice(-60).map((x) => x.price) };
    }));
    return { router: m.router, factory: m.factory, tokens: m.tokens, pools, feed: m.feed.slice().reverse() };
  }

  // cria um token novo (ja com saldo da conta #0 e aprovado no router)
  const newToken = () => serial(async () => {
    await ensure();
    const spec = newTokenSpec(), address = getContractAddress({ from, nonce: await nextNonce() });
    await labBatch(f, [dep('MockERC20', [spec.name, spec.symbol]), call(address, ERC20, 'mint', [from, 1_000_000_000n * E18]), call(address, ERC20, 'approve', [m.router, MAX])]);
    const t = { ...spec, address }; m.tokens.push(t); return t;
  });
  // cria o par (a,b) com liquidez inicial a preco de referencia
  const newPool = (a, b) => serial(async () => {
    await ensure();
    const ta = tok(a), tb = tok(b);
    if (!ta || !tb || ta === tb) throw new Error('tokens invalidos');
    if ((await chain.pub.readContract({ address: m.factory, abi: FACTORY, functionName: 'getPair', args: [ta.address, tb.address] })) !== ZERO) throw new Error('par ja existe');
    const [x, y] = seedAmounts(ta, tb);
    await labBatch(f, [call(m.factory, FACTORY, 'createPair', [ta.address, tb.address]), call(m.router, ROUTER, 'addLiquidity', [ta.address, tb.address, x, y, from])]);
    await register(ta.address, tb.address);
  });
  // da tokens de teste a uma carteira (1.000 de cada, ou so do `token` pedido)
  const faucet = (to, token) => serial(async () => {
    await ensure();
    if (!ADDR.test(to)) throw new Error('endereco invalido');
    const list = token ? [tok(token)].filter(Boolean) : m.tokens;
    if (!list.length) throw new Error('token invalido');
    await labBatch(f, list.map((t) => call(t.address, ERC20, 'mint', [to, 1000n * E18])));
    return { minted: list.map((t) => t.symbol) };
  });

  // rotas /api/market/*: devolve o corpo JSON, ou null se a rota nao e do mercado
  async function route(method, p, body) {
    if (method === 'GET' && p === '/api/market/state') return state();
    if (method !== 'POST') return null;
    if (p === '/api/market/token/new') return newToken();
    if (p === '/api/market/pool/new') { await newPool(body.a, body.b); return state(); }
    if (p === '/api/market/faucet') return faucet(body.to, body.token);
    return null;
  }
  // envia `eth` ETH da conta #0 a cada endereco que ainda tem menos que isso (gas dos bots)
  const fund = (addrs, eth) => serial(async () => {
    const need = [];
    for (const a of addrs) if ((await chain.pub.getBalance({ address: a })) < eth * E18 / 2n) need.push(a);
    if (need.length) await labBatch(f, need.map((to) => (n) => f.sendTransaction({ to, value: eth * E18, nonce: n, gas: 21000n })));
  });
  return { route, state, ensure, newToken, newPool, faucet, fund, m, tok };
}
