import { expect, type Page, test } from '@playwright/test';
import { guest, move, stored, watchErrors } from './helpers';

const drag = async (page: Page, from: string, to: string) => {
  const at = async (sq: string) => {
    const r = (await page.locator(`[role=gridcell][data-sq="${sq}"]`).boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  };
  await page.mouse.move(...(await at(from)));
  await page.mouse.down();
  await page.mouse.move(...(await at(to)), { steps: 5 });
  await page.mouse.up();
};
const load = async (page: Page, fen: string) => {
  await page.getByLabel(/Load a FEN/).fill(fen);
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.locator('[data-piece=wke1]')).toBeVisible();
};

test('castles by moving the king two squares or onto the rook, and explains a refusal', async ({ page }) => {
  await guest(page);
  await page.goto('/#/analysis');
  const fen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
  for (const [to, king, rook] of [
    ['g1', 'g1', 'f1'],
    ['h1', 'g1', 'f1'],
    ['a1', 'c1', 'd1'],
  ] as const)
    for (const how of [move, (p: Page, uci: string) => drag(p, uci.slice(0, 2), uci.slice(2))]) {
      await load(page, fen);
      await how(page, `e1${to}`);
      await expect(page.locator(`[data-piece=wk${king}]`)).toBeVisible();
      await expect(page.locator(`[data-piece=wr${rook}]`)).toBeVisible();
    }
  await load(page, '4k3/8/8/8/5r2/8/8/4K2R w K - 0 1');
  await move(page, 'e1g1');
  await expect(page.getByText(/f1 is attacked/)).toBeVisible();
  await expect(page.locator('[data-piece=wke1]')).toBeVisible();
});

test('premoves queue up, can be cancelled, and play themselves', async ({ page }) => {
  const errors = watchErrors(page);
  // Makes the opponent take its longest natural think, so there is time to premove.
  await page.addInitScript(() => (Math.random = () => 0.99));
  await guest(page);
  await page.goto('/#/sparring');
  await page.getByRole('radio', { name: 'White', exact: true }).check();
  await page.getByRole('radio', { name: 'Choose', exact: true }).check();
  await page.getByLabel('Target strength').fill('1500');
  await page.getByRole('button', { name: 'Start game' }).click();
  await move(page, 'e2e4');

  await move(page, 'd2d4');
  await expect(page.getByText('Premove: d2 to d4')).toBeVisible();
  await expect(page.locator('[data-piece=wpd4]')).toBeVisible();
  await page.locator('[role=gridcell][data-sq=d4]').click({ button: 'right' });
  await expect(page.getByText(/^Premove/)).toBeHidden();
  await expect(page.locator('[data-piece=wpd2]')).toBeVisible();

  await move(page, 'g1f3');
  await drag(page, 'f1', 'e2');
  await drag(page, 'e1', 'h1');
  await expect(page.getByText('Premoves: g1 to f3, f1 to e2, e1 to g1')).toBeVisible();
  type Live = { value: { moves: { san: string }[] } };
  await expect
    .poll(
      async () =>
        (await stored<Live>(page, 'kv', 'activeGame')).value.moves
          .filter((_, i) => i % 2 === 0)
          .map((m) => m.san),
      {
        timeout: 60_000,
      },
    )
    .toEqual(['e4', 'Nf3', 'Be2', 'O-O']);
  await expect(page.getByText(/^Premove/)).toBeHidden();
  expect(errors).toEqual([]);
});
