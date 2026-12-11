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
  const { chainClients, MNEMONIC } = await import('../app/chain.js');
  const { createWalletClient, http, parseAbi, parseUnits } = await import('viem');
  const { mnemonicToAccount } = await import('viem/accounts');
  const c = chainClients();
  const erc20 = parseAbi(['function transfer(address,uint256) returns (bool)', 'function mint(address,uint256)', 'function balanceOf(address) view returns (uint256)']);
  const buyer = mnemonicToAccount(MNEMONIC, { addressIndex: 8 });
  const other = mnemonicToAccount(MNEMONIC, { addressIndex: 7 }).address;
  const wallet = createWalletClient({ account: buyer, chain: c.chain, transport: http(c.rpcUrl) });
  const wait = (hash) => c.pub.waitForTransactionReceipt({ hash });
  const need = parseUnits('500', 18);
  if ((await c.pub.readContract({ address: c.lta, abi: erc20, functionName: 'balanceOf', args: [buyer.address] })) < need) {
    await wait(await wallet.writeContract({ address: c.lta, abi: erc20, functionName: 'mint', args: [buyer.address, need] })); // faucet livre do MockERC20
  }
  // transfere `amount` (unidades base) de LTA e devolve o hash ja confirmado
  const transfer = async (to, amount) => {
    const hash = await wallet.writeContract({ address: c.lta, abi: erc20, functionName: 'transfer', args: [to, amount] });
    await wait(hash);
    return hash;
  };
  return { transfer, other, parseUnits, payer: buyer.address };
}
