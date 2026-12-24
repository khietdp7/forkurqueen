import { expect, test } from '@playwright/test';
import { guest, move, watchErrors } from './helpers';

// Black drops the queen on move 8, and castling comes earlier.
const PGN = `[White "Rival"]
[Black "Guest"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 6. Bg5 h6 7. Bh4 g5 8. Bg3 Qe7 9. Nc3 Qe6 10. Bxe6 Bxe6 1-0`;

test('a review explains every move and has a what-if board ready', async ({ page }) => {
  const errors = watchErrors(page);
  await guest(page);
  await page.goto('/#/games?import=1');
  await page.getByLabel(/paste/i).fill(PGN);
  await page.getByRole('button', { name: 'Import pasted games' }).click();
  await expect(page.getByText(/Added 1 game/)).toBeVisible();
  await page.locator('a[href*="#/games/"]').first().click();
  await expect(page.getByText(/accuracy/).first()).toBeVisible({ timeout: 60_000 });
  const side = page.getByRole('button', { name: /^Black, / });
  if (await side.isVisible()) await side.click();

  // Stepping from the summary answers "why" straight away, for ordinary moves too.
  await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'First move' }).click();
  await page.getByRole('button', { name: 'Next move', exact: true }).click();
  await expect(page.getByRole('heading', { name: /e4 is a book move/ })).toBeVisible();
  await expect(page.getByText(/claims space in the centre/)).toBeVisible();

  await page.getByRole('button', { name: 'Next mistake' }).click();
  await expect(page.getByRole('heading', { name: /Qe6 is a blunder/ })).toBeVisible();
  await expect(page.getByText(/puts the queen on e6, where Bxe6 wins it/)).toBeVisible();

  await page.getByRole('button', { name: 'What goes wrong' }).click();
  await expect(page.locator('[data-piece=wbe6]')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the game' }).click();
  await expect(page.locator('[data-piece=bqe6]')).toBeVisible();

  await page.getByRole('button', { name: 'Better move' }).click();
  await expect(page.getByRole('heading', { name: 'The better move' })).toBeVisible();
  await expect(page.locator('[data-piece=bqe6]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /is (the best|an excellent|a good) move/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the game' }).click();

  // The what-if board starts before the mistake, and judges whatever is tried.
  await page.getByRole('button', { name: 'Try another move' }).click();
  await expect(page.getByText(/Move a black piece on the board/)).toBeVisible();
  await move(page, 'e7e6');
  await expect(page.getByRole('heading', { name: /Qe6 is a blunder/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await move(page, 'c8g4');
  await expect(page.getByRole('heading', { name: /^\S* ?Bg4 is/ })).toBeVisible();
  await page.getByRole('button', { name: 'Play the engine’s move' }).click();
  await expect(page.getByRole('heading', { name: /Bg4 is/ })).toBeHidden();
  if (process.env.SHOTS) {
    await page.getByRole('button', { name: 'Back to the game' }).click();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/rv-d.png` });
    await page.getByRole('button', { name: 'Try another move' }).click();
    await move(page, 'c8g4');
    await expect(page.getByRole('heading', { name: /Bg4 is/ })).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOTS}/rv-w.png` });
    await page.getByRole('button', { name: 'Back to the game' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/rv-m.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('free analysis explains each move and offers the better one', async ({ page }) => {
  await guest(page);
  await page.goto('/#/analysis');
  await page.getByLabel(/Load a FEN/).fill('rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2');
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await move(page, 'g8e7');
  await expect(page.getByRole('heading', { name: /Ne7 is/ })).toBeVisible();
  await move(page, 'd1h5');
  await expect(page.getByRole('heading', { name: /Qh5 is/ })).toBeVisible();
  await move(page, 'a7a6');
  await expect(page.getByRole('heading', { name: /a6 is a blunder/ })).toBeVisible();
  await expect(page.getByText(/White can force checkmate in one move, starting with Qxf7#/)).toBeVisible();
  await page.getByRole('button', { name: /^Play .* instead$/ }).click();
  await expect(page.locator('[data-piece=bpa7]')).toBeVisible();
  await expect(page.getByText(/stops a mating threat/).first()).toBeVisible();
});
