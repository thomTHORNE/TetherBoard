// The search rules (docs/proposals/toolbar.md section 5): which categories a
// text finds, in which order, and what each row names.
import { describe, expect, test } from 'vitest';
import { clean } from '../../../src/schema/clean';
import type { Board } from '../../../src/schema/types';
import {
  MAX_ROWS,
  search,
  searchCards,
  type Group,
  type SearchInput,
} from '../../../src/search/search';

const tag = (id: string, label: string, prop = 'custom') => ({ id, prop, label, color: '#50946e' });
const card = (id: string, num: number, title: string, more: object = {}) => ({
  id,
  num,
  x: 0,
  y: 0,
  title,
  desc: '',
  done: false,
  tags: [],
  ...more,
});

const board: Board = clean({
  seq: 30,
  cards: [
    card('c3', 3, 'Ship the new pricing page', { status: 'focus', tags: [tag('t1', 'pricing')] }),
    card('c12', 12, 'Price anchors', { tags: [tag('t2', 'Pricing'), tag('t3', 'priority')] }),
    card('c20', 20, 'Competitor calls', { desc: 'Call five shops.\n\nAsk what price they show.' }),
    card('c21', 21, 'Hero image', {
      image: { asset: 'a', w: 10, h: 10 },
      marks: [
        { id: 'p1', n: 1, x: 0.1, y: 0.1, note: '' },
        { id: 'p2', n: 2, x: 0.2, y: 0.2, note: 'price is cut off' },
      ],
    }),
  ],
  links: [{ id: 'l1', a: 'c3', b: 'c12', dir: 'forward', label: 'changes the price' }],
  frames: [
    { id: 'f1', title: 'Pricing research', x: 0, y: 0, w: 10, h: 10, cards: ['c3', 'c12'] },
    { id: 'f2', title: '', x: 0, y: 0, w: 10, h: 10, cards: [] },
  ],
  laneDir: 'across',
  lanes: [{ id: 'n1', title: 'Price tests', at: 100 }],
});
const boards = [
  { id: 'b1', name: 'Pricing page review' },
  { id: 'b2', name: 'Pricing 2025' },
];
const run = (text: string, more: Partial<SearchInput> = {}): Group[] =>
  search({ board, boards, currentId: 'b1', keys: new Set(), text, ...more });
const shape = (gs: Group[]) => gs.map((g) => [g.label, g.hits.map((h) => h.id)]);

describe('categories', () => {
  test('one text finds every category, always in the same order', () => {
    expect(shape(run('pri'))).toEqual([
      ['Cards', ['card:c12', 'card:c3', 'card:c20']],
      ['Filter', ['custom:pricing', 'custom:priority']],
      ['Frames', ['frame:f1']],
      ['Lanes', ['lane:n1']],
      ['Links', ['link:l1']],
      ['Image notes', ['note:c21/p2']],
      ['Boards', ['board:b2']],
    ]);
  });

  test('a category without a match is left out; no match at all is an empty list', () => {
    expect(shape(run('hero'))).toEqual([['Cards', ['card:c21']]]);
    expect(run('zzz')).toEqual([]);
  });

  test('each row says what it is', () => {
    const rows = run('pri').flatMap((g) => g.hits.map((h) => [h.label, h.sub]));
    expect(rows).toEqual([
      ['#12 Price anchors', 'Active'],
      ['#3 Ship the new pricing page', 'Focus'],
      ['#20 Competitor calls', '… what price they show.'],
      ['pricing', '2 cards'],
      ['priority', '1 card'],
      ['Pricing research', '2 cards'],
      ['Price tests', ''],
      ['changes the price', '#3 → #12'],
      ['#21.2 price is cut off', ''],
      ['Pricing 2025', ''],
    ]);
  });

  test('#n and #n.p come first, as Go to', () => {
    expect(shape(run('#12'))).toEqual([['Go to', ['goto:c12']]]);
    const [g] = run('21.2');
    expect(g?.hits[0]).toMatchObject({
      label: '#21.2 price is cut off',
      target: 'c21',
      pinId: 'p2',
    });
    expect(run('#99')).toEqual([]);
  });

  test('statuses are offered under Filter, with is: or without', () => {
    expect(shape(run('is:fo'))).toEqual([['Filter', ['is:focus']]]);
    expect(run('foc')[0]?.hits[0]).toMatchObject({ id: 'is:focus', label: 'Focus', sub: '1 card' });
  });

  test('a filter that is already on is not offered', () => {
    const f = run('pri', { keys: new Set(['custom:pricing']) }).find((g) => g.label === 'Filter');
    expect(f?.hits.map((h) => h.id)).toEqual(['custom:priority']);
  });
});

