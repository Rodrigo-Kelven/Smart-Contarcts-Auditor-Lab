// Helpers globais e carteira do visitante (MetaMask ou gerada no navegador). Usado por pools.js e attacks.js.
const $ = (id) => document.getElementById(id);
// Leituras vao pelo proxy /api/rpc (lista fechada de metodos, sem CORS); a assinatura fica na carteira.
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const api = (path, body) => fetch(path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined).then(async (r) => ({ ok: r.ok, data: await r.json() }));
let cfg = { mode: 'vulnerable' }, wallet = null;
const walletHooks = []; // funcoes chamadas quando a carteira muda
const fmtEth = (wei) => (Number(BigInt(wei) / 10n ** 12n) / 1e6).toString();
const short = (a) => `${a.slice(0, 8)}…${a.slice(-6)}`;
function toast(msg) {
  const box = document.getElementById('toasts'); if (!box) return;
  const t = el('div', { className: 'toast', textContent: msg }); box.append(t);
  setTimeout(() => t.remove(), 2600);
}
const rpc = async (method, params = []) => {
  const j = await (await fetch('/api/rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};
function log(msg, cls = '') { const l = document.getElementById('log'); if (l) l.prepend(el('div', { className: cls, textContent: `[${new Date().toLocaleTimeString()}] ${msg}` })); }
async function waitReceipt(hash, out = log) {
  for (let i = 0; i < 80; i++) { // blocos de ~3 s
    const r = await rpc('eth_getTransactionReceipt', [hash]);
    if (r) { out(`Tx ${r.status === '0x1' ? 'SUCESSO' : 'REVERTIDA'} (bloco ${parseInt(r.blockNumber, 16)})`, r.status === '0x1' ? 'ok' : 'err'); return r; }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error('sem recibo ainda; confira no Monitor');
}
async function refreshBalance() { if (wallet) $('bal').textContent = fmtEth(await rpc('eth_getBalance', [wallet.address, 'latest'])); }
function setWallet(w) { wallet = w; $('acct').textContent = w.address; refreshBalance().catch(() => {}); walletHooks.forEach((f) => { try { f(); } catch { /* um hook nao derruba os outros */ } }); log(`Carteira: ${w.address}`, 'ok'); }
async function connectMM() {
  if (!window.ethereum) return toast('MetaMask não encontrado neste navegador');
  const chainId = '0x' + cfg.chainId.toString(16);
  // Sempre re-adiciona: a porta do RPC muda quando a rede e recriada (evita "Internal JSON-RPC error").
  try { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId, chainName: 'Lab Real', rpcUrls: [cfg.rpc], nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 } }] }); }
  catch (e) { log(`Não deu para atualizar a rede (${e.message}). No MetaMask: Redes → "Lab Real" → excluir, e conecte de novo.`, 'err'); }
  await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
  setWallet({ kind: 'mm', address, send: async (tx) => window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from: address, nonce: await rpc('eth_getTransactionCount', [address, 'latest']), maxFeePerGas: '0x2540be400', maxPriorityFeePerGas: '0x3b9aca00', ...tx }] }) }); // taxa folgada: a base fee do lab é de poucos wei e oscila com os bots
}
async function useGenerated() {
  const saved = sessionStorage.getItem('genkey'); // so nesta aba; chave de laboratorio, sem valor real
  const w = saved ? new ethers.Wallet(saved) : ethers.Wallet.createRandom();
  sessionStorage.setItem('genkey', w.privateKey);
  const provider = new ethers.JsonRpcProvider(`${location.origin}/api/rpc`, Number(cfg.chainId), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  const signer = w.connect(provider);
  const { data } = await api('/api/faucet', { address: w.address });
  log(data.funded ? 'Faucet: +5 ETH' : 'Faucet: já tem saldo');
  setWallet({ kind: 'gen', address: w.address, send: async (tx) => (await signer.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0, gasLimit: tx.gas ?? 200000,
    // nonce 'latest' (um 'pending' inflado deixa a tx presa em "queued" por buraco de nonce) e taxa folgada (a base fee oscila com os bots)
    nonce: await signer.getNonce('latest'), maxFeePerGas: 10n ** 10n, maxPriorityFeePerGas: 10n ** 9n })).hash });
}
const callData = (abi, fn, args = []) => new ethers.Interface(abi).encodeFunctionData(fn, args);
const readUint = async (to, abi, fn, args = []) => BigInt(await rpc('eth_call', [{ to, data: callData(abi, fn, args) }, 'latest']));

// ---- inicializacao: config, modo (vulneravel/corrigido, por sessao), botoes da barra de carteira
fetch('/api/config').then((r) => r.json()).then((c) => {
  cfg = c; $('mode').value = c.mode;
  walletHooks.forEach((f) => f());
});
$('mode').onchange = async () => { await api('/api/mode', { mode: $('mode').value }); cfg.mode = $('mode').value; toast(`Contratos ${cfg.mode === 'vulnerable' ? 'vulneráveis' : 'corrigidos'}`); walletHooks.forEach((f) => f()); };
$('connect-mm').onclick = () => connectMM().catch((e) => toast(e.message));
$('gen-wallet').onclick = () => useGenerated().catch((e) => toast(e.message));
