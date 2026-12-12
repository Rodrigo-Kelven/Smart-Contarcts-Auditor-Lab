// Acesso a chain LOCAL do laboratorio (so chaves publicas da mnemonica do Foundry).
// RPC_URL e CHAIN_ID obrigatorios via env (sem defaults); o endereco do LTA vem do broadcast, como em bots/index.js.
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

// Treasuries do Deploy.s.sol: quem recebe o ETH dos pedidos (vulneravel ou corrigida, conforme o modo).
export function treasuries(chainId) {
  const file = join(import.meta.dirname, '..', '..', 'broadcast', 'Deploy.s.sol', String(chainId), 'run-latest.json');
  try {
    const txs = JSON.parse(readFileSync(file, 'utf8')).transactions.filter((t) => t.transactionType === 'CREATE');
    const find = (n) => txs.find((t) => t.contractName === n)?.contractAddress;
    const out = { vulnerable: find('UnprotectedTreasury'), fixed: find('UnprotectedTreasuryFixed') };
    if (out.vulnerable && out.fixed) return out;
  } catch { /* cai no erro abaixo */ }
  throw new Error(`nao achei as treasuries em ${file}. O deploy ja terminou? (CHAIN_ID=${chainId})`);
}

// Cofres de reentrancia do Deploy.s.sol: ja existem fixos (diferente da carteira-vitima do
// ataque de phishing, que cada visitante implanta do zero).
export function vaults(chainId) {
  const file = join(import.meta.dirname, '..', '..', 'broadcast', 'Deploy.s.sol', String(chainId), 'run-latest.json');
  try {
    const txs = JSON.parse(readFileSync(file, 'utf8')).transactions.filter((t) => t.transactionType === 'CREATE');
    const find = (n) => txs.find((t) => t.contractName === n)?.contractAddress;
    const out = { vulnerable: find('ReentrancyVault'), fixed: find('ReentrancyVaultFixed') };
    if (out.vulnerable && out.fixed) return out;
  } catch { /* cai no erro abaixo */ }
  throw new Error(`nao achei os cofres de reentrancia em ${file}. O deploy ja terminou? (CHAIN_ID=${chainId})`);
}

export function chainClients() {
  const { rpcUrl, chainId } = chainEnv();
  const chain = defineChain({ id: chainId, name: 'lab', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
  const funder = createWalletClient({ account: mnemonicToAccount(MNEMONIC, { addressIndex: 0 }), chain, transport: http(rpcUrl) }); // conta #0 (faucet)
  const attacker = createWalletClient({ account: mnemonicToAccount(MNEMONIC, { addressIndex: 9 }), chain, transport: http(rpcUrl) }); // conta #9: "atacante" da demo de phishing
  return { rpcUrl, chain, chainId, pub: createPublicClient({ chain, transport: http(rpcUrl) }), funder, attacker, treasuries: treasuries(chainId), vaults: vaults(chainId), parseEther };
}
