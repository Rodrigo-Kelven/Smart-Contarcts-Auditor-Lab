// Entrada da loja: SHOP_MODE=vulnerable|fixed (portas 3001/3002), SHOP_PAYMENT=chain|mock,
// RPC_URL/CHAIN_ID (obrigatorios, exceto em mock), DASHBOARD_URL (opcional, eventos para o painel).
import { createShop } from './app/shop.js';

const mode = process.env.SHOP_MODE;
if (!['vulnerable', 'fixed'].includes(mode)) { console.error('[erro] defina SHOP_MODE=vulnerable|fixed.'); process.exit(1); }
const payment = process.env.SHOP_PAYMENT ?? 'chain';
if (!['chain', 'mock'].includes(payment)) { console.error('[erro] SHOP_PAYMENT=chain|mock.'); process.exit(1); }
const port = Number(process.env.SHOP_PORT ?? (mode === 'vulnerable' ? 3001 : 3002));

createShop({ mode, payment, dashboardUrl: process.env.DASHBOARD_URL }).listen(port, '127.0.0.1', () =>
  console.log(`Loja [${mode}, pagamento ${payment}] em http://127.0.0.1:${port}`));
