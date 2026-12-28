// Groupings of boards (docs/proposals/board-sheets.md section 3): export and
// import carry them, and neither they nor their failures touch a board.
// Nothing in the interface shows them yet (workflow map row 27B).
import { readFileSync } from 'node:fs';
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test, type Tether } from './fixtures';
import { clickExport, importFile, ioMsg, jsonFile } from './helpers/media';

const visual = boardDoc('Auburn [visual]', 1, [cardDoc('v1', 1, 0, 0, 'Look')]);
const arch = {
  ...boardDoc('Auburn [architecture]', 2, [cardDoc('a1', 1, 0, 0, 'Host')]),
  lock: true,
};
const stem = boardDoc('Stem', 3);
const boards = { 'boards/visual': visual, 'boards/arch': arch, 'boards/stem': stem };
const auburn = {
  name: 'Auburn',
  createdAt: 9,
  sheets: [
    { id: 'visual', name: 'Visual' },
    { id: 'arch', name: 'Architecture' },
  ],
};
const file = (groups: unknown) => ({
  app: 'tether-board',
  format: 1,
  boards: [
    { id: 'visual', ...visual },
    { id: 'new', ...stem },
  ],
  groups,
});
const boot = (tb: Tether, docs: object = {}) =>
  tb.boot({ hash: 'b-visual', claude: { db: { docs: { ...boards, ...docs } } } });

test('grouped boards load, edit and save as before, and the grouping is not rewritten', async ({
  tb,
}) => {
  const fake = await boot(tb, { 'groups/g': auburn });
  await expect(tb.boardName).toHaveText('Auburn [visual]');
  await tb.openBoardPanel();
  expect(await tb.boardNames()).toEqual(['Auburn [visual]', 'Auburn [architecture]', 'Stem']);
  await tb.typeTitle('v1', '!');
  await tb.leaveField();
  await tb.expectSaved('visual', boardDoc('Auburn [visual]', 1, [cardDoc('v1', 1, 0, 0, 'Look!')]));
  expect((await fake.writes()).map((w) => w.path)).toEqual(['boards/visual']);
  expect(await fake.serverDocs('groups')).toEqual({ g: auburn });
});

test('export lists the groupings that hold, after the boards', async ({ tb }) => {
  const fake = await boot(tb, {
    'groups/g': { ...auburn, sheets: [{ id: 'gone', name: 'Gone' }, ...auburn.sheets] },
    'groups/late': { name: 'Late', createdAt: 10, sheets: [{ id: 'arch', name: 'Again' }] },
  });
  await clickExport(tb);
  await expect(ioMsg(tb)).toContainText('Exported 3 boards');
  const out = JSON.parse(String((await fake.saves())[0]!.data)) as Record<string, unknown>;
  expect(Object.keys(out)).toEqual(['app', 'format', 'exportedAt', 'boards', 'groups']);
  expect(out.groups).toEqual([{ id: 'g', ...auburn }]);
});

test('import groups the new boards under their new ids and leaves the existing grouping alone', async ({
  tb,
}) => {
  const fake = await boot(tb, { 'groups/g': auburn });
  await importFile(
    tb,
    jsonFile(
      'b.json',
      file([
        {
          id: 'g',
          name: 'Auburn',
          createdAt: 9,
          sheets: [
            { id: 'visual', name: 'Visual' },
            { id: 'arch', name: 'Not in the file' },
            { id: 'new', name: 'Stem' },
          ],
        },
        { id: 'h', name: 'Nothing here', sheets: [{ id: 'arch', name: 'x' }] },
      ]),
    ),
  );
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  const [copy, group] = [tb.ids[0]!, tb.ids[1]!];
  expect(await fake.serverDocs('groups')).toEqual({
    g: auburn,
    [group]: {
      name: 'Auburn (imported)',
      createdAt: FIXED_NOW,
      sheets: [
        { id: copy, name: 'Visual' },
        { id: 'new', name: 'Stem' },
      ],
    },
  });
  expect((await fake.writes()).map((w) => w.path)).toEqual([
    'boards/' + copy,
    'boards/new',
    'groups/' + group,
  ]);
  expect(await fake.serverDocs('boards')).toMatchObject({ visual, arch, stem });
});

