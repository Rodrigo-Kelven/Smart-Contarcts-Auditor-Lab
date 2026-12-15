// Acesso a chain LOCAL do laboratorio (so chaves publicas da mnemonica do Foundry).
// RPC_URL e CHAIN_ID obrigatorios via env (sem defaults); o endereco do WETH vem do broadcast, como em bots/index.js.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, createWalletClient, defineChain, http, parseAbiItem, parseEther } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { localUrl } from './guard.js';

export const MNEMONIC = 'test test test test test test test test test test test junk'; // PUBLICA
export const depositedEvent = parseAbiItem('event Deposited(address indexed from, uint256 amount)');
export const DEPOSIT_SELECTOR = '0xd0e30db0'; // deposit()
export const CLAIM_REWARD_SELECTOR = '0xb88a802f'; // claimReward() -- isca do PhishingAttacker
export const ATTACK_SELECTOR = '0x9e5faafc'; // attack() -- ReentrancyAttacker (conferido com cast sig)

// Le um artefato compilado pelo forge (out/<Contrato>.sol/<Nome>.json) e devolve so o que
// quem implanta precisa: abi + bytecode de criacao. Usado tanto para servir ao navegador
// (deploy da carteira-vitima pela propria carteira do visitante) quanto para o deploy
// server-side do PhishingAttacker.
export function readArtifact(contractFile, name) {
  const file = join(import.meta.dirname, '..', '..', 'out', `${contractFile}.sol`, `${name}.json`);
  const json = JSON.parse(readFileSync(file, 'utf8'));
  return { abi: json.abi, bytecode: json.bytecode.object };
}

export function chainEnv() {
  const { RPC_URL, CHAIN_ID } = process.env;
  if (!RPC_URL || !CHAIN_ID) { console.error('[erro] defina RPC_URL e CHAIN_ID (rede no ar: ./lab/chain-up.sh; os scripts ./lab/*.sh leem o chain.env).'); process.exit(1); }
  return { rpcUrl: localUrl(RPC_URL, 'RPC_URL'), chainId: Number(CHAIN_ID) };
}

// Contratos criados por um script de deploy (CREATE, na ordem): broadcast/<script>/<chainId>/run-latest.json.
export function deployed(chainId, script = 'Deploy.s.sol') {
  const file = join(import.meta.dirname, '..', '..', 'broadcast', script, String(chainId), 'run-latest.json');
  try { return JSON.parse(readFileSync(file, 'utf8')).transactions.filter((t) => t.transactionType === 'CREATE'); }
  catch { throw new Error(`nao achei ${file}. O deploy ja terminou? (CHAIN_ID=${chainId})`); }
}
const pick = (txs, name) => txs.find((t) => t.contractName === name)?.contractAddress;
const pair = (txs, vulnerable, fixed) => ({ vulnerable: pick(txs, vulnerable), fixed: pick(txs, fixed) });

// Treasuries do Deploy.s.sol: quem recebe o ETH dos pedidos (vulneravel ou corrigida, conforme o modo).
export function treasuries(chainId) {
  const out = pair(deployed(chainId), 'UnprotectedTreasury', 'UnprotectedTreasuryFixed');
  if (!out.vulnerable || !out.fixed) throw new Error(`nao achei as treasuries no deploy (CHAIN_ID=${chainId})`);
  return out;
}

// Cofres de reentrancia do Deploy.s.sol: ja existem fixos (diferente da carteira-vitima do
// ataque de phishing, que cada visitante implanta do zero).
export function vaults(chainId) {
  const out = pair(deployed(chainId), 'ReentrancyVault', 'ReentrancyVaultFixed');
  if (!out.vulnerable || !out.fixed) throw new Error(`nao achei os cofres de reentrancia no deploy (CHAIN_ID=${chainId})`);
  return out;
}

// Alvos fixos dos ataques 4 a 12 (so os que o Deploy.s.sol cria). Podem faltar se a chain foi
// implantada antes deles: a loja nao cai, o painel avisa para reimplantar.
export function lab(chainId) {
  const txs = deployed(chainId);
  return { unchecked: pair(txs, 'UncheckedBatchToken', 'UncheckedBatchTokenFixed') };
}

export function chainClients() {
  const { rpcUrl, chainId } = chainEnv();
  const chain = defineChain({ id: chainId, name: 'lab', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
  const funder = createWalletClient({ account: mnemonicToAccount(MNEMONIC, { addressIndex: 0 }), chain, transport: http(rpcUrl) }); // conta #0 (faucet)
  const attacker = createWalletClient({ account: mnemonicToAccount(MNEMONIC, { addressIndex: 9 }), chain, transport: http(rpcUrl) }); // conta #9: "atacante" da demo de phishing
  const signer = mnemonicToAccount(MNEMONIC, { addressIndex: 6 }); // conta #6: assina as autorizacoes de saque do ataque 6 (so assina, nao envia tx)
  return { rpcUrl, chain, chainId, signer, pub: createPublicClient({ chain, transport: http(rpcUrl) }), funder, attacker, treasuries: treasuries(chainId), vaults: vaults(chainId), lab: lab(chainId), parseEther };
}
