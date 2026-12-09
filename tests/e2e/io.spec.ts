// Export / import of all boards and "Clean up images", all in the board
// panel's I/O row (v1-map §2.5 cleanImages, §2.16, §6.4; modules.md §5.9,
// §5.15).
//
// Export payload: {app, format, exportedAt, boards: [{id, name, createdAt,
// cards, seq, frames, links}], images?}, pretty-printed with 2 spaces, saved
// through downloads.save (db mode) or an <a download> link (no Claude).
import { readFileSync } from 'node:fs';
import {
  boardDoc,
  cardDoc,
  expect,
  FIXED_NOW,
  KEYS,
  STATUS,
  test,
  type JsonObject,
  type Tether,
} from './fixtures';
import {
  assetSeed,
  clickCleanImages,
  clickExport,
  dataUrl,
  expectImageShown,
  importFile,
  ioMsg,
  jsonFile,
  TALL_JPG,
  viewSeed,
  WIDE_PNG,
} from './helpers/media';

const FILENAME = 'tether-boards-2026-01-01.json';
const EXPORTED_AT = '2026-01-01T12:00:00.000Z';

const img = (asset: string, w = 160, h = 90) => ({ asset, w, h });
const imageCard = (id: string, num: number, asset: string, title = '') =>
  cardDoc(id, num, 0, 0, title, { w: 480, image: img(asset) });

const alpha = boardDoc('Alpha', 1, [
  imageCard('i1', 1, 'asset-1', 'Photo'),
  cardDoc('a2', 2, 600, 0, 'Note'),
]);
const beta = boardDoc('Beta', 2, [cardDoc('b1c', 1, 0, 0, 'Second')]);
const plainAlpha = boardDoc('Alpha', 1, [cardDoc('a2', 2, 600, 0, 'Note')]);

const ODD_IMAGES_DOC: JsonObject = boardDoc('Odd', FIXED_NOW, [
  cardDoc('s', 1, 0, 0, 's'),
  cardDoc('r', 2, 0, 0, 'r'),
  cardDoc('n', 3, 0, 0, 'n'),
]); // v1's clean() drops all three images

/** An exported board: the document with its id first. */
const exported = (id: string, doc: JsonObject): JsonObject => ({ id, ...doc });

/** The export file v1 writes, as text. */
const payload = (boards: JsonObject[], images?: Record<string, string>): string =>
  JSON.stringify(
    {
      app: 'tether-board',
      format: 1,
      exportedAt: EXPORTED_AT,
      boards,
      ...(images ? { images } : {}),
    },
    null,
    2,
  );

const dbBoards = {
  docs: { 'boards/alpha': alpha, 'boards/beta': beta },
};
/** db mode with alpha and beta stored, and alpha's image. */
const dbClaude = { db: dbBoards, assets: { items: [assetSeed('asset-1', WIDE_PNG)] } };
const ALPHA_HASH = 'b-alpha';

async function expectIo(tb: Tether, text: string, kind = ''): Promise<void> {
  await expect(ioMsg(tb)).toHaveText(text);
  await expect(ioMsg(tb)).toHaveAttribute('data-kind', kind);
}