describe('comments', () => {
  const says = (id: string, by: 'author' | 'contributor', at: number, text: string) => ({
    id,
    by,
    at,
    text,
  });
  const b = clean({
    cards: [
      card('a', 1, 'Trial length', {
        comments: [
          says('k1', 'author', 10, 'Is 14 days enough?'),
          says('k2', 'contributor', 30, 'Probably **not**.\n\nMost teams need 21 days.'),
        ],
      }),
      card('b', 2, 'Refunds', {
        comments: [says('k3', 'author', 20, 'Within 14 days')],
        commentsResolved: true,
      }),
      card('c', 3, 'Rest days', {
        image: { asset: 'a', w: 10, h: 10 },
        marks: [{ id: 'p1', n: 1, x: 0.1, y: 0.1, note: 'days' }],
      }),
    ],
  });

  test('come after image notes, one row each, latest first, resolved ones too', () => {
    const others = [{ id: 'b9', name: 'Days' }];
    expect(shape(run('DAYS', { board: b, boards: others }))).toEqual([
      ['Cards', ['card:c']],
      ['Image notes', ['note:c/p1']],
      ['Comments', ['comment:a/k2', 'comment:b/k3', 'comment:a/k1']],
      ['Boards', ['board:b9']],
    ]);
  });

  test('a row says the card, the text around the match, who wrote it and whether it is resolved', () => {
    const hits = run('days', { board: b }).find((g) => g.label === 'Comments')?.hits ?? [];
    expect(hits.map((h) => [h.label, h.sub])).toEqual([
      ['#1 … need 21 days.', 'Contributor'],
      ['#2 Within 14 days', 'Author · Resolved'],
      ['#1 Is 14 days enough?', 'Author'],
    ]);
    hits.forEach((h) => expect(h.at && h.label.slice(...h.at)).toBe('days'));
    expect(hits[0]).toMatchObject({ kind: 'comment', target: 'a', commentId: 'k2' });
  });

  test('a match across a line break is found, and folds after five rows', () => {
    expect(shape(run('not**. most', { board: b }))).toEqual([['Comments', ['comment:a/k2']]]);
    const many = clean({
      cards: [
        card('m', 1, 'M', {
          comments: Array.from({ length: 7 }, (_, i) => says('s' + i, 'author', i, 'same')),
        }),
      ],
    });
    expect(run('same', { board: many })[0]).toMatchObject({ label: 'Comments', more: 2 });
  });
});

describe('no text', () => {
  test('lists the board tags by kind, as the filter menu always did', () => {
    const b = clean({
      cards: [card('a', 1, 'A', { tags: [tag('x', 'Risk', 'type'), tag('y', 'ux')] })],
    });
    expect(shape(run('  ', { board: b }))).toEqual([
      ['Type', ['type:risk']],
      ['Custom', ['custom:ux']],
    ]);
  });
});

describe('matching', () => {
  test('ignores case and accents, both ways', () => {
    const b = clean({ cards: [card('a', 1, 'Météo à Paris'), card('b', 2, 'meteo')] });
    for (const q of ['METEO', 'météo'])
      expect(shape(run(q, { board: b }))).toEqual([['Cards', ['card:a', 'card:b']]]);
  });

  test('marks where the text matched, in the original label', () => {
    const b = clean({ cards: [card('a', 1, 'Le Météo')], links: [], frames: [] });
    const h = run('meteo', { board: b })[0]?.hits[0];
    expect(h && h.at && h.label.slice(...h.at)).toBe('Météo');
    const d = run('price they')[0]?.hits[0];
    expect(d?.at).toBeNull();
    expect(d && d.subAt && d.sub.slice(...d.subAt)).toBe('price they');
  });

  test('a long description is cut around the match', () => {
    const b = clean({
      cards: [card('a', 1, 'A', { desc: 'word '.repeat(50) + 'needle ' + 'tail '.repeat(50) })],
    });
    const h = run('needle', { board: b })[0]?.hits[0];
    expect(h?.sub).toMatch(/^… .*needle .*…$/);
    expect(h?.sub.length).toBeLessThan(80);
  });

  test('text that looks like markup or a pattern is plain text', () => {
    const b = clean({ cards: [card('a', 1, 'a <b>.*</b> title')] });
    expect(run('<b>.*', { board: b })[0]?.hits[0]?.label).toBe('#1 a <b>.*</b> title');
    expect(run('.+', { board: b })).toEqual([]);
  });
});

describe('long lists', () => {
  const many = clean({
    cards: Array.from({ length: 12 }, (_, i) => card('k' + i, i + 1, 'Same name')),
  });

  test('a category shows five rows and counts the rest; asked for all, it lists all', () => {
    const [g] = run('same', { board: many });
    expect(g?.hits).toHaveLength(MAX_ROWS);
    expect(g?.more).toBe(12 - MAX_ROWS);
    const [all] = run('same', { board: many, all: new Set(['Cards']) });
    expect(all?.hits).toHaveLength(12);
    expect(all?.more).toBe(0);
  });

  test('an empty or old board (no lanes, no tags) is fine', () => {
    expect(run('x', { board: clean({}), boards: [] })).toEqual([]);
    expect(run('', { board: clean({}), boards: [] })).toEqual([]);
  });
});

describe('actions', () => {
  const actions = [{ name: 'Pristine view' }, { name: 'New card' }];
  test('come last, by name, and only with a text', () => {
    expect(shape(run('pri', { actions })).at(-1)).toEqual(['Actions', ['action:Pristine view']]);
    expect(shape(run('CARD', { actions }))).toContainEqual(['Actions', ['action:New card']]);
    expect(shape(run('', { actions })).map(([label]) => label)).not.toContain('Actions');
  });
});