test('import: a board two groupings of the file claim stays with the first', async ({ tb }) => {
  const fake = await boot(tb);
  const claim = (name: string) => ({ name, sheets: [{ id: 'new', name: 'Stem' }] });
  await importFile(tb, jsonFile('b.json', file([claim('First'), claim('Second')])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  const ages = Object.values(await fake.serverDocs('groups')).map((g) => [g.name, g.createdAt]);
  expect(ages).toEqual([
    ['First', FIXED_NOW],
    ['Second', FIXED_NOW + 1],
  ]);
});

test('import brings back a deleted board: the grouping that still lists it has it, with no copy', async ({
  tb,
}) => {
  const kept = { ...auburn, sheets: [{ id: 'new', name: 'Stem' }] };
  const fake = await boot(tb, { 'groups/g': kept });
  await importFile(tb, jsonFile('b.json', file([{ id: 'g', ...kept }])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  expect(await fake.serverDocs('groups')).toEqual({ g: kept });
});

test('once live sync stopped, groupings are not changed; importing boards still works', async ({
  tb,
}) => {
  const fake = await tb.boot({
    hash: 'b-visual',
    claude: { db: { docs: { ...boards, 'groups/g': auburn } } },
  });
  await fake.failListeners('unavailable');
  await importFile(tb, jsonFile('b.json', file([{ ...auburn, id: 'g' }])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards, but not how they were grouped.');
  expect(await fake.serverDocs('groups')).toEqual({ g: auburn });
});

test('a grouping that can’t be written: the boards are imported, and it says so', async ({
  tb,
}) => {
  const fake = await boot(tb);
  await fake.failNext({ op: 'db.set', code: 'not_granted', path: 'groups/0000000200' });
  await importFile(tb, jsonFile('b.json', file([{ ...auburn, id: 'g' }])));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards, but not how they were grouped.');
  await expect(ioMsg(tb)).toHaveAttribute('data-kind', 'error');
  expect(await fake.serverDocs('groups')).toEqual({});
  expect(Object.keys(await fake.serverDocs('boards'))).toHaveLength(5);
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('groupings that can’t be read: boards load and save, and the app stays on the db', async ({
  tb,
}) => {
  const fake = await tb.boot({
    hash: 'b-visual',
    clock: 'manual',
    claude: { useDelayMs: { db: 100 }, db: { docs: boards } },
  });
  await fake.failNext({ op: 'db.onSnapshot', code: 'unavailable', path: 'groups' });
  await tb.tick(200);
  await expect(tb.boardName).toHaveText('Auburn [visual]');
  expect((await fake.deliveries()).filter((d) => d.kind === 'error')).toHaveLength(1);
  await tb.typeTitle('v1', '!');
  await tb.leaveField();
  await tb.tick(1_000);
  await expect
    .poll(async () => (await fake.writes()).map((w) => [w.path, w.status]))
    .toEqual([['boards/visual', 'confirmed']]);
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('local mode: groupings are kept through a board’s save, exported, and imported', async ({
  tb,
  page,
}) => {
  const groups = { g: auburn };
  await tb.boot({
    claude: { absent: true },
    hash: 'b-visual',
    localStorage: { [KEYS.boards]: JSON.stringify({ boards: { visual, arch }, groups }) },
  });
  await tb.typeTitle('v1', '!');
  await tb.leaveField();
  const stored = async () =>
    JSON.parse((await tb.localItem(KEYS.boards))!) as Record<string, Record<string, unknown>>;
  await expect.poll(async () => JSON.stringify((await stored()).boards)).toContain('Look!');
  expect((await stored()).groups).toEqual(groups);

  const download = page.waitForEvent('download');
  await clickExport(tb);
  const text = readFileSync(await (await download).path(), 'utf8');
  expect((JSON.parse(text) as { groups: unknown }).groups).toEqual([{ id: 'g', ...auburn }]);

  await importFile(tb, jsonFile('b.json', text));
  await expect(ioMsg(tb)).toHaveText('Imported 2 boards.');
  const after = await stored();
  expect(after.groups!.g).toEqual(auburn);
  expect(Object.values(after.groups!)).toHaveLength(2);
  expect(after.boards!.arch).toEqual(arch);
});