test.describe('export', () => {
  test('db mode: every board, the open one as edited, with its images, through downloads.save', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      hash: ALPHA_HASH,
      claude: { db: dbBoards, assets: { items: [assetSeed('asset-1', WIDE_PNG)] } },
    });
    // An unsaved edit is exported too: the open board comes from the page.
    await tb.typeTitle('a2', '!');
    await tb.leaveField();
    await clickExport(tb);
    await expectIo(tb, `Exported 2 boards to ${FILENAME}.`);
    const edited = boardDoc('Alpha', 1, [
      imageCard('i1', 1, 'asset-1', 'Photo'),
      cardDoc('a2', 2, 600, 0, 'Note!'),
    ]);
    expect(await fake.saves()).toEqual([
      {
        filename: FILENAME,
        data: payload([exported('alpha', edited), exported('beta', beta)], {
          'asset-1': dataUrl(WIDE_PNG),
        }),
        outcome: 'saved',
      },
    ]);
  });

  test('an image that can’t be fetched is left out and counted after 2.5 s', async ({
    tb,
    errors,
  }) => {
    errors.expect(/Failed to load resource: .*404/);
    const gone = boardDoc('Gone', 1, [imageCard('i1', 1, 'asset-404')]);
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/g': gone } } } });
    await clickExport(tb);
    await expectIo(tb, `Exported 1 board to ${FILENAME}.`);
    expect(await fake.saves()).toEqual([
      { filename: FILENAME, data: payload([exported('g', gone)]), outcome: 'saved' },
    ]);
    await expect(ioMsg(tb)).toHaveText('1 image couldn’t be included.', { timeout: 5_000 });
    await expect(ioMsg(tb)).toHaveAttribute('data-kind', 'error');
  });

  for (const [code, text, kind] of [
    ['declined', 'Export cancelled.', ''],
    ['rate_limited', 'Another save is open. Try again in a moment.', 'error'],
    [
      'unavailable',
      'Export isn’t available in this view. Open the board in a browser to export.',
      'error',
    ],
  ] as const) {
    test(`downloads.save rejected with ${code}`, async ({ tb }) => {
      const fake = await tb.boot({ claude: { db: { docs: { 'boards/beta': beta } } } });
      await fake.failNext({ op: 'downloads.save', code });
      await clickExport(tb);
      await expectIo(tb, text, kind);
      expect(await fake.saves()).toEqual([
        { filename: FILENAME, data: payload([exported('beta', beta)]), outcome: code },
      ]);
    });
  }

  test('inside Claude without downloads, export says it isn’t available', async ({ tb }) => {
    const fake = await tb.boot({
      claude: { capabilities: { downloads: null }, db: { docs: { 'boards/beta': beta } } },
    });
    await clickExport(tb);
    await expectIo(tb, 'Export isn’t available in this view.', 'error');
    expect(await fake.saves()).toEqual([]);
  });

  test('local mode: a file download with every board and the local images', async ({
    tb,
    page,
  }) => {
    const local = boardDoc('Local', 1, [imageCard('i1', 1, 'local:k1')]);
    await tb.boot({
      claude: { absent: true },
      localStorage: {
        [KEYS.boards]: JSON.stringify({ boards: { loc: local, beta } }),
        'tether-img-k1': dataUrl(TALL_JPG),
      },
    });
    const download = page.waitForEvent('download');
    await clickExport(tb);
    const d = await download;
    expect(d.suggestedFilename()).toBe(FILENAME);
    const text = readFileSync(await d.path(), 'utf8');
    expect(text).toBe(
      payload([exported('loc', local), exported('beta', beta)], { 'local:k1': dataUrl(TALL_JPG) }),
    );
    await expectIo(tb, `Exported 2 boards to ${FILENAME}.`);
  });
});

