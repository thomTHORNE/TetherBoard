// Links between boards (docs/proposals/links-between-sheets.md section 6):
// export and import carry them, and neither they nor their failures touch a
// board. The interface is in crosslinks-ui.spec.ts.
import { readFileSync } from 'node:fs';
import { boardDoc, cardDoc, expect, KEYS, STATUS, test, type Tether } from './fixtures';
import { clickExport, importFile, ioMsg, jsonFile } from './helpers/media';

const menu = boardDoc('Menu', 1, [cardDoc('rolls', 1, 0, 0, 'Rolls')]);
const opening = {
  ...boardDoc('Opening', 2, [cardDoc('breakfast', 1, 0, 0, 'Breakfast')]),
  lock: true,
};
const stem = boardDoc('Stem', 3);
const boards = { 'boards/menu': menu, 'boards/opening': opening, 'boards/stem': stem };
const end = (board: string, card: string, title: string) => ({ board, card, num: 1, title });
const link = {
  a: end('menu', 'rolls', 'Rolls'),
  b: end('opening', 'breakfast', 'Breakfast'),
  dir: 'forward',
  label: 'needed for',
  createdAt: 9,
};
const file = (crosslinks: unknown) => ({
  app: 'tether-board',
  format: 1,
  boards: [
    { id: 'menu', ...menu },
    { id: 'opening', ...opening },
  ],
  crosslinks,
});
const boot = (tb: Tether, docs: object = {}) =>
  tb.boot({ hash: 'b-menu', claude: { db: { docs: { ...boards, ...docs } } } });

test('linked boards load, edit and save as before, and the link is not rewritten', async ({
  tb,
}) => {
  const fake = await boot(tb, { 'crosslinks/l': link });
  await tb.typeTitle('rolls', '!');
  await tb.leaveField();
  await tb.expectSaved('menu', boardDoc('Menu', 1, [cardDoc('rolls', 1, 0, 0, 'Rolls!')]));
  expect((await fake.writes()).map((w) => w.path)).toEqual(['boards/menu']);
  expect(await fake.serverDocs('crosslinks')).toEqual({ l: link });
});

test('export of all boards lists the links between them, after the boards; of one board, none', async ({
  tb,
}) => {
  const fake = await boot(tb, {
    'crosslinks/young': { ...link, createdAt: 10, b: end('opening', 'gone', 'Gone') },
    'crosslinks/l': link,
    'crosslinks/orphan': { ...link, a: end('menu', 'x', ''), b: end('opening', 'gone', '') },
    'crosslinks/away': { ...link, b: end('deleted', 'x', '') },
    'crosslinks/broken': { a: link.a },
  });
  await clickExport(tb);
  await expect(ioMsg(tb)).toContainText('Exported 3 boards');
  await tb.page.locator('#export-open').click();
  await expect(ioMsg(tb)).toContainText('Exported Menu');
  const [all, one] = (await fake.saves()).map(
    (s) => JSON.parse(String(s.data)) as Record<string, unknown>,
  );
  expect(Object.keys(all!)).toEqual(['app', 'format', 'exportedAt', 'boards', 'crosslinks']);
  expect(all!.crosslinks).toEqual([
    { id: 'l', ...link },
    { id: 'young', ...link, createdAt: 10, b: end('opening', 'gone', 'Gone') },
  ]);
  expect(one).not.toHaveProperty('crosslinks');
});

test('import links the new boards under their new ids and writes no existing board or link', async ({
  tb,
}) => {
  const fake = await boot(tb, { 'crosslinks/l': link });
  const other = { ...link, b: end('stem', 'x', 'Not in the file') };
  await importFile(
    tb,
    jsonFile('b.json', file([{ id: 'l', ...link }, { id: 'm', ...other }, null, 'x'])),
  );
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  const [a, b, l] = tb.ids as [string, string, string];
  expect(await fake.serverDocs('crosslinks')).toEqual({
    l: link,
    [l]: { ...link, a: { ...link.a, board: a }, b: { ...link.b, board: b } },
  });
  expect((await fake.writes()).map((w) => w.path)).toEqual([
    'boards/' + a,
    'boards/' + b,
    'crosslinks/' + l,
  ]);
  expect(await fake.serverDocs('boards')).toMatchObject({ menu, opening, stem });
});

test('import brings back deleted boards: the link that is still there is not doubled', async ({
  tb,
}) => {
  const fake = await tb.boot({
    hash: 'b-stem',
    claude: { db: { docs: { 'boards/stem': stem, 'crosslinks/l': link } } },
  });
  await importFile(tb, jsonFile('b.json', file([{ id: 'l', ...link }])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  expect(await fake.serverDocs('crosslinks')).toEqual({ l: link });
});

test('a link that can’t be written: the boards are imported, and it says so', async ({ tb }) => {
  const fake = await boot(tb);
  await fake.failNext({ op: 'db.set', code: 'not_granted', path: 'crosslinks/0000000300' });
  await importFile(tb, jsonFile('b.json', file([{ id: 'l', ...link }])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards, but not the links between them.');
  await expect(ioMsg(tb)).toHaveAttribute('data-kind', 'error');
  expect(await fake.serverDocs('crosslinks')).toEqual({});
  expect(Object.keys(await fake.serverDocs('boards'))).toHaveLength(5);
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('links that can’t be read: boards load and save, and the app stays on the db', async ({
  tb,
}) => {
  const fake = await tb.boot({
    hash: 'b-menu',
    clock: 'manual',
    claude: { useDelayMs: { db: 100 }, db: { docs: boards } },
  });
  await fake.failNext({ op: 'db.onSnapshot', code: 'unavailable', path: 'crosslinks' });
  await tb.tick(200);
  await expect(tb.boardName).toHaveText('Menu');
  expect((await fake.deliveries()).filter((d) => d.kind === 'error')).toHaveLength(1);
  await tb.typeTitle('rolls', '!');
  await tb.leaveField();
  await tb.tick(1_000);
  await expect
    .poll(async () => (await fake.writes()).map((w) => [w.path, w.status]))
    .toEqual([['boards/menu', 'confirmed']]);
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('local mode: links are kept through a board’s save, exported, and imported', async ({
  tb,
  page,
}) => {
  const crosslinks = { l: link };
  await tb.boot({
    claude: { absent: true },
    hash: 'b-menu',
    localStorage: { [KEYS.boards]: JSON.stringify({ boards: { menu, opening }, crosslinks }) },
  });
  await tb.typeTitle('rolls', '!');
  await tb.leaveField();
  const stored = async () =>
    JSON.parse((await tb.localItem(KEYS.boards))!) as Record<string, Record<string, unknown>>;
  await expect.poll(async () => JSON.stringify((await stored()).boards)).toContain('Rolls!');
  expect((await stored()).crosslinks).toEqual(crosslinks);

  const download = page.waitForEvent('download');
  await clickExport(tb);
  const text = readFileSync(await (await download).path(), 'utf8');
  expect((JSON.parse(text) as { crosslinks: unknown }).crosslinks).toEqual([{ id: 'l', ...link }]);

  await importFile(tb, jsonFile('b.json', text));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  const after = await stored();
  expect(after.crosslinks!.l).toEqual(link);
  expect(Object.values(after.crosslinks!)).toHaveLength(2);
  expect(after.boards!.opening).toEqual(opening);
});