describe('sheets', () => {
  const suntorn = clean({
    cards: [
      card('c3', 1, 'Price of the watch', { contributed: true }),
      card('s2', 2, 'Other', { desc: 'The price again, and #12.' }),
    ],
  }).cards;
  const sheets = {
    open: 'Architecture',
    others: [
      { id: 'b3', name: 'Suntorn', cards: suntorn },
      { id: 'b4', name: 'Links', cards: clean({ cards: [card('x', 1, 'No match')] }).cards },
    ],
  };
  const inSheets = (text: string, more: Partial<SearchInput> = {}) =>
    run(text, { sheets, ...more });

  test('the open sheet names its cards; the others come after everything on it, before the boards', () => {
    const gs = inSheets('pri');
    expect(gs.map((g) => [g.label, g.sheet])).toEqual([
      ['Architecture', 'open'],
      ['Filter', undefined],
      ['Frames', undefined],
      ['Lanes', undefined],
      ['Links', undefined],
      ['Image notes', undefined],
      ['Suntorn', 'other'],
      ['Boards', undefined],
    ]);
    expect(gs[6]?.hits).toMatchObject([
      {
        id: 'sheet:b3/c3',
        kind: 'card',
        label: '#1 Price of the watch',
        target: 'c3',
        board: 'b3',
        contributed: true,
      },
      { id: 'sheet:b3/s2', label: '#2 Other', target: 's2', board: 'b3' },
    ]);
  });

  test('#12, #12.1 and is: stay on the open sheet', () => {
    expect(inSheets('#12').map((g) => g.label)).toEqual(['Go to']);
    expect(inSheets('#12.1')).toEqual([]);
    expect(inSheets('is:').map((g) => g.label)).toEqual(['Filter']);
    expect(inSheets('12').map((g) => g.label)).toEqual(['Go to', 'Suntorn']);
  });

  test('a sheet named like a category folds and unfolds on its own', () => {
    const cards = clean({
      cards: Array.from({ length: 7 }, (_, i) => card('m' + i, i + 1, 'Price ' + i)),
    }).cards;
    const named = { open: 'Cards', others: [{ id: 'b4', name: 'Links', cards }] };
    const of = (all: string[]) =>
      run('price', { sheets: named, all: new Set(all) })
        .filter((g) => g.label === 'Links')
        .map((g) => [g.key, g.hits.length, g.more]);
    expect(of(['Links'])).toEqual([
      ['Links', 1, 0],
      ['sheet:b4', 5, 2],
    ]);
    expect(of(['sheet:b4'])).toEqual([
      ['Links', 1, 0],
      ['sheet:b4', 7, 0],
    ]);
  });

  test('no text: only the open sheet\u2019s tags', () => {
    expect(shape(inSheets(''))).toEqual(shape(run('')));
  });
});

describe('cards of every board, to link to', () => {
  const cards = (...c: unknown[]) => clean({ cards: c }).cards;
  const boards = [
    {
      id: 'menu',
      label: 'Bakery / Menu',
      cards: cards(card('r', 7, 'Rolls'), card('j', 8, 'Jam', { desc: 'Goes with the rolls.' })),
    },
    { id: 'staff', label: 'Staff', cards: cards(card('x', 1, 'Rota'), card('y', 7, 'Holidays')) },
  ];
  const of = (text: string) =>
    searchCards(boards, text).map((g) => [g.key, ...g.hits.map((h) => h.label)]);

  test('grouped by board in the order given; boards without a match are left out', () => {
    expect(of('ro')).toEqual([
      ['menu', '#7 Rolls', '#8 Jam'],
      ['staff', '#1 Rota'],
    ]);
    expect(of('jam')).toEqual([['menu', '#8 Jam']]);
    expect(of('zzz')).toEqual([]);
    expect(of('  ')).toEqual([]);
  });

  test('a number finds that card on every board', () => {
    expect(of('#7')).toEqual([
      ['menu', '#7 Rolls'],
      ['staff', '#7 Holidays'],
    ]);
    expect(of('7')).toEqual(of('#7'));
  });

  test('a row names its board and card, and says where in the description the text is', () => {
    const [rolls, jam] = searchCards(boards, 'rolls')[0]!.hits;
    expect(rolls).toMatchObject({ id: 'menu/r', board: 'menu', target: 'r', sub: '' });
    expect(jam).toMatchObject({ id: 'menu/j', board: 'menu', target: 'j' });
    expect(jam!.sub).toContain('rolls');
  });

  test('five rows a board, then the rest when asked', () => {
    const many = cards(...Array.from({ length: 7 }, (_, i) => card('m' + i, i + 1, 'Tray')));
    const one = [{ id: 'b', label: 'B', cards: many }];
    expect(searchCards(one, 'tray')).toMatchObject([{ more: 2, hits: { length: 5 } }]);
    expect(searchCards(one, 'tray', new Set(['b']))).toMatchObject([
      { more: 0, hits: { length: 7 } },
    ]);
  });
});
