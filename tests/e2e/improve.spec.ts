import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { guest, move, stored, watchErrors } from './helpers';

const PGN = readFileSync('tests/fixtures/games.pgn', 'utf8');
interface Ex {
  id: string;
  fen: string;
  solution: string[];
  origin: string;
  gameId: string;
  ply: number;
}

test('import, analyse, retry a mistake, train, keep progress, back up and restore', async ({
  page,
  browser,
}) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Set up my profile' }).click();
  await page.getByLabel('Your name').fill('Tester');
  await page.getByRole('button', { name: 'Save and import a PGN' }).click();
  await page.getByLabel(/paste/i).fill(PGN);
  await page.getByRole('button', { name: 'Import pasted games' }).click();
  await expect(page.getByText('Added 12 games.')).toBeVisible();
  await page.getByLabel(/paste/i).fill(PGN);
  await page.getByRole('button', { name: 'Import pasted games' }).click();
  await expect(page.getByText(/12 already here/)).toBeVisible();

  // The queue analyses the newest ten with the real engine.
  await expect
    .poll(async () => (await stored<unknown[]>(page, 'analyses')).length, { timeout: 150_000 })
    .toBeGreaterThanOrEqual(10);
  const mistakes = (await stored<Ex[]>(page, 'exercises')).filter((e) => e.origin === 'mistake');
  expect(mistakes.length).toBeGreaterThan(0);

  const ex = mistakes.find((e) => e.solution[0]!.length === 4)!;
  await page.goto(`/#/games/${ex.gameId}?retry=${ex.ply}`);
  await move(page, ex.solution[0]!);
  await expect(page.getByText('You just beat your past self', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the review' }).click();
  await expect(page.getByRole('tab', { name: 'Move by move' })).toHaveAttribute('aria-selected', 'true');

  await page.goto('/#/dna');
  await expect(page.getByText(/from 1\d analysed games/)).toBeVisible();

  // Train: solve every item with its stored solution.
  await page.goto('/#/training');
  await page.getByRole('radio', { name: '5 min', exact: true }).check();
  await page.getByRole('button', { name: 'Build my session' }).click();
  await expect(page.getByText(/Exercise 1 of/)).toBeVisible();
  const [session] = await stored<
    { id: string; items: { exercise: Ex & { kind: string; skill: string } }[] }[]
  >(page, 'sessions');
  for (const [i, { exercise }] of session!.items.entries()) {
    await expect(page.getByText(`Exercise ${i + 1} of ${session!.items.length}`)).toBeVisible();
    if (i === 1) {
      // Progress survives a refresh in the middle of a session.
      await page.reload();
      await expect(page.getByText(`Exercise 2 of ${session!.items.length}`)).toBeVisible();
    }
    if (await page.getByText('What is your opponent threatening?').isVisible())
      await page.getByRole('button', { name: 'Show solution' }).count();
    for (let k = 0; k < exercise.solution.length; k += 2) {
      if (await page.getByText('What is your opponent threatening?').isVisible()) {
        for (const sq of await page.locator('[role=gridcell]').all()) {
          if (!(await page.getByText('What is your opponent threatening?').isVisible())) break;
          await sq.click();
        }
      }
      await expect(page.getByRole('heading', { name: /to move$/ })).toBeVisible();
      await page.waitForTimeout(k ? 700 : 0);
      await move(page, exercise.solution[k]!);
    }
    await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();
    await page.getByRole('button', { name: /Next exercise|Finish/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'Session finished' })).toBeVisible();
  const attempts = await stored<unknown[]>(page, 'attempts');
  expect(attempts.length).toBe(session!.items.length + 1);

  // Backup from here, restore into a clean browser.
  await page.goto('/#/settings');
  await page.getByRole('tab', { name: 'Your data' }).click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await guest(other);
  await other.goto('/#/settings');
  await other.getByRole('tab', { name: 'Your data' }).click();
  await other.locator('input[type=file][accept*=json]').setInputFiles(await file.path());
  await expect(other.getByText('Restored 1 profile and 12 games.')).toBeVisible();
  expect((await stored<unknown[]>(other, 'attempts')).length).toBe(attempts.length);
  await other.getByRole('tab', { name: 'You and your coach' }).click();
  await other.getByRole('button', { name: 'Switch to Tester' }).click();
  await other.goto('/#/games');
  await expect(
    other.getByText('Tester', { exact: false }).or(other.getByRole('table')).first(),
  ).toBeVisible();
  await fresh.close();
  expect(errors).toEqual([]);
});
