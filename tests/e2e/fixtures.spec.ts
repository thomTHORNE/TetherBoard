// Self-tests of the fixture's pure parts: the request guard's origin rule, the
// error guard's verdict, stable ids, and that the document builders produce
// exactly what v1's own clean() produces (key order included). No page is
// opened: this imports Playwright's base test, not the fixture.
import { expect, test } from '@playwright/test';
import { loadV1Oracle } from '../support/v1-oracle';
import {
  boardDoc,
  cardDoc,
  isAllowedRequest,
  judgeErrors,
  stableId,
  type CardDoc,
} from './fixtures';

const ORIGIN = 'http://127.0.0.1:4174';

test('isAllowedRequest: the page origin, data: and blob: only', () => {
  const allowed = [
    ORIGIN + '/v1.html',
    ORIGIN + '/v1.html#b-x',
    ORIGIN + '/_blob/asset-1',
    ORIGIN + '/favicon.ico',
    'data:image/png;base64,AAAA',
    'blob:' + ORIGIN + '/6c1f7a52-0000-4000-8000-000000000000',
  ];
  const refused = [
    'https://example.com/x.png',
    'http://127.0.0.1:4173/index.html', // the other project's server
    'http://localhost:4174/v1.html', // same port, other host
    'https://127.0.0.1:4174/v1.html', // other scheme
    'ws://127.0.0.1:4174/socket',
    'wss://example.com/socket',
    '//example.com/x',
    'not a url',
    '',
  ];
  for (const u of allowed) expect(isAllowedRequest(u, ORIGIN), u).toBe(true);
  for (const u of refused) expect(isAllowedRequest(u, ORIGIN), u).toBe(false);
});

test('judgeErrors: unannounced errors and announced errors that never came', () => {
  const seen = ['console.error: boom', 'pageerror: TypeError: x is frozen'];
  expect(judgeErrors([], [])).toEqual({ unexpected: [], missing: [] });
  expect(judgeErrors(seen, [])).toEqual({ unexpected: seen, missing: [] });
  expect(judgeErrors(seen, [/boom/, /frozen/])).toEqual({ unexpected: [], missing: [] });
  expect(judgeErrors(seen, [/boom/])).toEqual({
    unexpected: ['pageerror: TypeError: x is frozen'],
    missing: [],
  });
  expect(judgeErrors(['console.error: boom'], [/boom/, /never/])).toEqual({
    unexpected: [],
    missing: ['/never/'],
  });
});

test('stableId matches the ids v1 makes from the counting randomUUID', () => {
  expect([1, 2, 16, 255].map(stableId)).toEqual([
    '0000000100',
    '0000000200',
    '0000001000',
    '000000ff00',
  ]);
});

test('boardDoc and cardDoc are fixed points of v1 clean() and bodyOf()', async () => {
  const v1 = await loadV1Oracle();
  try {
    const cards: CardDoc[] = [
      cardDoc('plain', 1, 0, 10, 'Plain'),
      cardDoc('tagged', 2, -5, 7, 'Tagged', {
        desc: 'd',
        done: true,
        tags: [
          { id: 't1', prop: 'type', label: 'Risk', color: '#d27b2d' },
          { id: 't2', prop: 'custom', label: 'x', color: '#387dc9' },
        ],
      }),
      cardDoc('sized', 3, 1, 2, 'Sized', { w: 300, h: 120 }),
      cardDoc('image', 4, 3, 4, 'Image', {
        w: 480,
        image: { asset: 'asset-1', w: 640, h: 480 },
        marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.25, note: 'n' }],
      }),
    ];
    const links = [{ id: 'l1', a: 'plain', b: 'sized', dir: 'forward', as: 'right', bs: 'left' }];
    const frames = [{ id: 'f1', title: 'F', x: 0, y: 0, w: 320, h: 180, cards: ['tagged'] }];
    const doc = boardDoc('Board', 5, cards, { links, frames });
    const body = v1.fn.bodyOf(doc.name, doc.createdAt, doc) as string;
    expect(body).toBe(JSON.stringify(doc));
  } finally {
    v1.close();
  }
});
