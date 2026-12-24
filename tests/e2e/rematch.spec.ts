import { expect, test } from '@playwright/test';
import { guest, move, stored, watchErrors } from './helpers';

test('flips the board, offers a rematch, and shows captures in the review', async ({ page }) => {
  const errors = watchErrors(page);
  await guest(page);
  await page.goto('/#/sparring');
  await page.getByRole('radio', { name: 'White', exact: true }).check();
  await page.getByText('Hide the opponent’s strength').click();
  await page.getByRole('button', { name: 'Start game' }).click();
  const top = async (sq: string) => (await page.locator(`[data-sq=${sq}]`).first().boundingBox())!.y;
  const name = (await page.locator('.plate strong').first().innerText()).trim();

  expect(await top('a8')).toBeLessThan(await top('a1'));
  await page.getByRole('button', { name: 'Flip board' }).click();
  expect(await top('a1')).toBeLessThan(await top('a8'));
  await expect(page.locator('.plate strong').last()).toHaveText(name);
  // Moves still work from the other side.
  await move(page, 'e2e4');
  await expect(page.locator('.moves button')).toHaveCount(2, { timeout: 20_000 });
  await page.keyboard.press('f');
  expect(await top('a8')).toBeLessThan(await top('a1'));
  await page.keyboard.press('f');
  // The square with the keyboard focus must not cover its piece.
  const focused = page.locator('.sq:focus-visible');
  await expect(focused).toHaveAttribute('data-sq', 'e4');
  await expect(focused).toHaveCSS('z-index', 'auto');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/rm-flip.png` });

  await page.getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await expect(page.getByRole('heading', { name: 'You lost' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/rm-end.png` });
  await page.getByRole('button', { name: 'Rematch as Black' }).click();

  // Same opponent, no longer hidden, who now moves first. The board faces the player again.
  await expect(page.locator('.plate strong').first()).toHaveText(name);
  await expect(page.getByText('Strength and style hidden')).toBeHidden();
  await expect(page.locator('.moves button')).toHaveCount(1, { timeout: 20_000 });
  expect(await top('a1')).toBeLessThan(await top('a8'));
  type Live = { value: { config: { source: string; color: string; opponent: { name: string } } } };
  const { config } = (await stored<Live>(page, 'kv', 'activeGame')).value;
  expect(config).toMatchObject({ source: 'sparring', color: 'b', opponent: { name } });

  await page.goto('/#/games?import=1');
  await page
    .getByLabel(/paste/i)
    .fill(
      '[White "Rival"]\n[Black "Guest"]\n[Result "1-0"]\n\n1. e4 d5 2. exd5 Qxd5 3. Nc3 Qe5+ 4. Be2 Qxe2+ 5. Ngxe2 1-0',
    );
  await page.getByRole('button', { name: 'Import pasted games' }).click();
  await page.locator('a[href*="#/games/"]', { hasText: 'Rival' }).first().click();
  await page.getByRole('button', { name: 'Last move' }).click();
  await expect(page.getByRole('img', { name: 'Captured: 1 queen, 1 pawn. Ahead by 6.' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous move' }).click();
  await expect(page.getByRole('img', { name: 'Captured: 1 pawn.', exact: true })).toBeVisible();
  if (process.env.SHOTS) {
    await expect(page.getByRole('heading', { name: /Qxe2\+ is a blunder/ })).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `${process.env.SHOTS}/rm-rev.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/rm-rev-m.png` });
  }
  expect(errors).toEqual([]);
});
