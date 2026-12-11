// Fase 1: compra normal pela interface (busca, carrinho, checkout, pagamento). Passa nas duas variantes.
import { test, expect } from '@playwright/test';
import { MOCK, chainTools, fakeHash } from './helpers.js';

test('compra normal: busca, carrinho, checkout e pagamento', async ({ page }) => {
  await page.goto('/');
  await page.fill('input[name=q]', 'pizza');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.locator('h1')).toContainText('pizza');
  await page.locator('#results .add').first().click();
  await page.goto('/');
  await expect(page.locator('#cart li')).toHaveCount(1);
  if (!MOCK) await page.fill('#payer', (await chainTools()).payer);
  await page.click('#checkout');
  await expect(page.locator('#order-id')).not.toBeEmpty();

  let hash;
  if (MOCK) hash = fakeHash();
  else {
    const t = await chainTools();
    const [payTo, amount] = [await page.locator('#pay-to').textContent(), await page.locator('#amount').textContent()];
    hash = await t.transfer(payTo, t.parseUnits(amount, 18));
  }
  await page.fill('#txhash', hash);
  await page.click('#pay');
  await expect(page.locator('#status')).toHaveText('Pedido pago');
});
