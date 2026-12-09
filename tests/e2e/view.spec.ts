// The view (pan and zoom) as it is persisted in `tether-view-v2-<id>`.
//
// v1 stores `JSON.stringify(view)`, so the key order of the live object is
// part of what is saved: a view restored from storage keeps its order, one
// made by fitAll gets k,x,y.
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';

const doc = boardDoc('View', 1, [cardDoc('v1', 1, 100, 200, 'One')]);

async function bootWithView(tb: Tether, view: string): Promise<void> {
  await tb.boot({
    claude: { db: { docs: { 'boards/b1': doc } } },
    localStorage: { [KEYS.viewPrefix + 'b1']: view, [KEYS.last]: 'b1' },
  });
}

/** Waits for v1's debounced view save (300 ms) to replace `before`. */
async function storedView(tb: Tether, before: string): Promise<string> {
  await expect.poll(() => tb.localItem(KEYS.viewPrefix + 'b1')).not.toBe(before);
  return (await tb.localItem(KEYS.viewPrefix + 'b1')) ?? '';
}

test('zooming a restored view saves it with its key order unchanged (x,y,k)', async ({
  tb,
  page,
}) => {
  const before = '{"x":10,"y":20,"k":1}';
  await bootWithView(tb, before);
  await page.locator('#zoom-in').click();
  const after = await storedView(tb, before);
  expect(after).toBe('{"x":-116,"y":-48,"k":1.2}');
  await expect(page.locator('#zoom-level')).not.toHaveText('100%');
});

test('zooming a restored k,x,y view keeps that order', async ({ tb, page }) => {
  const before = '{"k":1,"x":10,"y":20}';
  await bootWithView(tb, before);
  await page.locator('#zoom-in').click();
  const after = await storedView(tb, before);
  expect(after).toBe('{"k":1.2,"x":-116,"y":-48}');
});
