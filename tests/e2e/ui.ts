import { expect, type Locator, type Page } from '@playwright/test';

/** The row of the nth file in the queue. */
export const row = (page: Page, index = 0): Locator => page.getByTestId('job-card').nth(index);

/**
 * Opens the inspector for a row (its options, properties and, later, its result) and returns
 * it. On wide screens the first file added opens there by itself; clicking the row's title is
 * how any other file gets there.
 */
export async function inspect(page: Page, card: Locator): Promise<Locator> {
  const id = await card.getAttribute('data-id');
  await card.getByTestId('options-toggle').click();
  const inspector = page.getByTestId('inspector');
  await expect(inspector).toHaveAttribute('data-job', id ?? '');
  return inspector;
}

/** The open list of one of the site's own dropdowns (`Select`): the field's test id plus `-menu`. */
async function menuOf(select: Locator): Promise<Locator> {
  const testId = await select.getAttribute('data-testid');
  return select.page().getByTestId(`${testId}-menu`);
}

/**
 * Opens a dropdown and brings the option with `value` into view: when the list has tabs, the
 * tab that holds the value is switched to first (each tab lists its values in `data-values`).
 */
async function reveal(select: Locator, value: string): Promise<Locator> {
  await select.click();
  const menu = await menuOf(select);
  const tab = menu.locator(`[role="tab"][data-values~="${value}"]`);
  if ((await tab.count()) > 0 && (await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
  return menu.locator(`[role="option"][data-value="${value}"]`);
}

/**
 * Picks a value in one of the site's own dropdowns: a button that opens a list, so Playwright's
 * `selectOption` does not apply. The field reports its value in `data-value`.
 */
export async function choose(select: Locator, value: string): Promise<void> {
  const option = await reveal(select, value);
  await option.click();
  await expect(select).toHaveAttribute('data-value', value);
}

/** The text of one option in a dropdown, read by opening the list and closing it again. */
export async function optionText(select: Locator, value: string): Promise<string> {
  const option = await reveal(select, value);
  const text = await option.innerText();
  await select.page().keyboard.press('Escape');
  await expect(await menuOf(select)).toHaveCount(0);
  return text.replace(/\s+/g, ' ').trim();
}