test.describe('import', () => {
  test('db mode: ids and names are kept unless taken; each board is written, the first opened', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    const file = {
      app: 'tether-board',
      format: 1,
      exportedAt: EXPORTED_AT,
      boards: [
        // id and name taken: new id, "(imported)" name
        { id: 'alpha', name: 'Alpha', createdAt: 5, cards: [cardDoc('x1', 1, 10, 20, 'Imported')] },
        // free id kept; createdAt is replaced by the import time
        { id: 'gamma-2', name: 'Gamma', createdAt: 7, cards: [], seq: 0, frames: [], links: [] },
        // an id v1 won't keep, and no name
        { id: 'bad id!', cards: [{ id: 'y', title: 'Raw', num: 3 }] },
      ],
    };
    await importFile(tb, jsonFile('boards.json', file));
    await expectIo(tb, 'Imported 3 boards.');
    const [n1, n3] = [tb.ids[0]!, tb.ids[1]!];
    const docs = {
      [n1]: boardDoc('Alpha (imported)', FIXED_NOW, [cardDoc('x1', 1, 10, 20, 'Imported')]),
      'gamma-2': boardDoc('Gamma', FIXED_NOW + 1),
      [n3]: boardDoc('Untitled board', FIXED_NOW + 2, [cardDoc('y', 3, 0, 0, 'Raw')]),
    };
    // The writes, one at a time and in file order.
    tb.expectDoc(
      (await fake.writes()).map((w) => [w.path, w.status, w.overlapped, w.body]),
      [
        ['boards/' + n1, 'confirmed', false, docs[n1]],
        ['boards/gamma-2', 'confirmed', false, docs['gamma-2']],
        ['boards/' + n3, 'confirmed', false, docs[n3]],
      ],
    );
    tb.expectDoc(await fake.serverDocs('boards'), {
      alpha,
      beta,
      [n1]: docs[n1],
      'gamma-2': docs['gamma-2'],
      [n3]: docs[n3],
    });
    await expect(tb.boardName).toHaveText('Alpha (imported)');
    await expect(tb.title('x1')).toHaveValue('Imported');
    expect(await page.evaluate(() => location.hash)).toBe('#b-' + n1);
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual([
      'Alpha',
      'Beta',
      'Alpha (imported)',
      'Gamma',
      'Untitled board',
    ]);
  });

  for (const [name, content, text] of [
    ['not JSON', '{"app": "tether-board", ', 'That file isn’t valid JSON.'],
    [
      'another app',
      JSON.stringify({ app: 'other', boards: [{ id: 'x' }] }),
      'No Tether boards found in that file.',
    ],
    [
      'no boards',
      JSON.stringify({ app: 'tether-board', format: 1, boards: [] }),
      'No Tether boards found in that file.',
    ],
    [
      'boards not a list',
      JSON.stringify({ app: 'tether-board', boards: { a: {} } }),
      'No Tether boards found in that file.',
    ],
  ] as const) {
    test(`an invalid file (${name}) is refused and nothing is written`, async ({ tb }) => {
      const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
      await importFile(tb, jsonFile('x.json', content));
      await expectIo(tb, text, 'error');
      expect(await fake.writes()).toEqual([]);
      await expect(tb.boardName).toHaveText('Alpha');
      expect(await tb.boardNames()).toEqual(['Alpha', 'Beta']);
    });
  }

  test('db mode with images: missing assets are uploaded and re-pointed, present ones kept', async ({
    tb,
    errors,
  }) => {
    // v1 checks each asset with a HEAD request; the missing one answers 404.
    errors.expect(/Failed to load resource: .*404/);
    const fake = await tb.boot({
      hash: ALPHA_HASH,
      claude: { db: dbBoards, assets: { items: [assetSeed('asset-1', WIDE_PNG)] } },
    });
    const src = boardDoc('Pictures', 3, [
      imageCard('k1', 1, 'asset-1'),
      imageCard('k2', 2, 'asset-7'),
      imageCard('k3', 3, 'asset-8'),
    ]);
    const file = {
      app: 'tether-board',
      format: 1,
      boards: [{ id: 'pics', ...src }],
      images: {
        'asset-1': dataUrl(TALL_JPG), // already stored: skipped, even with other bytes
        'asset-7': dataUrl(TALL_JPG), // not stored: uploaded as asset-2
        'asset-8': 'not a data URL', // ignored
      },
    };
    await importFile(tb, jsonFile('pics.json', file));
    await expectIo(tb, 'Imported 1 board.');
    const saved = boardDoc('Pictures', FIXED_NOW, [
      imageCard('k1', 1, 'asset-1'),
      imageCard('k2', 2, 'asset-2'),
      imageCard('k3', 3, 'asset-8'),
    ]);
    tb.expectDoc(await fake.serverDoc('boards/pics'), saved);
    expect(await fake.assets()).toEqual([
      { id: 'asset-1', contentType: 'image/png', sizeBytes: WIDE_PNG.buffer.length },
      { id: 'asset-2', contentType: 'image/jpeg', sizeBytes: TALL_JPG.buffer.length },
    ]);
    expect(await fake.assetBase64('asset-2')).toBe(TALL_JPG.buffer.toString('base64'));
    await expect(tb.boardName).toHaveText('Pictures');
    await expectImageShown(tb, 'k1', 160, 90);
    await expectImageShown(tb, 'k2', 90, 160);
  });

  test('local mode with images: stored under new local keys unless already there', async ({
    tb,
  }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: {
        [KEYS.boards]: JSON.stringify({ boards: { beta } }),
        'tether-img-k2': dataUrl(WIDE_PNG),
      },
    });
    const src = boardDoc('Pictures', 3, [
      imageCard('m1', 1, 'local:k1'),
      imageCard('m2', 2, 'local:k2'),
      imageCard('m3', 3, 'asset-5'),
    ]);
    const file = {
      app: 'tether-board',
      boards: [{ id: 'pics', ...src }],
      images: {
        'local:k1': dataUrl(WIDE_PNG), // not here: stored under a new key
        'local:k2': dataUrl(TALL_JPG), // already here: kept as is
        'asset-5': dataUrl(TALL_JPG), // a db asset: stored locally
      },
    };
    await importFile(tb, jsonFile('pics.json', file));
    await expectIo(tb, 'Imported 1 board.');
    const [k1, k5] = [tb.ids[0]!, tb.ids[1]!];
    const saved = boardDoc('Pictures', FIXED_NOW, [
      imageCard('m1', 1, 'local:' + k1),
      imageCard('m2', 2, 'local:k2'),
      imageCard('m3', 3, 'local:' + k5),
    ]);
    expect(await tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: { beta, pics: saved } }));
    expect(await tb.localItem('tether-img-' + k1)).toBe(dataUrl(WIDE_PNG));
    expect(await tb.localItem('tether-img-k2')).toBe(dataUrl(WIDE_PNG));
    expect(await tb.localItem('tether-img-' + k5)).toBe(dataUrl(TALL_JPG));
    await expect(tb.boardName).toHaveText('Pictures');
    await expectImageShown(tb, 'm1', 160, 90);
    await expectImageShown(tb, 'm2', 160, 90);
    await expectImageShown(tb, 'm3', 90, 160);
  });

  test('a failed write stops the import; boards already written stay', async ({ tb }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    await fake.failNext({ op: 'db.set', code: 'unavailable', path: 'boards/two' });
    const file = {
      app: 'tether-board',
      boards: [
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two' },
        { id: 'three', name: 'Three' },
      ],
    };
    await importFile(tb, jsonFile('three.json', file));
    await expectIo(tb, 'Import stopped after 1 board.', 'error');
    await expect(tb.status).toHaveText(STATUS.retrying);
    expect((await fake.writes()).map((w) => [w.path, w.status])).toEqual([
      ['boards/one', 'confirmed'],
      ['boards/two', 'failed'],
    ]);
    tb.expectDoc(await fake.serverDocs('boards'), {
      alpha,
      beta,
      one: boardDoc('One', FIXED_NOW),
    });
    await expect(tb.boardName).toHaveText('Alpha'); // nothing is opened
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta', 'One']);
  });

  // The board list as the panel shows it: [name, card line, current] per row.
  const listRows = (tb: Tether) =>
    tb.page
      .locator('#board-list .board-row')
      .evaluateAll((rows) =>
        rows.map((r) => [
          r.querySelector('.board-open b')?.textContent ?? null,
          r.querySelector('.board-open small')?.textContent ?? null,
          r.classList.contains('current'),
        ]),
      );

  test('a failed write: the list has no row for the failed board and one for the first', async ({
    tb,
  }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    await fake.failNext({ op: 'db.set', code: 'unavailable', path: 'boards/two' });
    const file = {
      app: 'tether-board',
      boards: [
        {
          id: 'one',
          name: 'One',
          cards: [cardDoc('o1', 1, 0, 0, 'x'), cardDoc('o2', 2, 0, 0, 'y')],
        },
        { id: 'two', name: 'Two' },
        { id: 'three', name: 'Three' },
      ],
    };
    await importFile(tb, jsonFile('three.json', file));
    await expectIo(tb, 'Import stopped after 1 board.', 'error');
    await expect(tb.status).toHaveText(STATUS.retrying);
    await expect(tb.page.locator('#board-count')).toHaveText('3 boards');
    expect(await listRows(tb)).toEqual([
      ['Alpha', '2 cards · open', true],
      ['Beta', '1 card', false],
      ['One', '2 cards', false],
    ]);
    await expect(tb.boardName).toHaveText('Alpha');
  });

  // Records the board list (current row starred) every time it is rebuilt.
  // A MutationObserver callback runs before the importing code continues past
  // its next await, so each render is seen on its own, even when the next one
  // follows at once.
  const watchList = (tb: Tether) =>
    tb.page.evaluate(() => {
      const log: string[][] = [];
      (window as unknown as { __listLog: string[][] }).__listLog = log;
      new MutationObserver(() => {
        log.push(
          [...document.querySelectorAll('#board-list .board-row')].map(
            (r) =>
              (r.classList.contains('current') ? '*' : '') +
              (r.querySelector('.board-open b')?.textContent ?? ''),
          ),
        );
      }).observe(document.querySelector('#board-list')!, { childList: true });
    });
  const listLog = (tb: Tether) =>
    tb.page.evaluate(() => (window as unknown as { __listLog: string[][] }).__listLog);

  test('local mode: the list is rebuilt with every imported board, then again when the first opens', async ({
    tb,
  }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.boards]: JSON.stringify({ boards: { alpha: plainAlpha, beta } }) },
      hash: ALPHA_HASH,
    });
    await tb.openBoardPanel();
    await watchList(tb);
    const file = {
      app: 'tether-board',
      boards: [
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two' },
      ],
    };
    await importFile(tb, jsonFile('two.json', file));
    await expectIo(tb, 'Imported 2 boards.');
    await expect(tb.boardName).toHaveText('One');
    expect(await listLog(tb)).toEqual([
      ['*Alpha', 'Beta', 'One', 'Two'], // renderBoardUI after the last write
      ['Alpha', 'Beta', '*One', 'Two'], // openBoard
    ]);
  });

  test('a write that fails at commit: the list is rebuilt without the failed board', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      hash: ALPHA_HASH,
      claude: { ...dbClaude, db: { ...dbBoards, writes: 'hold' } },
    });
    await fake.failNext({ op: 'db.set', code: 'unavailable', path: 'boards/two', at: 'commit' });
    await tb.openBoardPanel();
    await watchList(tb);
    const file = {
      app: 'tether-board',
      boards: [
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two' },
        { id: 'three', name: 'Three' },
      ],
    };
    await importFile(tb, jsonFile('three.json', file));
    const paths = async () => (await fake.writes()).map((w) => [w.path, w.status]);
    await expect.poll(paths).toEqual([['boards/one', 'held']]);
    await fake.releaseWrites(1);
    await expect.poll(paths).toEqual([
      ['boards/one', 'confirmed'],
      ['boards/two', 'held'],
    ]);
    await fake.releaseWrites(1);
    await expectIo(tb, 'Import stopped after 1 board.', 'error');
    // Two renders: the failed write's rollback snapshot, then renderBoardUI.
    expect(await listLog(tb)).toEqual([
      ['*Alpha', 'Beta', 'One'], // one confirmed
      ['*Alpha', 'Beta', 'One', 'Two'], // two written, pending
      ['*Alpha', 'Beta', 'One'],
      ['*Alpha', 'Beta', 'One'],
    ]);
  });

  test('a name already taken gets " (imported)", cut to 80 characters; copies in the file add up', async ({
    tb,
  }) => {
    const n80 = 'a'.repeat(80);
    const n75 = 'b'.repeat(75);
    const n69 = 'c'.repeat(69);
    const taken = {
      'boards/alpha': alpha,
      'boards/long': boardDoc(n80, 2),
      'boards/mid': boardDoc(n75, 3),
      'boards/short': boardDoc(n69, 4),
    };
    const fake = await tb.boot({
      hash: ALPHA_HASH,
      claude: { db: { docs: taken }, assets: { items: [assetSeed('asset-1', WIDE_PNG)] } },
    });
    const file = {
      app: 'tether-board',
      boards: [n80, n75, n75, n69, n69, 'Fresh', 'Fresh'].map((name) => ({ name })),
    };
    await importFile(tb, jsonFile('names.json', file));
    await expectIo(tb, 'Imported 7 boards.');
    const names = [
      n80, // 91 characters cut back to the same 80
      n75 + ' (imp', // 86 characters cut to 80
      n75 + ' (imp', // the second copy is taken too (the first copy is in the Set)
      n69 + ' (imported)', // exactly 80
      n69 + ' (imported)',
      'Fresh',
      'Fresh (imported)',
    ];
    expect(names.map((n) => n.length)).toEqual([80, 80, 80, 80, 80, 5, 16]);
    expect((await fake.writes()).map((w) => (w.body as JsonObject).name)).toEqual(names);
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual(['Alpha', n80, n75, n69, ...names]);
  });

  test('a file chosen while the board is view-only does nothing; the picker is reset', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    await fake.revoke();
    await tb.expectViewOnly();
    const file = { app: 'tether-board', boards: [{ id: 'one', name: 'One' }] };
    await page.locator('#import-file').setInputFiles(jsonFile('one.json', file));
    await expect(page.locator('#import-file')).toHaveJSProperty('value', '');
    await expect
      .poll(() =>
        page.locator('#import-file').evaluate((el) => (el as HTMLInputElement).files?.length),
      )
      .toBe(0);
    // Give a (wrong) import time to start: it would write or leave a note.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    await expect(ioMsg(tb)).toHaveText('');
    await expect(ioMsg(tb)).not.toHaveAttribute('data-kind', /.+/);
    expect(await fake.writes()).toEqual([]);
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta']);
    await expect(tb.boardName).toHaveText('Alpha');
    await tb.expectViewOnly();
  });

  test('entries that aren’t objects become untitled boards; a real one keeps its content', async ({
    tb,
  }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    const real = { id: 'real', name: 'Real', cards: [cardDoc('r1', 1, 5, 6, 'Hi')] };
    const file = { app: 'tether-board', boards: [null, 0, 'x', [], true, real] };
    await importFile(tb, jsonFile('odd.json', file));
    await expectIo(tb, 'Imported 6 boards.');
    // Five new ids in file order; the real board keeps its id and name.
    const [n1, n2, n3, n4, n5] = tb.ids as [string, string, string, string, string];
    const untitled = (at: number, name: string) => boardDoc(name, FIXED_NOW + at);
    const docs = [
      [n1, untitled(0, 'Untitled board')],
      [n2, untitled(1, 'Untitled board (imported)')],
      [n3, untitled(2, 'Untitled board (imported)')],
      [n4, untitled(3, 'Untitled board (imported)')],
      [n5, untitled(4, 'Untitled board (imported)')],
      ['real', boardDoc('Real', FIXED_NOW + 5, [cardDoc('r1', 1, 5, 6, 'Hi')])],
    ] as const;
    tb.expectDoc(
      (await fake.writes()).map((w) => [w.path, w.status, w.body]),
      docs.map(([id, doc]) => ['boards/' + id, 'confirmed', doc]),
    );
    await expect(tb.boardName).toHaveText('Untitled board');
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual([
      'Alpha',
      'Beta',
      'Untitled board',
      'Untitled board (imported)',
      'Untitled board (imported)',
      'Untitled board (imported)',
      'Untitled board (imported)',
      'Real',
    ]);
  });

  test('with images present, an image that isn’t an {asset} object naming a stored id is left alone', async ({
    tb,
  }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    const odd = (id: string, num: number, image: unknown) =>
      ({ id, num, title: id, x: 0, y: 0, image }) as JsonObject;
    const file = {
      app: 'tether-board',
      boards: [
        {
          id: 'odd',
          name: 'Odd',
          cards: [
            odd('s', 1, 'asset-1'),
            odd('r', 2, ['asset-1']),
            odd('n', 3, { asset: 5, w: 10, h: 10 }),
          ],
        },
      ],
      images: { 'asset-1': dataUrl(TALL_JPG) },
    };
    await importFile(tb, jsonFile('odd-images.json', file));
    await expectIo(tb, 'Imported 1 board.');
    const w = (await fake.writes()).map((x) => [x.path, x.status, x.body]);
    tb.expectDoc(w, [['boards/odd', 'confirmed', ODD_IMAGES_DOC]]);
    expect((await fake.assets()).map((a) => a.id)).toEqual(['asset-1']);
  });

  test('a file over 96 MiB is refused without being read', async ({ tb, page }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    await page.evaluate(() => {
      const real = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!;
      Object.defineProperty(Blob.prototype, 'size', {
        configurable: true,
        get() {
          return (this as File).name === 'big.json' ? 96 * 1024 * 1024 + 1 : real.get!.call(this);
        },
      });
    });
    const file = { app: 'tether-board', boards: [{ id: 'one', name: 'One' }] };
    await importFile(tb, jsonFile('big.json', file));
    await expectIo(tb, 'That file is too large to be a Tether export.', 'error');
    expect(await fake.writes()).toEqual([]);
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta']);
  });

  test('"images": {} shows the image step first', async ({ tb, page }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    await page.evaluate(() => {
      const log: string[] = [];
      (window as unknown as { __ioLog: string[] }).__ioLog = log;
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) log.push(n.textContent ?? '');
      }).observe(document.querySelector('#io-msg')!, { childList: true });
    });
    const file = { app: 'tether-board', boards: [{ id: 'one', name: 'One' }], images: {} };
    await importFile(tb, jsonFile('empty-images.json', file));
    await expectIo(tb, 'Imported 1 board.');
    expect(await page.evaluate(() => (window as unknown as { __ioLog: string[] }).__ioLog)).toEqual(
      ['Importing images…', 'Importing 1 board…', 'Imported 1 board.'],
    );
    expect((await fake.writes()).map((w) => w.path)).toEqual(['boards/one']);
  });

  test('choosing the same file twice imports twice', async ({ tb, page }) => {
    const fake = await tb.boot({ hash: ALPHA_HASH, claude: dbClaude });
    const file = jsonFile('one.json', {
      app: 'tether-board',
      boards: [{ id: 'one', name: 'One' }],
    });
    await importFile(tb, file);
    await expectIo(tb, 'Imported 1 board.');
    await expect(tb.boardName).toHaveText('One');
    await expect(page.locator('#import-file')).toHaveJSProperty('value', '');
    await importFile(tb, file);
    await expect(tb.boardName).toHaveText('One (imported)');
    expect((await fake.writes()).map((w) => [w.path, (w.body as JsonObject).name])).toEqual([
      ['boards/one', 'One'],
      ['boards/' + tb.ids[0]!, 'One (imported)'],
    ]);
  });
});

