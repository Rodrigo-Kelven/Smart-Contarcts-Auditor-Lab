import { randomBytes } from 'node:crypto';

export const MODE = process.env.SHOP_MODE ?? 'vulnerable';
export const MOCK = process.env.SHOP_PAYMENT === 'mock';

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
  const { chainClients, MNEMONIC, DEPOSIT_SELECTOR } = await import('../app/chain.js');
  const { createWalletClient, http } = await import('viem');
  const { mnemonicToAccount } = await import('viem/accounts');
  const c = chainClients();
  const buyer = mnemonicToAccount(MNEMONIC, { addressIndex: 8 });
  const other = mnemonicToAccount(MNEMONIC, { addressIndex: 7 }).address;
  const wallet = createWalletClient({ account: buyer, chain: c.chain, transport: http(c.rpcUrl) });
  // envia `value` wei com a chamada deposit() para `to` e devolve o hash ja confirmado
  const deposit = async (to, value) => {
    const hash = await wallet.sendTransaction({ to, data: DEPOSIT_SELECTOR, value });
    await c.pub.waitForTransactionReceipt({ hash });
    return hash;
  };
  return { deposit, other, payer: buyer.address, treasuries: c.treasuries, pub: c.pub };
}
