// Entrada da loja (UMA so): SHOP_MODE=vulnerable|fixed e o modo INICIAL de cada sessao (o front troca), porta 3001. SHOP_PAYMENT=chain|mock,
// RPC_URL/CHAIN_ID (obrigatorios, exceto em mock), DASHBOARD_URL (opcional, eventos para o painel).
import { createShop } from './app/shop.js';

const mode = process.env.SHOP_MODE ?? 'fixed';
if (!['vulnerable', 'fixed'].includes(mode)) { console.error('[erro] defina SHOP_MODE=vulnerable|fixed.'); process.exit(1); }
const payment = process.env.SHOP_PAYMENT ?? 'chain';
if (!['chain', 'mock'].includes(payment)) { console.error('[erro] SHOP_PAYMENT=chain|mock.'); process.exit(1); }
const port = Number(process.env.SHOP_PORT ?? 3001);

createShop({ mode, payment, dashboardUrl: process.env.DASHBOARD_URL }).listen(port, '127.0.0.1', () =>
  console.log(`Loja [${mode}, pagamento ${payment}] em http://127.0.0.1:${port}`));
