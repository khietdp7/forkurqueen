import { expect, type Page } from '@playwright/test';

export async function guest(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start as guest' }).click();
  await expect(page.getByRole('link', { name: 'Sparring' }).first()).toBeVisible();
}

/** Click-to-move, the same way a person without drag would. */
export async function move(page: Page, uci: string) {
  await page
    .locator(`button[data-sq="${uci.slice(0, 2)}"], [role=gridcell][data-sq="${uci.slice(0, 2)}"]`)
    .click();
  await page.locator(`[role=gridcell][data-sq="${uci.slice(2, 4)}"]`).click();
  if (uci[4])
    await page
      .getByRole('dialog', { name: 'Choose a promotion piece' })
      .getByRole('button', { name: 'queen' })
      .click();
}

/** Reads a record straight from IndexedDB, to check what was really stored. */
export const stored = <T>(page: Page, table: string, key?: string): Promise<T> =>
  page.evaluate(
    ([t, k]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('fork-ur-queen');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const s = open.result.transaction(t!).objectStore(t!);
          const r = k ? s.get(k) : s.getAll();
          r.onsuccess = () => {
            resolve(r.result);
            open.result.close();
          };
        };
      }),
    [table, key] as const,
  ) as Promise<T>;

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}
