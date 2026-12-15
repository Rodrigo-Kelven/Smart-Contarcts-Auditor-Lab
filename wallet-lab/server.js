// Wallet Lab: pagina para atacar os contratos do laboratorio usando a SUA wallet (MetaMask).
// Serve so index.html e /config.json (endereços do ultimo deploy). Escuta apenas em 127.0.0.1;
// toda transacao e assinada no MetaMask, este servidor nunca ve chave nenhuma.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const { RPC_URL, CHAIN_ID, WALLET_PORT = '8788' } = process.env;
if (!RPC_URL || !CHAIN_ID) { console.error('[erro] use ./lab/wallet-lab.sh (le o chain.env).'); process.exit(1); }
const host = new URL(RPC_URL).hostname;
if (!['127.0.0.1', 'localhost'].includes(host)) { console.error(`[erro] RPC ${RPC_URL} recusado: so 127.0.0.1/localhost.`); process.exit(1); }

const root = join(import.meta.dirname, '..');

// Endereços por nome; contratos repetidos viram Nome#1, Nome#2 (ordem de criacao: MockERC20#1 = WETH, #2 = XMR).
function contracts() {
  const run = JSON.parse(readFileSync(join(root, 'broadcast/Deploy.s.sol', CHAIN_ID, 'run-latest.json'), 'utf8'));
  const seen = new Map(), out = {};
  for (const t of run.transactions) {
    if (t.transactionType !== 'CREATE' || out[t.contractAddress]) continue;
    out[t.contractAddress] = 1;
    seen.set(t.contractName, [...(seen.get(t.contractName) ?? []), t.contractAddress]);
  }
  const named = {};
  for (const [n, list] of seen) list.forEach((a, i) => { named[list.length > 1 ? `${n}#${i + 1}` : n] = a; });
  return named;
}

createServer((req, res) => {
  try {
    if (req.url === '/config.json') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ rpc: RPC_URL, chainId: Number(CHAIN_ID), contracts: contracts() }));
    }
    // Artefato do atacante de reentrancia (abi+bytecode), pro navegador implantar um novo a cada ataque.
    if (req.url === '/artifact/ReentrancyAttacker.json') {
      res.setHeader('content-type', 'application/json');
      return res.end(readFileSync(join(root, 'out', 'ReentrancyAttacker.sol', 'ReentrancyAttacker.json')));
    }
    if (req.url === '/' || req.url === '/index.html') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(readFileSync(join(import.meta.dirname, 'index.html')));
    }
    res.statusCode = 404; res.end('nao encontrado');
  } catch (e) { res.statusCode = 500; res.end(`erro: ${e.message} (rode o deploy: ./lab/manage.sh)`); }
}).listen(Number(WALLET_PORT), '127.0.0.1', () => console.log(`Wallet Lab: http://127.0.0.1:${WALLET_PORT}`));
