import { expect, test } from '@playwright/test';

test('первый экран показывает «Тобол»', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByTestId('app-home-title')).toContainText('Тобол');
  await expect(page).toHaveTitle(/Тобол/);
  expect(errors).toEqual([]);
});

test('неизвестный адрес — «Экран не найден» и ссылка на главный', async ({ page }) => {
  await page.goto('/#/nope');
  await expect(page.getByTestId('app-notfound-title')).toBeVisible();

  await page.getByRole('link', { name: 'На главный экран' }).click();
  await expect(page.getByTestId('app-home-title')).toContainText('Тобол');
});
