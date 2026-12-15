// Loja FICTICIA (so 127.0.0.1, dados falsos). Um unico codigo para as duas variantes:
// as falhas didaticas ficam SO atras de `if (MODE === 'vulnerable')`, sempre comentadas.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getContractAddress, encodeAbiParameters, encodeFunctionData, encodePacked, formatEther, keccak256, parseAbi, parseEventLogs } from 'viem';
import { categories, dishes, restaurants } from './data.js';
import { localUrl } from './guard.js';
import { createMarket } from './market.js';
import { createBots } from './bots.js';
import { chainClients, depositedEvent, readArtifact, CLAIM_REWARD_SELECTOR } from './chain.js';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const TX = /^0x[0-9a-fA-F]{64}$/;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const OWNER_ABI = parseAbi(['function owner() view returns (address)']);
const PROXY_ABI = parseAbi(['function initialize(address)', 'function sweep(address)']);
// Artefatos que o navegador pode pedir para implantar com a propria carteira (ataques 5 a 12).
const ERC20_ABI = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
const VAULT_ABI = parseAbi(['function deposit(uint256,address) returns (uint256)', 'function redeem(uint256,address,address) returns (uint256)', 'function totalAssets() view returns (uint256)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);
const SWAP_ABI = parseAbi(['function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)', 'function quote(address,address,uint256) view returns (uint256)', 'function addLiquidity(address,address,uint256,uint256,address) returns (uint256)']);
const FACTORY_ABI = parseAbi(['function createPair(address,address) returns (address)']);
const LIQ_ABI = parseAbi(['function liquidate(address,uint256) returns (uint256)']);
const REPLAY_ABI = parseAbi(['function nonce() view returns (uint256)']);
const LAB_ARTIFACTS = new Set(['UninitializedProxy/VaultLogic', 'UninitializedProxy/VaultProxy', 'UninitializedProxyFixed/VaultLogicFixed', 'UninitializedProxyFixed/VaultProxyFixed', 'FlashLoanOracleAttacker/FlashLoanOracleAttacker', 'GovFlashAttacker/GovFlashAttacker', 'ReadOnlyReentrancyAttacker/ReadOnlyReentrancyAttacker']);
const RPC_ALLOWED = new Set(['eth_chainId', 'net_version', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'eth_call', 'eth_estimateGas', 'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getBlockByNumber', 'eth_getTransactionCount', 'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_sendRawTransaction']);
// Preco: 1 unidade do catalogo = 0.01 ETH.
const toWei = (units) => BigInt(Math.round(units)) * 10n ** 16n;
const priceEth = (units) => (units / 100).toFixed(2);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createShop({ mode: defaultMode, payment, dashboardUrl }) {
  const modes = new Map();   // sid -> 'vulnerable' | 'fixed' (a loja e uma so; o modo e escolhido no front)
  const mock = payment === 'mock';
  const chain = mock ? null : chainClients(); // RPC_URL/CHAIN_ID obrigatorios fora do modo mock
  const dash = dashboardUrl ? localUrl(dashboardUrl, 'DASHBOARD_URL') : null;
  const carts = new Map();   // sid -> { dishId: qty }
  const orders = new Map();  // id -> pedido
  const replayVaults = new Map(); // cofre do ataque 6 -> modo; so assinamos para cofres criados por esta loja
  // helpers dos ataques /api/lab/*: tx = escreve e exige sucesso; deploy = implanta um artefato de out/ com a conta #0 (faucet)
  const labTx = async (client, address, abi, functionName, args, gas) => { // gas opcional: o estimateGas do no subestima swaps (chamadas aninhadas) e a tx fica sem gas
    const r = await chain.pub.waitForTransactionReceipt({ hash: await client.writeContract({ address, abi, functionName, args, gas }) });
    if (r.status !== 'success') throw new Error(`${functionName} reverteu`);
  };
  const labDeploy = async (file, name, args = []) => {
    const { abi, bytecode } = readArtifact(file, name);
    return (await chain.pub.waitForTransactionReceipt({ hash: await chain.funder.deployContract({ abi, bytecode, args }) })).contractAddress;
  };
  // Rede com blocos de ~12 s: em vez de esperar cada tx, envia todas com nonce explicito (gas fixo, sem estimateGas) e espera o lote junto.
  const labBatch = async (client, sends) => {
    let n = await chain.pub.getTransactionCount({ address: client.account.address, blockTag: 'pending' });
    const hashes = [];
    for (const f of sends) hashes.push(await f(n++));
    for (const hash of hashes) if ((await chain.pub.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('uma tx do lote reverteu');
  };
  const market = mock ? null : createMarket({ chain, labBatch }); // aba Swap/Pool: tokens e pools dinamicos (/api/market/*)
  const bots = mock ? null : createBots({ chain, market });      // bots configuraveis pela UI (/api/market/bots)
  const liqs = new Map();         // ataque 10: mercados criados pelo painel (lend -> {A,B,router,victim,mode})
  let market8 = null;             // mercado de teste do ataque 8 (criado na 1a vez e reaproveitado: so o preco oscila)
  const vaults7 = new Map();      // vault do ataque 7 -> modo; so mexemos em vaults criados por esta loja
  const usedTx = new Set();  // txHash ja usados (so a variante fixed consulta)
  let nextId = 1;

  // Evento opcional para o painel (POST /event ja existe la). Falha silenciosa.
  const notify = (title, detail, severity = 'info') => {
    if (dash) fetch(`${dash}/event`, { method: 'POST', body: JSON.stringify({ title: `Loja: ${title}`, detail, severity }) }).catch(() => {});
  };

  // Pagamento = deposit() na treasury do modo do pedido, com valor suficiente, feito pelo pagador declarado.
  async function verifyPayment(order, txHash) {
    if (mock) return true; // modo offline: sem RPC (so formato e unicidade, conferidos antes)
    const [receipt, tx] = await Promise.all([chain.pub.getTransactionReceipt({ hash: txHash }), chain.pub.getTransaction({ hash: txHash })]).catch(() => []);
    if (!receipt || receipt.status !== 'success') return false;
    const treasury = chain.treasuries[order.mode].toLowerCase();
    if (tx.to?.toLowerCase() !== treasury || tx.value < order.totalWei) return false;
    return parseEventLogs({ abi: [depositedEvent], logs: receipt.logs }).some((l) =>
      l.address.toLowerCase() === treasury && l.args.amount >= order.totalWei
      && l.args.from.toLowerCase() === order.payer); // fixed: so conta quem pagou o pedido (vulnerable nem chega aqui)
  }

  // Ilustracoes SVG geradas no servidor a partir do catalogo (ids validados; sem arquivos externos).
  const art = (emoji, hue, label = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},85%,64%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},75%,38%)"/></linearGradient></defs><rect width="400" height="260" fill="url(#g)"/><circle cx="70" cy="50" r="90" fill="#fff" opacity=".10"/><circle cx="350" cy="230" r="120" fill="#fff" opacity=".10"/><text x="200" y="${label ? 140 : 160}" font-size="${label ? 96 : 120}" text-anchor="middle">${emoji}</text>${label ? `<text x="200" y="215" font-size="26" font-weight="700" fill="#fff" text-anchor="middle" font-family="sans-serif">${esc(label)}</text>` : ''}</svg>`;
  const image = (id) => {
    const d = dishes.find((x) => x.id === id); if (d) return art(d.emoji, d.hue);
    const r = restaurants.find((x) => x.id === id); if (r) return art(categories.find((c) => c.id === r.category).emoji, r.hue, r.name);
    return null;
  };

  const cartTotal = (cart) => Object.entries(cart).reduce((s, [id, q]) => s + dishes.find((d) => d.id === id).price * q, 0);

  async function handle(req, res, sid) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (code, body, type = 'application/json; charset=utf-8') => res.writeHead(code, { 'Content-Type': type }).end(typeof body === 'string' ? body : JSON.stringify(body));
    const readBody = () => new Promise((ok, bad) => {
      let b = '';
      req.on('data', (c) => { b += c; if (b.length > 16384) { bad(new Error('grande')); req.destroy(); } });
      req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } });
    });
    const p = url.pathname;
    const MODE = modes.get(sid) ?? defaultMode;

    const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/swap.js': ['swap.js', 'text/javascript; charset=utf-8'] };
    if (req.method === 'GET' && files[p]) return send(200, readFileSync(join(PUBLIC, files[p][0]), 'utf8'), files[p][1]);
    const img = p.match(/^\/img\/([a-z0-9]+)\.svg$/);
    if (req.method === 'GET' && img) {
      const svg = image(img[1]);
      return svg ? (res.setHeader('Cache-Control', 'public, max-age=3600'), send(200, svg, 'image/svg+xml')) : send(404, { error: 'imagem nao encontrada' });
    }
    if (req.method === 'GET' && p === '/vendor/ethers.js') return send(200, readFileSync(join(import.meta.dirname, '..', 'node_modules', 'ethers', 'dist', 'ethers.umd.min.js'), 'utf8'), 'text/javascript; charset=utf-8');

    // ---- modo (vulneravel/corrigido) e dados da chain para o front
    if (req.method === 'GET' && p === '/api/config') {
      return send(200, { mode: MODE, payment, chainId: chain?.chainId ?? null, rpc: chain ? chain.rpcUrl : null, treasuries: chain?.treasuries ?? null, vaults: chain?.vaults ?? null, lab: chain ? { ...chain.lab, attacker: chain.attacker.account.address, signer: chain.signer.address } : null });
    }
    if (req.method === 'POST' && p === '/api/mode') {
      const { mode: m } = await readBody();
      if (!['vulnerable', 'fixed'].includes(m)) return send(400, { error: 'modo invalido' });
      modes.set(sid, m); return send(200, { mode: m });
    }
    if (!mock && req.method === 'GET' && p === '/api/treasury') {
      const out = {};
      for (const [k, address] of Object.entries(chain.treasuries)) {
        const [balance, owner] = await Promise.all([chain.pub.getBalance({ address }), chain.pub.readContract({ address, abi: OWNER_ABI, functionName: 'owner' })]);
        out[k] = { address, owner, balanceEth: formatEther(balance) };
      }
      return send(200, out);
    }
    // ---- demo de phishing via tx.origin: a carteira-vitima e implantada pela propria carteira
    // do visitante (deploy no navegador), entao ela vira a dona de verdade -- diferente da
    // treasury, que ja existe fixa desde o Deploy.s.sol.
    if (!mock && req.method === 'GET' && p.startsWith('/api/phishing/artifact/')) {
      const name = p.slice('/api/phishing/artifact/'.length);
      if (!['TxOriginWallet', 'TxOriginWalletFixed'].includes(name)) return send(400, { error: 'contrato nao permitido' });
      return send(200, readArtifact(name, name));
    }
    // O atacante (conta de teste #9) implanta a isca apontando para a carteira-vitima que o
    // visitante acabou de criar. Deploy sempre novo: barato na chain local, sem estado
    // compartilhado entre sessoes/testes.
    if (!mock && req.method === 'POST' && p === '/api/phishing/bait') {
      const { wallet } = await readBody();
      if (!ADDR.test(String(wallet))) return send(400, { error: 'endereco invalido' });
      const { abi, bytecode } = readArtifact('PhishingAttacker', 'PhishingAttacker');
      const hash = await chain.attacker.deployContract({ abi, bytecode, args: [wallet, chain.attacker.account.address] });
      const receipt = await chain.pub.waitForTransactionReceipt({ hash });
      return send(200, { attacker: receipt.contractAddress, claimSelector: CLAIM_REWARD_SELECTOR });
    }
    if (!mock && req.method === 'GET' && p === '/api/phishing/status') {
      const wallet = url.searchParams.get('wallet'), attacker = url.searchParams.get('attacker');
      if (!ADDR.test(String(wallet)) || !ADDR.test(String(attacker))) return send(400, { error: 'endereco invalido' });
      const [walletBalance, attackerBalance] = await Promise.all([chain.pub.getBalance({ address: wallet }), chain.pub.getBalance({ address: attacker })]);
      return send(200, { wallet: { address: wallet, balanceEth: formatEther(walletBalance) }, attacker: { address: attacker, balanceEth: formatEther(attackerBalance) } });
    }
    // ---- demo de reentrancia: o cofre ja existe fixo desde o Deploy.s.sol (nao precisa criar
    // vitima); o visitante implanta o atacante e assina attack() com a propria carteira.
    if (!mock && req.method === 'GET' && p.startsWith('/api/reentrancy/artifact/')) {
      const name = p.slice('/api/reentrancy/artifact/'.length);
      if (!['ReentrancyAttacker'].includes(name)) return send(400, { error: 'contrato nao permitido' });
      return send(200, readArtifact(name, name));
    }
    if (!mock && req.method === 'GET' && p === '/api/reentrancy/status') {
      const vault = url.searchParams.get('vault'), attacker = url.searchParams.get('attacker');
      if (!ADDR.test(String(vault))) return send(400, { error: 'endereco invalido' });
      if (attacker !== null && !ADDR.test(String(attacker))) return send(400, { error: 'endereco invalido' });
      const [vaultBalance, attackerBalance] = await Promise.all([
        chain.pub.getBalance({ address: vault }),
        attacker ? chain.pub.getBalance({ address: attacker }) : Promise.resolve(null),
      ]);
      return send(200, { vault: { address: vault, balanceEth: formatEther(vaultBalance) }, attacker: attacker ? { address: attacker, balanceEth: formatEther(attackerBalance) } : null });
    }
    // ---- ataques 5 a 12: o visitante implanta alvos/atacantes com a propria carteira (artefatos em lista fechada)
    const art = p.match(/^\/api\/lab\/artifact\/(\w+)\/(\w+)$/);
    if (!mock && req.method === 'GET' && art) {
      if (!LAB_ARTIFACTS.has(`${art[1]}/${art[2]}`)) return send(400, { error: 'contrato nao permitido' });
      return send(200, readArtifact(art[1], art[2]));
    }
    // Ataque 5: a conta #9 (atacante) chega primeiro no proxy que o visitante implantou e tenta initialize + sweep.
    // Cada passo e simulado antes (o motivo do revert volta para o painel) e enviado com gas fixo (minerado mesmo revertendo).
    if (!mock && req.method === 'POST' && p === '/api/lab/proxy/attack') {
      const { proxy } = await readBody();
      if (!ADDR.test(String(proxy))) return send(400, { error: 'endereco invalido' });
      const me = chain.attacker.account.address, out = {};
      for (const [step, fn] of [['initialize', 'initialize'], ['sweep', 'sweep']]) {
        const data = encodeFunctionData({ abi: PROXY_ABI, functionName: fn, args: [me] });
        const reason = await chain.pub.call({ account: me, to: proxy, data }).then(() => null, (e) => e.shortMessage ?? e.message);
        const hash = await chain.attacker.sendTransaction({ to: proxy, data, gas: 200000n });
        const r = await chain.pub.waitForTransactionReceipt({ hash });
        out[step] = { ok: r.status === 'success', reason };
      }
      return send(200, out);
    }
    // Ataque 6: cofre novo por execucao (o saldo se esgota) e uma autorizacao LEGITIMA de saque assinada pela conta #6.
    // O replay em si e feito pelo visitante, com a propria carteira, reenviando a mesma assinatura.
    if (!mock && req.method === 'POST' && p === '/api/lab/replay/new') {
      const name = MODE === 'vulnerable' ? 'SignatureReplayVault' : 'SignatureReplayVaultFixed';
      const { abi, bytecode } = readArtifact(name, name);
      const hash = await chain.funder.deployContract({ abi, bytecode, args: [chain.signer.address], value: chain.parseEther('5') });
      const { contractAddress } = await chain.pub.waitForTransactionReceipt({ hash });
      replayVaults.set(contractAddress.toLowerCase(), MODE);
      return send(200, { vault: contractAddress, mode: MODE });
    }
    if (!mock && req.method === 'POST' && p === '/api/lab/replay/sign') {
      const { vault, to } = await readBody();
      if (!ADDR.test(String(vault)) || !ADDR.test(String(to))) return send(400, { error: 'endereco invalido' });
      const vMode = replayVaults.get(String(vault).toLowerCase());
      if (!vMode) return send(404, { error: 'cofre desconhecido: crie um pelo painel' });
      const amount = chain.parseEther('0.5');
      let hash, nonce = null;
      if (vMode === 'vulnerable') hash = keccak256(encodePacked(['address', 'uint256'], [to, amount])); // sem nonce, sem chainId, sem endereco do cofre
      else {
        nonce = await chain.pub.readContract({ address: vault, abi: REPLAY_ABI, functionName: 'nonce' });
        hash = keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint256' }], [BigInt(chain.chainId), vault, to, amount, nonce]));
      }
      return send(200, { sig: await chain.signer.sign({ hash }), amountWei: amount.toString(), nonce: nonce === null ? null : nonce.toString() });
    }
    // aba Swap/Pool: mercado AMM com varios tokens/pools (so a conta #0 escreve; a carteira do visitante assina swap e liquidez)
    if (!mock && p.startsWith('/api/market/')) {
      try { const body = req.method === 'POST' ? await readBody() : {}; const out = await (p === '/api/market/bots' ? bots.route(req.method, body) : market.route(req.method, p, body)); return out === null ? send(404, { error: 'nao encontrado' }) : send(200, out); }
      catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 7 (inflacao do 1o depositor): token + vault NOVOS por execucao (o estado se esgota). A Eve e a conta #9;
    // a vitima e a carteira do visitante (recebe 10.000 tokens de mint aberto e faz approve + deposit sozinha).
    if (!mock && req.method === 'POST' && (p === '/api/lab/vault/new' || p === '/api/lab/vault/eve')) {
      try {
        const body = await readBody(), eve = chain.attacker.account.address, D = chain.parseEther('10000');
        const tx = labTx, deploy = (name, args) => labDeploy(name === 'MockERC20' ? 'MockERC20' : 'MiniVault', name, args);
        if (p === '/api/lab/vault/new') {
          if (!ADDR.test(String(body.to))) return send(400, { error: 'endereco invalido' });
          const token = await deploy('MockERC20', ['Token do cofre', 'TKN']);
          const vault = await deploy(MODE === 'vulnerable' ? 'MiniVaultVulnerable' : 'MiniVaultFixed', [token]);
          await tx(chain.funder, token, ERC20_ABI, 'mint', [body.to, D]);        // vitima: 10.000
          await tx(chain.funder, token, ERC20_ABI, 'mint', [eve, D + 1n]);       // Eve: 10.000 + 1 unidade
          await tx(chain.attacker, token, ERC20_ABI, 'approve', [vault, 2n ** 256n - 1n]);
          vaults7.set(vault.toLowerCase(), MODE);
          return send(200, { vault, token, mode: MODE, eve });
        }
        const { vault, action } = body;
        if (!ADDR.test(String(vault)) || !vaults7.has(String(vault).toLowerCase())) return send(404, { error: 'vault desconhecido: crie um pelo painel' });
        const token = await chain.pub.readContract({ address: vault, abi: parseAbi(['function asset() view returns (address)']), functionName: 'asset' });
        if (action === 'inflate') { // 1 unidade vira 1 cota; a doacao direta infla o valor da cota
          await tx(chain.attacker, vault, VAULT_ABI, 'deposit', [1n, eve]);
          await tx(chain.attacker, token, ERC20_ABI, 'transfer', [vault, D]);
        } else if (action === 'redeem') {
          const shares = await chain.pub.readContract({ address: vault, abi: VAULT_ABI, functionName: 'balanceOf', args: [eve] });
          await tx(chain.attacker, vault, VAULT_ABI, 'redeem', [shares, eve, eve]);
        } else return send(400, { error: 'acao invalida' });
        const eveTokens = await chain.pub.readContract({ address: token, abi: ERC20_ABI, functionName: 'balanceOf', args: [eve] });
        return send(200, { eveTokens: eveTokens.toString() });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 8 (sanduiche): mercado de teste criado na 1a vez (tokens A/B, fabrica, par com 100k de cada, os dois roteadores).
    // A Eve (conta #9) faz o front-run e o back-run; a vitima e a carteira do visitante (troca 10.000 A por B).
    // Aqui os passos sao sequenciais e deterministicos; o mempool real fica em ./lab/mev.sh.
    if (!mock && req.method === 'POST' && (p === '/api/lab/sandwich/new' || p === '/api/lab/sandwich/eve')) {
      try {
        const body = await readBody(), eve = chain.attacker.account.address, K = 1000n * 10n ** 18n;
        market8 ??= (async () => {
          const f = chain.funder, from = f.account.address, max = 2n ** 256n - 1n, gas = 3_000_000n;
          const nonce0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
          const [A, B, factory, fixed, vuln] = [0, 1, 2, 3, 4].map((i) => getContractAddress({ from, nonce: BigInt(nonce0 + i) }));
          const dep = (file, name, args) => (n) => { const { abi, bytecode } = readArtifact(file, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas }); };
          const call = (address, abi, functionName, args) => (n) => f.writeContract({ address, abi, functionName, args, nonce: n, gas });
          await labBatch(f, [dep('MockERC20', 'MockERC20', ['Token A', 'TKA']), dep('MockERC20', 'MockERC20', ['Token B', 'TKB']), dep('MiniSwapFactory', 'MiniSwapFactory', []),
            dep('MiniSwapRouter', 'MiniSwapRouter', [factory]), dep('MiniSwapRouter', 'MiniSwapRouterVulnerable', [factory]),
            call(factory, FACTORY_ABI, 'createPair', [A, B]),
            ...[A, B].flatMap((t) => [call(t, ERC20_ABI, 'mint', [from, 100n * K]), call(t, ERC20_ABI, 'approve', [fixed, max])]),
            call(fixed, SWAP_ABI, 'addLiquidity', [A, B, 100n * K, 100n * K, from])]);
          await labBatch(chain.attacker, [A, B].flatMap((t) => [fixed, vuln].map((r) => (n) => chain.attacker.writeContract({ address: t, abi: ERC20_ABI, functionName: 'approve', args: [r, max], nonce: n, gas: 100000n }))));
          return { A, B, fixed, vuln };
        })().catch((e) => { market8 = null; throw e; });
        const m = await market8, router = MODE === 'vulnerable' ? m.vuln : m.fixed;
        const bal = (token, who) => chain.pub.readContract({ address: token, abi: ERC20_ABI, functionName: 'balanceOf', args: [who] });
        if (p === '/api/lab/sandwich/new') {
          if (!ADDR.test(String(body.to))) return send(400, { error: 'endereco invalido' });
          const mint = (to, v) => (n) => chain.funder.writeContract({ address: m.A, abi: ERC20_ABI, functionName: 'mint', args: [to, v], nonce: n, gas: 200000n });
          await labBatch(chain.funder, [mint(body.to, 10n * K), mint(eve, 40n * K)]); // vitima: 10.000 A; Eve: capital de 40.000 A
          const quote = await chain.pub.readContract({ address: router, abi: SWAP_ABI, functionName: 'quote', args: [m.A, m.B, 10n * K] });
          return send(200, { router, tokenA: m.A, tokenB: m.B, quote: quote.toString(), mode: MODE, eve });
        }
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
        if (body.action === 'front') { // 1) Eve compra B com 40.000 A: sobe o preco de B
          const before = await bal(m.A, eve);
          await labTx(chain.attacker, router, SWAP_ABI, 'swapExactTokensForTokens', [40n * K, 0n, m.A, m.B, eve, deadline], 500000n);
          return send(200, { eveA: before.toString(), eveB: (await bal(m.B, eve)).toString() });
        }
        if (body.action === 'back') { // 3) Eve vende tudo o que comprou
          await labTx(chain.attacker, router, SWAP_ABI, 'swapExactTokensForTokens', [await bal(m.B, eve), 0n, m.B, m.A, eve, deadline], 500000n);
          return send(200, { eveA: (await bal(m.A, eve)).toString() });
        }
        return send(400, { error: 'acao invalida' });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 9 (oraculo spot + flash loan): mercado novo por execucao (o pool "se gasta"): tokens A/B, AMM, flash lender, oraculo externo e o pool da MODE.
    // O atacante e contrato do proprio visitante (artefato FlashLoanOracleAttacker); aqui so se prepara o alvo.
    if (!mock && req.method === 'POST' && p === '/api/lab/flash/new') {
      try {
        const f = chain.funder, from = f.account.address, K = 1000n * 10n ** 18n, max = 2n ** 256n - 1n, gas = 3_000_000n;
        const nonce0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
        const [A, B, amm, lender, oracle, pool] = [0, 1, 2, 3, 4, 5].map((i) => getContractAddress({ from, nonce: BigInt(nonce0 + i) }));
        const dep = (file, name, args) => (n) => { const { abi, bytecode } = readArtifact(file, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas }); };
        const call = (address, abi, functionName, args) => (n) => f.writeContract({ address, abi, functionName, args, nonce: n, gas });
        const V = MODE === 'vulnerable';
        await labBatch(f, [dep('MockERC20', 'MockERC20', ['Token A', 'TKA']), dep('MockERC20', 'MockERC20', ['Token B', 'TKB']),
          dep('SimpleAMM', 'SimpleAMM', [A, B]), dep('SimpleFlashLender', 'SimpleFlashLender', [A, 0n]), dep('ExternalPriceOracle', 'ExternalPriceOracle', [10n ** 18n]),
          V ? dep('LendingPoolVulnerable', 'LendingPoolVulnerable', [B, A, amm]) : dep('LendingPoolFixed', 'LendingPoolFixed', [B, A, oracle]),
          ...[A, B].flatMap((t) => [call(t, ERC20_ABI, 'mint', [from, 100n * K]), call(t, ERC20_ABI, 'approve', [amm, max])]),
          call(amm, parseAbi(['function addLiquidity(uint256,uint256)']), 'addLiquidity', [100n * K, 100n * K]),
          call(A, ERC20_ABI, 'mint', [lender, 200n * K]), call(A, ERC20_ABI, 'mint', [pool, 50n * K])]);
        return send(200, { tokenA: A, tokenB: B, amm, lender, pool, mode: MODE });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 10 (liquidacao abusiva): mercado novo por execucao (pool A/B + MiniLend com preco spot+close factor 100% ou TWAP+50%).
    // A vitima e o visitante (abre a propria posicao saudavel); a Eve (conta #9) derruba o preco na pool e tenta liquidar.
    if (!mock && req.method === 'POST' && (p === '/api/lab/liq/new' || p === '/api/lab/liq/eve')) {
      try {
        const body = await readBody(), eve = chain.attacker.account.address, K = 1000n * 10n ** 18n, max = 2n ** 256n - 1n, gas = 3_000_000n;
        if (p === '/api/lab/liq/new') {
          if (!ADDR.test(String(body.to))) return send(400, { error: 'endereco invalido' });
          const f = chain.funder, from = f.account.address, V = MODE === 'vulnerable';
          const dep = (file, name, args) => (n) => { const { abi, bytecode } = readArtifact(file, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas }); };
          const call = (address, abi, functionName, args) => (n) => f.writeContract({ address, abi, functionName, args, nonce: n, gas });
          let n0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
          const [A, B, factory, router] = [0, 1, 2, 3].map((i) => getContractAddress({ from, nonce: BigInt(n0 + i) }));
          await labBatch(f, [dep('MockERC20', 'MockERC20', ['Token A', 'TKA']), dep('MockERC20', 'MockERC20', ['Token B', 'TKB']), dep('MiniSwapFactory', 'MiniSwapFactory', []),
            dep('MiniSwapRouter', 'MiniSwapRouterVulnerable', [factory]), call(factory, FACTORY_ABI, 'createPair', [A, B]),
            ...[A, B].flatMap((t) => [call(t, ERC20_ABI, 'mint', [from, 100n * K]), call(t, ERC20_ABI, 'approve', [router, max])]),
            call(router, SWAP_ABI, 'addLiquidity', [A, B, 100n * K, 100n * K, from]),
            call(B, ERC20_ABI, 'mint', [body.to, 10n * K]), call(B, ERC20_ABI, 'mint', [eve, 15n * K]), call(A, ERC20_ABI, 'mint', [from, 300n * K])]);
          const pair = await chain.pub.readContract({ address: factory, abi: parseAbi(['function getPair(address,address) view returns (address)']), functionName: 'getPair', args: [A, B] });
          n0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
          const [source, lend] = [0, 1].map((i) => getContractAddress({ from, nonce: BigInt(n0 + i) }));
          await labBatch(f, [V ? dep('PriceSources', 'SpotPriceSource', [pair, B]) : dep('PriceSources', 'TwapPriceSource', [pair, B, 300n]),
            dep('MiniLend', 'MiniLend', [B, A, source, V ? 10000n : 5000n]),
            call(A, ERC20_ABI, 'approve', [lend, max]), call(lend, parseAbi(['function supply(uint256) returns (uint256)']), 'supply', [300n * K])]);
          await labBatch(chain.attacker, [A, B].flatMap((t, i) => [(n) => chain.attacker.writeContract({ address: t, abi: ERC20_ABI, functionName: 'approve', args: [i ? router : lend, max], nonce: n, gas: 100000n })]));
          liqs.set(lend.toLowerCase(), { A, B, router, victim: body.to, mode: MODE });
          return send(200, { lend, tokenA: A, tokenB: B, source, mode: MODE });
        }
        const m = liqs.get(String(body.lend).toLowerCase());
        if (!m) return send(404, { error: 'mercado desconhecido: crie um pelo painel' });
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
        if (body.action === 'dump') { // a Eve vende 15.000 B na pool: o preco spot do colateral desaba
          await labTx(chain.attacker, m.router, SWAP_ABI, 'swapExactTokensForTokens', [15n * K, 0n, m.B, m.A, eve, deadline]);
          return send(200, { ok: true });
        }
        if (body.action === 'liquidate') {
          const data = encodeFunctionData({ abi: LIQ_ABI, functionName: 'liquidate', args: [m.victim, 7n * K] });
          const reason = await chain.pub.call({ account: eve, to: body.lend, data }).then(() => null, (e) => e.shortMessage ?? e.message);
          const r = await chain.pub.waitForTransactionReceipt({ hash: await chain.attacker.sendTransaction({ to: body.lend, data, gas: 600000n }) });
          const eveB = await chain.pub.readContract({ address: m.B, abi: ERC20_ABI, functionName: 'balanceOf', args: [eve] });
          return send(200, { ok: r.status === 'success', reason, eveB: eveB.toString() });
        }
        return send(400, { error: 'acao invalida' });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 11 (governanca por flash loan): alvo novo por execucao (tesouro de 2 ETH que "se gasta"): token de governanca, flash lender (1.000) e governor.
    // Vulneravel: token comum + governor que conta balanceOf no voto. Corrigido: token com checkpoints + governor com snapshot.
    // O atacante e contrato do visitante (GovFlashAttacker); aqui so se prepara o alvo.
    if (!mock && req.method === 'POST' && p === '/api/lab/gov/new') {
      try {
        const f = chain.funder, from = f.account.address, K = 10n ** 18n, gas = 3_000_000n, V = MODE === 'vulnerable';
        const nonce0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
        const [token, lender, gov] = [0, 1, 2].map((i) => getContractAddress({ from, nonce: BigInt(nonce0 + i) }));
        const dep = (file, name, args, value) => (n) => { const { abi, bytecode } = readArtifact(file, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas, value }); };
        const mint = (to, v) => (n) => f.writeContract({ address: token, abi: ERC20_ABI, functionName: 'mint', args: [to, v], nonce: n, gas: 300000n });
        await labBatch(f, [V ? dep('MockERC20', 'MockERC20', ['Gov', 'GOV']) : dep('SnapshotGovernorFixed', 'GovTokenVotes', []),
          dep('SimpleFlashLender', 'SimpleFlashLender', [token, 0n]),
          V ? dep('SnapshotlessGovernor', 'SnapshotlessGovernor', [token, 600n * K], 2n * K) : dep('SnapshotGovernorFixed', 'SnapshotGovernorFixed', [token, 600n * K], 2n * K),
          mint(lender, 1000n * K), mint(from, 400n * K)]); // 400 GOV com um terceiro: so ha 600 de quorum
        return send(200, { token, lender, gov, mode: MODE });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Ataque 12 (reentrancia somente-leitura): pool de cotas + consumidor (ShareLender) novos por execucao.
    // Vulneravel: SharePool; corrigido: SharePoolFixed (o mesmo ShareLender aponta para ela). Vitima e atacante sao o visitante.
    if (!mock && req.method === 'POST' && p === '/api/lab/ro/new') {
      try {
        const f = chain.funder, from = f.account.address, V = MODE === 'vulnerable';
        const nonce0 = await chain.pub.getTransactionCount({ address: from, blockTag: 'pending' });
        const [pool] = [getContractAddress({ from, nonce: BigInt(nonce0) })];
        const dep = (file, name, args) => (n) => { const { abi, bytecode } = readArtifact(file, name); return f.deployContract({ abi, bytecode, args, nonce: n, gas: 3_000_000n }); };
        await labBatch(f, [V ? dep('ReadOnlyReentrancyPool', 'SharePool', []) : dep('ReadOnlyReentrancyPoolFixed', 'SharePoolFixed', []),
          dep('ReadOnlyReentrancyPool', 'ShareLender', [pool])]);
        const lender = getContractAddress({ from, nonce: BigInt(nonce0 + 1) });
        return send(200, { pool, lender, mode: MODE });
      } catch (e) { return send(500, { error: e.shortMessage ?? e.message }); }
    }
    // Faucet local: conta #0 (chave PUBLICA do Foundry) manda ETH para a carteira gerada no navegador.
    if (!mock && req.method === 'POST' && p === '/api/faucet') {
      const { address } = await readBody();
      if (!ADDR.test(String(address))) return send(400, { error: 'endereco invalido' });
      if ((await chain.pub.getBalance({ address })) >= chain.parseEther('10')) return send(200, { funded: false, note: 'ja tem saldo' });
      const hash = await chain.funder.sendTransaction({ to: address, value: chain.parseEther('5') });
      await chain.pub.waitForTransactionReceipt({ hash });
      return send(200, { funded: true, hash });
    }
    // Proxy JSON-RPC (lista fechada de metodos): evita CORS no navegador e deixa a carteira gerada assinar localmente.
    if (!mock && req.method === 'POST' && p === '/api/rpc') {
      const rpc = await readBody();
      if (!RPC_ALLOWED.has(rpc.method)) return send(403, { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: 'metodo nao permitido' } });
      const r = await fetch(chain.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rpc) });
      return send(200, await r.text());
    }
    if (req.method === 'GET' && p === '/api/categories') return send(200, categories);
    if (req.method === 'GET' && p === '/api/restaurants') return send(200, restaurants);

    // ---- busca (renderizada no servidor)
    if (req.method === 'GET' && p === '/search') {
      const q = url.searchParams.get('q') ?? '';
      const hits = dishes.filter((d) => d.name.toLowerCase().includes(q.toLowerCase()));
      // FALHA 4 (XSS refletido, OWASP A03): na vulneravel o termo vai CRU para o HTML.
      // Na fixed: escapado + CSP que bloqueia script inline (defesa em profundidade).
      const shown = MODE === 'vulnerable' ? q : esc(q);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (MODE === 'fixed') res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; object-src 'none'");
      const cards = hits.map((d) => `<li class="card"><img class="thumb" src="/img/${d.id}.svg" alt="${esc(d.name)}" width="120" height="78"><div class="card-body"><b>${esc(d.name)}</b><small>${esc(d.restaurant)}</small><span class="price">${priceEth(d.price)} ETH</span></div><button class="add" data-id="${d.id}">Adicionar</button></li>`).join('');
      return send(200, `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Busca - Delivery Lab</title><link rel="stylesheet" href="/style.css"><body class="search-page"><header class="topbar"><a class="brand" href="/">🛵 Delivery Lab</a><a class="back" href="/">← Voltar à loja</a></header><main class="container"><h1>Resultados para: ${shown}</h1><ul id="results" class="results">${cards || '<li class="empty">Nada encontrado. Tente "pizza", "sushi" ou "burger".</li>'}</ul></main><div id="toasts" aria-live="polite"></div><script src="/app.js"></script></body></html>`, 'text/html; charset=utf-8');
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

    if (req.method === 'POST' && p === '/api/cart/set') {
      const { dishId, qty } = await readBody();
      if (!dishes.some((d) => d.id === dishId) || !Number.isInteger(qty) || qty < 0 || qty > 20) return send(400, { error: 'item invalido' });
      const cart = carts.get(sid) ?? {};
      if (qty === 0) delete cart[dishId]; else cart[dishId] = qty;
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
      let total = cartTotal(cart); // preco calculado no servidor (unidades do catalogo; 1 unidade = 0.01 ETH)
      // FALHA 1 (preco vindo do cliente, OWASP A04): a vulneravel confia no `total` do corpo.
      if (MODE === 'vulnerable' && body.total !== undefined) total = Number(body.total);
      const order = { id: String(nextId++), sid, mode: MODE, totalWei: toWei(total), items: { ...cart }, total, status: 'aguardando_pagamento', txHash: null, payer, paying: false };
      orders.set(order.id, order); carts.set(sid, {});
      notify('pedido criado', `#${order.id} total ${priceEth(order.total)} ETH (${MODE})`);
      return send(201, { orderId: order.id, total: order.total, totalEth: priceEth(order.total), totalWei: order.totalWei.toString(), mode: MODE, payTo: mock ? null : chain.treasuries[MODE] });
    }

    // ---- pedidos
    if (req.method === 'GET' && p === '/api/my-orders') {
      return send(200, [...orders.values()].filter((o) => o.sid === sid).reverse().map((o) => ({ id: o.id, total: o.total, status: o.status, items: o.items })));
    }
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
      if (o.mode === 'vulnerable') { o.status = 'pago'; o.txHash = String(txHash); notify('pedido pago (sem conferencia)', `#${o.id}`, 'warn'); return send(200, { status: o.status }); }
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
