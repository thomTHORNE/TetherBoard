// Exporting the open board (workflow-map row 29B): for an agent, with
// instructions and no pictures, and complete with its pictures.
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import { assetSeed, dataUrl, importFile, ioMsg, jsonFile, WIDE_PNG } from './helpers/media';

const arch = boardDoc('Auburn [architecture]', 1, [
  cardDoc('p', 1, 0, 0, 'Photo', { w: 480, image: { asset: 'asset-1', w: 160, h: 90 } }),
  cardDoc('n', 2, 600, 0, 'Note', { desc: 'old words' }),
]);
const other = boardDoc('Beta <b>x</b>', 2, [cardDoc('o', 1, 0, 0, 'Second')]);
const group = {
  name: 'Auburn',
  createdAt: 9,
  sheets: [{ id: 'arch', name: 'Architecture' }],
};
const boot = (tb: Tether, open = 'arch') =>
  tb.boot({
    hash: 'b-' + open,
    claude: {
      db: { docs: { 'boards/arch': arch, 'boards/beta': other, 'groups/g': group } },
      assets: { items: [assetSeed('asset-1', WIDE_PNG)] },
    },
  });

const head = (tb: Tether) => tb.page.locator('#io-open-name');
async function press(tb: Tether, id: 'export-agent' | 'export-open'): Promise<void> {
  await tb.openBoardPanel();
  await tb.page.locator('#' + id).click();
}
async function lastSave(tb: Tether): Promise<{ filename: string; body: JsonObject }> {
  const saves = (await tb.fake.saves()) as { filename: string; data: string }[];
  const { filename, data } = saves.at(-1)!;
  return { filename, body: JSON.parse(data) as JsonObject };
}

test('the panel names the open sheet or board above its two exports', async ({ tb }) => {
  await boot(tb);
  await tb.openBoardPanel();
  await expect(head(tb)).toHaveText('This sheet: Architecture');
  await expect(tb.page.locator('.board-io button:visible, .board-io label:visible')).toHaveText([
    'Export for an agent',
    'Export with pictures',
    'Export all boards',
    'Import file',
    'Clean up images',
  ]);
  await boot(tb, 'beta');
  await tb.openBoardPanel();
  await expect(head(tb)).toHaveText('This board: Beta <b>x</b>');
});

test('for an agent: the board as edited, no picture data, and the note', async ({ tb }) => {
  await boot(tb);
  await tb.typeTitle('n', '!');
  await tb.leaveField();
  await press(tb, 'export-agent');
  await expect(ioMsg(tb)).toHaveText(
    'Exported Architecture for an agent. It has no pictures, so it isn’t a backup.',
  );
  const { filename, body } = await lastSave(tb);
  expect(filename).toBe('tether-architecture-for-agent-2026-01-01.json');
  expect(body).toMatchObject({
    kind: 'for-agent',
    instructions: { answer: { kind: 'changes', board: 'arch' } },
    board: { id: 'arch', sheet: 'Architecture', sheetOf: 'Auburn' },
  });
  expect(JSON.stringify(body)).toContain('"Note!"');
  expect(JSON.stringify(body)).not.toContain('data:image');
});

test('the agent’s answer imports into the same board, warning only if it changed since', async ({
  tb,
}) => {
  await boot(tb);
  await press(tb, 'export-agent');
  const { body } = await lastSave(tb);
  const { answer } = body.instructions as { answer: JsonObject };
  const op = { op: 'editText', card: 'n', field: 'desc', old: 'old words', new: 'new words' };
  const reply = jsonFile('reply.json', { ...answer, ops: [op] });

  // After a reload too: drawing the board doesn't count as a change.
  await boot(tb);
  await importFile(tb, reply);
  await expect(tb.page.locator('#change-ok')).toHaveText('Apply 1 change');
  await expect(tb.page.locator('.chg-warn')).toHaveCount(0);
  await tb.page.locator('#change-cancel').click();

  await tb.typeTitle('n', '!');
  await tb.leaveField();
  await importFile(tb, reply);
  await expect(tb.page.locator('.chg-warn')).toContainText('changed after it was exported');
  await tb.page.locator('#change-ok').click();
  await expect(tb.card('n').locator('textarea.desc')).toHaveValue('new words');
});

test('importing the export itself says what it is and adds nothing', async ({ tb }) => {
  await boot(tb);
  await press(tb, 'export-agent');
  const { body } = await lastSave(tb);
  await importFile(tb, jsonFile('wrong.json', body));
  await expect(ioMsg(tb)).toHaveText(
    'This is the export for an agent. Import the change file the agent answers with.',
  );
  expect(Object.keys(await tb.fake.serverDocs('boards'))).toHaveLength(2);
});

test('with pictures: an export file of this board alone, which imports as a board of its own', async ({
  tb,
}) => {
  await boot(tb);
  await press(tb, 'export-open');
  await expect(ioMsg(tb)).toHaveText(
    'Exported Architecture to tether-architecture-2026-01-01.json.',
  );
  const { body } = await lastSave(tb);
  expect(body).toEqual({
    app: 'tether-board',
    format: 1,
    exportedAt: '2026-01-01T12:00:00.000Z',
    boards: [{ id: 'arch', ...arch }],
    images: { 'asset-1': dataUrl(WIDE_PNG) },
  });
  await importFile(tb, jsonFile('one.json', body));
  await expect(ioMsg(tb)).toHaveText('Imported 1 board.');
  expect(Object.keys(await tb.fake.serverDocs('boards'))).toHaveLength(3);
});

test('view-only: both exports stay, as Export all boards does', async ({ tb }) => {
  const fake = await boot(tb);
  await fake.revoke();
  await tb.expectViewOnly();
  await press(tb, 'export-agent');
  await expect(ioMsg(tb)).toContainText('Exported Architecture for an agent.');
  await expect(tb.page.locator('#export-open')).toBeVisible();
});
