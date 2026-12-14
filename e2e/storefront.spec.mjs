import { test, expect } from '@playwright/test';

test('storefront loads and can add to cart', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/RAREHOOKS/i);
  await page.getByRole('button', { name: /add to cart/i }).first().click();
  await expect(page.locator('#cartBadge')).toContainText('1');
});

test('admin can log in and view orders', async ({ page }) => {
  await page.goto('/admin');
  await page.getByPlaceholder('Password').fill('TestPass123!');
  await page.getByRole('button', { name: 'LOGIN' }).click();
  await expect(page.getByRole('button', { name: 'Orders' })).toBeVisible();
  await page.getByRole('button', { name: 'Orders' }).click();
  await expect(page.getByText(/orders/i).first()).toBeVisible();
});

test('checkout flow shows payment error when Paystack not configured', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /buy now/i }).first().click();
  await page.getByLabel('Full Name').fill('Test Buyer');
  await page.getByLabel('Email').first().fill('buyer@example.com');
  await page.getByLabel('Phone').fill('+254700000000');
  await page.getByLabel('Street Address').fill('123 Test St');
  await page.getByLabel('City').fill('Nairobi');
  await page.getByRole('button', { name: /continue to payment/i }).click();
  await expect(page.getByRole('button', { name: /pay now/i })).toBeVisible();
  await page.getByLabel('Email Address').fill('buyer@example.com');
  await page.getByRole('button', { name: /pay now/i }).click();
  await expect(page.locator('.payment-form-error')).toContainText(/not configured/i);
});
