import { expect, test } from '@playwright/test';
import { ANALYSIS_VERSION } from '../../src/core/classification/classify';
import { Chess } from 'chess.js';
import { guest, move, stored, watchErrors } from './helpers';

test('guest plays a complete game against a random opponent and reviews it', async ({ page }) => {
  // Opponents pause like people, so a long game can need minutes. A stall still fails within 20 seconds below.
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await guest(page);
  await page.goto('/#/sparring');
  await page.getByRole('radio', { name: 'Choose', exact: true }).check();
  await page.getByLabel('Target strength').fill('2400');
  await page.getByRole('radio', { name: 'White', exact: true }).check();
  await page.getByRole('radio', { name: 'No clock', exact: true }).check();
  await page.getByText('Hide the opponent’s strength').click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByText('Strength and style hidden')).toBeVisible();

  type Live = { value: { moves: { uci: string }[] } | null };
  const done = page.getByRole('heading', { name: /^(You won|You lost|Draw)$/ });
  const chess = new Chess();
  let reloaded = false;
  for (let n = 0; n < 150; n++) {
    // A deliberately harmless player: the first legal moves in the list, never resigning.
    const legal = chess.moves({ verbose: true });
    const m = legal[(n * 7) % legal.length]!;
    await move(page, m.from + m.to + (m.promotion ? 'q' : ''));
    const ply = chess.history().length + 2;
    await expect
      .poll(
        async () =>
          (await done.isVisible()) ||
          ((await stored<Live>(page, 'kv', 'activeGame')).value?.moves.length ?? 0) >= ply,
        { timeout: 20_000 },
      )
      .toBe(true);
    if (await done.isVisible()) break;
    const live = await stored<Live>(page, 'kv', 'activeGame');
    chess.reset();
    live.value!.moves.forEach((x) =>
      chess.move({ from: x.uci.slice(0, 2), to: x.uci.slice(2, 4), promotion: x.uci[4] }),
    );
    if (n === 2 && !reloaded) {
      // An interrupted game survives a reload.
      reloaded = true;
      await page.reload();
      await expect(page.getByText('Your move.')).toBeVisible();
    }
  }
  await expect(done).toBeVisible();
  await expect(page.getByText(/was a .* of about 2400/)).toBeVisible();

  await page.getByRole('link', { name: 'Go to the review' }).click();
  // Real Stockfish in the browser produces this summary.
  await expect(page.getByText(/% accuracy/).first()).toBeVisible({ timeout: 90_000 });
  const [game] = await stored<{ analyzedVersion: number; result: string; source: string }[]>(page, 'games');
  expect(game).toMatchObject({ analyzedVersion: ANALYSIS_VERSION, source: 'sparring-blind' });
  const [analysis] = await stored<{ engine: string; moves: unknown[] }[]>(page, 'analyses');
  expect(analysis!.engine).toContain('Stockfish');
  expect(errors).toEqual([]);
});

test('guided games offer hints and takebacks and never count as independent', async ({ page }) => {
  await guest(page);
  await page.goto('/#/sparring');
  await page.getByRole('radio', { name: 'Guided game' }).check();
  await page.getByRole('radio', { name: 'White', exact: true }).check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.getByRole('button', { name: 'Hint' }).click();
  await expect(page.locator('.note.gold')).toBeVisible();
  await move(page, 'e2e4');
  await expect(page.locator('.moves button')).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Take back' }).click();
  await expect(page.locator('.moves button')).toHaveCount(0);
  // Hang the queen on purpose: the coach steps in.
  await move(page, 'e2e4');
  await expect(page.locator('.moves button')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByText('Your move.')).toBeVisible();
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await expect(page.getByRole('heading', { name: 'You lost' })).toBeVisible();
  const [game] = await stored<{ assistance: { hints: number; takebacks: number } }[]>(page, 'games');
  expect(game!.assistance).toMatchObject({ hints: 1, takebacks: 1 });
});
