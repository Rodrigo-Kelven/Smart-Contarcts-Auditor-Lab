// Acesso a chain LOCAL do laboratorio (so chaves publicas da mnemonica do Foundry).
// RPC_URL e CHAIN_ID obrigatorios via env (sem defaults); o endereco do LTA vem do broadcast, como em bots/index.js.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, defineChain, http, parseAbiItem } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { localUrl } from './guard.js';

export const MNEMONIC = 'test test test test test test test test test test test junk'; // PUBLICA
export const SHOP_ACCOUNT_INDEX = 9; // conta #9 do lab recebe os pagamentos
export const shopAddress = mnemonicToAccount(MNEMONIC, { addressIndex: SHOP_ACCOUNT_INDEX }).address;
export const transferEvent = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export function chainEnv() {
  const { RPC_URL, CHAIN_ID } = process.env;
  if (!RPC_URL || !CHAIN_ID) { console.error('[erro] defina RPC_URL e CHAIN_ID (rede no ar: ./lab/chain-up.sh; os scripts ./lab/*.sh leem o chain.env).'); process.exit(1); }
  return { rpcUrl: localUrl(RPC_URL, 'RPC_URL'), chainId: Number(CHAIN_ID) };
}

// LTA = MockERC20 #0 do Deploy.s.sol
export function ltaAddress(chainId) {
  const file = join(import.meta.dirname, '..', '..', 'broadcast', 'Deploy.s.sol', String(chainId), 'run-latest.json');
  try {
    const a = JSON.parse(readFileSync(file, 'utf8')).transactions.filter((t) => t.transactionType === 'CREATE' && t.contractName === 'MockERC20')[0]?.contractAddress;
    if (a) return a;
  } catch { /* cai no erro abaixo */ }
  throw new Error(`nao achei o LTA em ${file}. O ./lab/lab.sh ja terminou o deploy? (CHAIN_ID=${chainId})`);
}

export function chainClients() {
  const { rpcUrl, chainId } = chainEnv();
  const chain = defineChain({ id: chainId, name: 'lab', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
  return { rpcUrl, chain, chainId, pub: createPublicClient({ chain, transport: http(rpcUrl) }), lta: ltaAddress(chainId) };
}
