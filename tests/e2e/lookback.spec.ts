import { expect, test } from '@playwright/test';
import { gameFrom } from '../fixtures/helpers';
import { guest, stored, watchErrors } from './helpers';

test('shows captures and looks back without touching the game', async ({ page }) => {
  const errors = watchErrors(page);
  await guest(page);
  await page.goto('/#/sparring');
  await page.getByRole('radio', { name: 'White', exact: true }).check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByRole('button', { name: 'First move' })).toBeDisabled();

  // Continue from a known position, as after a reload.
  const moves = gameFrom('e4 d5 exd5 Qxd5 Nc3 Qe5+ Be2 Qxe2+ Ngxe2 Nc6').moves;
  await page.evaluate(
    (m) =>
      new Promise<void>((done) => {
        const open = indexedDB.open('fork-ur-queen');
        open.onsuccess = () => {
          const t = open.result.transaction('kv', 'readwrite');
          const kv = t.objectStore('kv');
          const r = kv.get('activeGame');
          r.onsuccess = () => kv.put({ ...r.result, value: { ...r.result.value, moves: m } });
          t.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
    moves,
  );
  await page.reload();
  await expect(page.getByRole('img', { name: 'Captured: 1 queen, 1 pawn. Ahead by 6.' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Captured: 1 bishop, 1 pawn.' })).toBeVisible();

  await page.getByRole('button', { name: 'Previous move' }).click();
  await page.getByRole('button', { name: 'Previous move' }).click();
  await expect(page.locator('[data-piece=bqe2]')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Captured: 1 pawn.', exact: true })).toBeVisible();
  // The past cannot be played on.
  await expect(page.getByRole('grid')).toHaveCount(0);
  await page.getByRole('button', { name: 'First move' }).click();
  await expect(page.locator('[data-piece=wpe2]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-piece=wpe4]')).toBeVisible();
  await page.getByRole('button', { name: 'Qxd5' }).click();
  await expect(page.locator('[data-piece=bqd5]')).toBeVisible();
  await expect(page.getByText('Looking back. Your move.')).toBeVisible();
  await page.getByRole('button', { name: 'Latest move' }).click();

  // After using the mouse on the board, the arrow keys still step through the game.
  await page.locator('[role=gridcell][data-sq=d2]').click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-piece=bnb8]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  // The pawn picked up before looking back is still selected.
  await page.locator('[role=gridcell][data-sq=d4]').click();
  type Live = { value: { moves: { san: string }[] } };
  // Looking back while the opponent thinks ends when the reply arrives.
  await page.keyboard.press('Home');
  await expect
    .poll(async () => (await stored<Live>(page, 'kv', 'activeGame')).value.moves.length, { timeout: 30_000 })
    .toBe(12);
  await expect(page.getByRole('button', { name: 'Latest move' })).toBeDisabled();
  await expect(page.locator('[data-piece=wpd4], [data-piece=bnd4]')).toBeVisible();
  expect((await stored<Live>(page, 'kv', 'activeGame')).value.moves[10]!.san).toBe('d4');
  expect(errors).toEqual([]);

  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Previous move' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/lb-d.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/lb-m.png` });
  }
});
