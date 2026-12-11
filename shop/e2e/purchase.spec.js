// Fase 1: compra normal pela interface (busca, carrinho, checkout, pagamento). Passa nas duas variantes.
import { test, expect } from '@playwright/test';
import { MOCK, fakeHash } from './helpers.js';

test('compra normal: busca, carrinho, checkout e pagamento', async ({ page }) => {
  await page.goto('/');
  await page.fill('input[name=q]', 'pizza');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.locator('h1')).toContainText('pizza');
  await page.locator('#results .add').first().click();
  await page.goto('/');
  await expect(page.locator('#cart li')).toHaveCount(1);
  if (!MOCK) { // fluxo real: carteira gerada no navegador (faucet), assina deposit() e a loja confere on-chain
    await page.click('#gen-wallet');
    await expect(page.locator('#acct')).toContainText('0x');
    await expect(page.locator('#bal')).not.toHaveText('-');
  }
  await page.click('#checkout');
  await expect(page.locator('#order-id')).not.toBeEmpty();
  if (MOCK) {
    await page.locator('details summary').click();
    await page.fill('#txhash', fakeHash());
    await page.click('#pay-manual');
  } else await page.click('#pay');
  await expect(page.locator('#status')).toHaveText('Pedido pago', { timeout: 60_000 });
});