test.describe('clean up images', () => {
  const four = {
    'boards/alpha': boardDoc('Alpha', 1, [
      imageCard('i1', 1, 'asset-1'),
      cardDoc('i4', 2, 600, 0, '', { w: 480, image: img('asset-4') }),
    ]),
    'boards/beta': boardDoc('Beta', 2, [imageCard('j1', 1, 'asset-2')]),
  };
  const items = [1, 2, 3, 4].map((n) => assetSeed('asset-' + n, WIDE_PNG));
  const CLEAN = 'Clean up images';

  test('db mode: asks first, then deletes only assets no board and no undo step uses', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({
      clock: 'manual',
      hash: ALPHA_HASH,
      localStorage: viewSeed('alpha', { x: 40, y: 100, k: 1 }),
      claude: { db: { docs: four }, assets: { items } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    // Delete the card using asset-4: it is now only in the undo history, once
    // the 500 ms history checkpoint has run.
    await tb.selectCard('i4');
    await page.keyboard.press('Delete');
    await tb.tick(1_000);
    await expect(tb.cards).toHaveCount(1);
    await expect(page.locator('#undo')).toBeEnabled();

    const btn = page.locator('#clean-images');
    await clickCleanImages(tb);
    await expect(btn).toHaveText('Delete 1 unused image? Click again');
    expect((await fake.assets()).map((a) => a.id)).toEqual([
      'asset-1',
      'asset-2',
      'asset-3',
      'asset-4',
    ]);
    // Unanswered, the question goes away after 5 s.
    await tb.tick(4_990);
    await expect(btn).toHaveText('Delete 1 unused image? Click again');
    await tb.tick(20);
    await expect(btn).toHaveText(CLEAN);

    await btn.click();
    await expect(btn).toHaveText('Delete 1 unused image? Click again');
    await btn.click();
    await expectIo(tb, 'Deleted 1 unused image.');
    await expect(btn).toHaveText(CLEAN);
    expect((await fake.assets()).map((a) => a.id)).toEqual(['asset-1', 'asset-2', 'asset-4']);

    await btn.click();
    await expectIo(tb, 'No unused images.');
    await expect(btn).toHaveText(CLEAN);
  });

  // v1-quirk: cleanup counts an asset as used if a board's last saved data,
  // the open board or an undo/redo step names it. The save runs 450 ms after
  // an edit, the undo checkpoint 500 ms after it, so between the two a
  // deleted image card is in neither: its asset is deleted, and Undo brings
  // back a card whose asset is gone.
  test('db mode: between the save and the undo checkpoint, a deleted card’s asset counts as unused', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({
      clock: 'manual',
      hash: ALPHA_HASH,
      localStorage: viewSeed('alpha', { x: 40, y: 100, k: 1 }),
      claude: { db: { docs: four }, assets: { items } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.selectCard('i4');
    await page.keyboard.press('Delete');
    await tb.tick(100);
    await clickCleanImages(tb); // not saved yet: the saved data still names asset-4
    await expect(page.locator('#clean-images')).toHaveText('Delete 1 unused image? Click again');
    await page.locator('#clean-images').click();
    await expectIo(tb, 'Deleted 1 unused image.');
    expect((await fake.assets()).map((a) => a.id)).toEqual(['asset-1', 'asset-2', 'asset-4']);
    await tb.tick(370); // 470 ms: saved, checkpoint still pending
    expect((await fake.writes()).map((w) => w.status)).toEqual(['confirmed']);
    await page.locator('#clean-images').click();
    await expect(page.locator('#clean-images')).toHaveText('Delete 1 unused image? Click again');
    await page.locator('#clean-images').click();
    await expect
      .poll(async () => (await fake.assets()).map((a) => a.id))
      .toEqual(['asset-1', 'asset-2']);
    await expectIo(tb, 'Deleted 1 unused image.');
    await page.locator('#clean-images').click();
    await expectIo(tb, 'No unused images.');

    // Undo brings the card back and saves it, naming an asset that no
    // longer exists. (The page still shows it from the browser's image
    // cache; after a reload it is "Image unavailable".)
    await tb.closeBoardPanel();
    await tb.undo();
    await tb.tick(1_000);
    await tb.expectSaved('alpha', four['boards/alpha']);
    expect((await fake.assets()).map((a) => a.id)).toEqual(['asset-1', 'asset-2']);
  });

  test('db mode: list and delete failures', async ({ tb, page }) => {
    const fake = await tb.boot({
      hash: ALPHA_HASH,
      claude: {
        db: { docs: four },
        assets: { items: [...items, assetSeed('asset-5', WIDE_PNG)] },
      },
    });
    await fake.failNext({ op: 'assets.list', code: 'unavailable' });
    await clickCleanImages(tb);
    await expectIo(tb, 'Couldn’t list the stored images.', 'error');
    await expect(page.locator('#clean-images')).toHaveText(CLEAN);

    // asset-3 and asset-5 are unused; deleting the first fails.
    await fake.failNext({ op: 'assets.delete', code: 'unavailable' });
    await page.locator('#clean-images').click();
    await expect(page.locator('#clean-images')).toHaveText('Delete 2 unused images? Click again');
    await page.locator('#clean-images').click();
    await expectIo(tb, 'Deleted 1 unused image.');
    expect((await fake.assets()).map((a) => a.id)).toEqual([
      'asset-1',
      'asset-2',
      'asset-3',
      'asset-4',
    ]);
  });

  test('local mode: removes tether-img-* items no board uses', async ({ tb, page }) => {
    const a = boardDoc('A', 1, [imageCard('i1', 1, 'local:a')]);
    const b = boardDoc('B', 2, [imageCard('j1', 1, 'local:c')]);
    await tb.boot({
      claude: { absent: true },
      localStorage: {
        [KEYS.boards]: JSON.stringify({ boards: { a, b } }),
        'tether-img-a': dataUrl(WIDE_PNG),
        'tether-img-b': dataUrl(WIDE_PNG),
        'tether-img-c': dataUrl(TALL_JPG),
        'tether-imgx': 'not an image key either way',
      },
    });
    await clickCleanImages(tb);
    await expect(page.locator('#clean-images')).toHaveText('Delete 1 unused image? Click again');
    await page.locator('#clean-images').click();
    await expectIo(tb, 'Deleted 1 unused image.');
    const keys = await tb.localKeys();
    expect(keys.filter((k) => k.startsWith('tether-img'))).toEqual([
      'tether-img-a',
      'tether-img-c',
      'tether-imgx',
    ]);
    await page.locator('#clean-images').click();
    await expectIo(tb, 'No unused images.');
  });
});
