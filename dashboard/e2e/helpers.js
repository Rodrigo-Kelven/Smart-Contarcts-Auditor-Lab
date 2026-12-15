import { randomBytes } from 'node:crypto';

export const MODE = process.env.DASH_MODE ?? 'vulnerable';
export const MOCK = process.env.DASH_PAYMENT === 'mock';

// Cliente HTTP com cookie proprio (uma "pessoa"). Sempre contra a baseURL local do playwright.config.
export const newSession = (playwright, baseURL) => playwright.request.newContext({ baseURL });

// Cria um pedido (1 prato) e devolve { orderId, total, payTo, token }.
export async function order(s, dishId = 'd1', body = {}, payer = MOCK_PAYER) {
  await s.post('/api/cart', { data: { dishId, qty: 1 } });
  const r = await s.post('/api/checkout', { data: { payer, ...body } });
  return r.json();
}

// endereco do pagador usado no modo mock (nada e conferido on-chain)
export const MOCK_PAYER = '0x' + '11'.repeat(20);
export const fakeHash = () => `0x${randomBytes(32).toString('hex')}`;

// ---- pagamento on-chain real (so fora do modo mock): contas #7 e #8 da mnemonica PUBLICA do lab
export async function chainTools() {
  const { chainClients, MNEMONIC, readArtifact } = await import('../lib/chain.js');
  const DEPOSIT_SELECTOR = '0xd0e30db0', CLAIM_REWARD_SELECTOR = '0xb88a802f', ATTACK_SELECTOR = '0x9e5faafc';
  const { createWalletClient, http } = await import('viem');
  const { mnemonicToAccount } = await import('viem/accounts');
  const c = chainClients({ rpcUrl: process.env.RPC_URL, chainId: Number(process.env.CHAIN_ID) });
  const buyer = mnemonicToAccount(MNEMONIC, { addressIndex: 8 });
  const otherAcct = mnemonicToAccount(MNEMONIC, { addressIndex: 7 });
  const other = otherAcct.address;
  const wallet = createWalletClient({ account: buyer, chain: c.chain, transport: http(c.rpcUrl) });
  const otherWallet = createWalletClient({ account: otherAcct, chain: c.chain, transport: http(c.rpcUrl) });
  // envia `value` wei com a chamada deposit() para `to` e devolve o hash ja confirmado
  const deposit = async (to, value) => {
    const hash = await wallet.sendTransaction({ to, data: DEPOSIT_SELECTOR, value });
    await c.pub.waitForTransactionReceipt({ hash });
    return hash;
  };
  // implanta um contrato novo (out/<Contrato>.sol/<Nome>.json) com a wallet dada; devolve o endereco
  const deployContract = async (client, contractFile, name, args = [], value) => {
    const { abi, bytecode } = readArtifact(contractFile, name);
    const hash = await client.deployContract({ abi, bytecode, args, value });
    const receipt = await c.pub.waitForTransactionReceipt({ hash });
    return receipt.contractAddress;
  };
  return { deposit, other, otherWallet, payer: buyer.address, wallet, deployContract, parseEther: c.parseEther, CLAIM_REWARD_SELECTOR, ATTACK_SELECTOR, treasuries: c.treasuries(), vaults: c.vaults(), lab: c.lab(), pub: c.pub };
}
