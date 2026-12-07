// Self-tests: the oracle runs the live reference and exposes v1's functions
// and state.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../index';
import { readV1Source, V1_REFERENCE_PATH } from '../source';

const open: V1Oracle[] = [];
async function load(options?: Parameters<typeof loadV1Oracle>[0]): Promise<V1Oracle> {
  const v1 = await loadV1Oracle(options);
  open.push(v1);
  return v1;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((v1) => v1.close()));
});

type Board = {
  cards: { id: string; num?: number }[];
  links: unknown[];
  frames: unknown[];
  seq: number;
};

describe('source', () => {
  it('reads the script and markup from the live reference file', () => {
    const html = readFileSync(V1_REFERENCE_PATH, 'utf8');
    const src = readV1Source();
    expect(html).toContain('<script>' + src.script + '</script>');
    expect(html.startsWith(src.headMarkup + src.bodyMarkup + '<script>')).toBe(true);
    expect(src.bodyMarkup).toContain('id="viewport"');
    expect(src.script.slice(src.bodyStart - 1, src.bodyStart)).toBe('{');
    // The reported offset points stack traces at the reference's own lines.
    expect(html.split('\n')[src.scriptLineOffset]).toBe('<script>');
  });

  it('finds top-level functions, arrow constants, let state and constants', () => {
    const { names } = readV1Source();
    expect(names.functions).toEqual(
      expect.arrayContaining(['clean', 'startDb', 'flush', 'writeBoard']),
    );
    expect(names.functions).toEqual(expect.arrayContaining(['uid', 'bodyOf', 'cardById', '$']));
    expect(names.state).toEqual(
      expect.arrayContaining(['state', 'view', 'multi', 'boards', 'mode']),
    );
    expect(names.constants).toEqual(expect.arrayContaining(['LOCAL_KEY', 'PALETTE', 'viewport']));
    for (const list of [names.state, names.constants]) {
      expect(list).not.toContain('clean');
    }
    expect(names.functions).not.toContain('state');
    // Nested declarations are not top-level.
    expect(names.functions).not.toContain('copy');
    expect(names.constants).not.toContain('cards');
  });
});

describe('oracle', () => {
  it('calls clean', async () => {
    const v1 = await load();
    const out = v1.fn.clean({
      cards: [{ id: 'a', title: 7, x: 1.6, tags: [{ id: 't', label: 'goal' }] }, { nope: 1 }],
      links: [{ id: 'l', a: 'a', b: 'a' }],
    });
    expect(out).toEqual({
      cards: [
        {
          id: 'a',
          x: 2,
          y: 0,
          title: '7',
          desc: '',
          done: false,
          tags: [{ id: 't', prop: 'type', label: 'Goal', color: '#387dc9' }],
          num: 1,
        },
      ],
      seq: 1,
      frames: [],
      links: [],
    });
  });

  it('reads and writes state', async () => {
    const v1 = await load();
    const before = v1.get('state') as Board;
    expect(before.cards).toEqual([]);
    v1.set('state', { cards: [{ id: 'x', num: 4 }], links: [], frames: [], seq: 4 });
    expect((v1.get('state') as Board).cards[0]?.id).toBe('x');
    // v1's own code sees the new value.
    const body = JSON.parse(v1.fn.currentBody() as string) as Board;
    expect(body.cards.map((c) => [c.id, c.num])).toEqual([['x', 4]]);
    expect(body.seq).toBe(4);
    v1.set('view', { x: 1, y: 2, k: 3 });
    expect(v1.get('view')).toEqual({ x: 1, y: 2, k: 3 });
    v1.set('multi', new Set(['x']));
    expect([...(v1.get('multi') as Set<string>)]).toEqual(['x']);
  });

  it('refuses unknown names and assignments to non-let bindings', async () => {
    const v1 = await load();
    expect(() => v1.fn.nope).toThrow(/no top-level function "nope"/);
    expect(() => v1.get('nope')).toThrow(/no top-level binding/);
    expect(() => v1.set('LOCAL_KEY', 'x')).toThrow(/not one of v1's top-level let bindings/);
    expect(() => v1.set('clean', null)).toThrow(/not one of/);
    expect(v1.get('LOCAL_KEY')).toBe('tether-boards-v2');
    expect('clean' in v1.fn).toBe(true);
  });

  it('boots in local mode without window.claude', async () => {
    const v1 = await load();
    expect((v1.window as unknown as { claude?: unknown }).claude).toBeUndefined();
    expect(v1.claude).toBeUndefined();
    expect(v1.fake).toBeNull();
    expect(v1.get('mode')).toBe('local');
    expect(v1.get('loaded')).toBe(true);
    expect(v1.window.document.querySelector('#status')?.textContent).toBe('Saved in this browser');
    const boards = v1.get('boards') as Map<string, { name: string }>;
    expect([...boards.values()].map((b) => b.name)).toEqual(['My first board']);
  });

  it('gives every instance its own window, state and storage', async () => {
    const a = await load();
    const b = await load();
    a.set('state', { cards: [{ id: 'only-a' }], links: [], frames: [], seq: 0 });
    a.window.localStorage.setItem('k', 'a');
    expect((b.get('state') as Board).cards).toEqual([]);
    expect(b.window.localStorage.getItem('k')).toBeNull();
    expect(a.window.document).not.toBe(b.window.document);
  });

  it('migrates the old localStorage key, seeded before boot', async () => {
    const v1 = await load({
      localStorage: { 'tether-board-v1': JSON.stringify({ cards: [{ id: 'c', title: 'old' }] }) },
    });
    const boards = v1.get('boards') as Map<string, { name: string }>;
    expect([...boards.keys()]).toEqual(['main']);
    expect(v1.get('currentId')).toBe('main');
  });

  it('runs on a manual clock with predictable dates and ids', async () => {
    const v1 = await load({ epoch: Date.UTC(2030, 5, 1) });
    const boards = v1.get('boards') as Map<string, { createdAt: number }>;
    expect([...boards.keys()]).toEqual(['0000000100']);
    expect([...boards.values()][0]?.createdAt).toBe(Date.UTC(2030, 5, 1));
    expect(v1.fn.uid()).toBe('0000000200');
    await v1.advance(1000);
    expect(v1.now()).toBe(1000);
    expect(v1.window.Date.now()).toBe(Date.UTC(2030, 5, 1) + 1000);
  });

  it('debounces saves on the sandbox clock (local mode)', async () => {
    const v1 = await load();
    v1.fn.addCardAtCenter();
    expect(v1.window.localStorage.getItem('tether-boards-v2')).toBeNull();
    await v1.advance(449);
    expect(v1.window.localStorage.getItem('tether-boards-v2')).toBeNull();
    await v1.advance(1);
    const stored = JSON.parse(v1.window.localStorage.getItem('tether-boards-v2') ?? '{}') as {
      boards: Record<string, Board>;
    };
    expect(Object.values(stored.boards).map((b) => b.cards.length)).toEqual([1]);
  });

  it('boots in db mode against the fake, and its first save lands in the fake db', async () => {
    const v1 = await load({ fake: {} });
    const fake = v1.fake;
    if (!fake) throw new Error('fake missing');
    expect(fake.useCalls()).toEqual(['desktop', 'downloads', 'assets', 'db']);
    expect(v1.get('mode')).toBe('db');
    expect(v1.get('loaded')).toBe(true);
    expect(fake.deliveries().map((d) => d.kind === 'snapshot' && d.fromCache)).toEqual([
      true,
      false,
    ]);
    expect(fake.writes()).toEqual([]); // 'My first board' is created quietly
    v1.fn.addCardAtCenter();
    await v1.advance(450);
    const id = v1.get('currentId') as string;
    expect(fake.writes().map((w) => [w.op, w.path, w.status])).toEqual([
      ['set', 'boards/' + id, 'confirmed'],
    ]);
    const saved = fake.serverDoc('boards/' + id) as Board & { name: string };
    expect(saved.name).toBe('My first board');
    expect(saved.cards).toHaveLength(1);
    expect(v1.window.document.querySelector('#status')?.textContent).toBe('Saved');
    expect(v1.errors).toEqual([]);
  });

  it('applies another viewer’s write to the open board', async () => {
    const v1 = await load({
      fake: {
        db: { docs: { 'boards/b1': { name: 'Shared', createdAt: 1, cards: [], links: [] } } },
      },
    });
    expect(v1.get('currentId')).toBe('b1');
    v1.fake?.remoteSet('boards/b1', {
      name: 'Shared',
      createdAt: 1,
      cards: [{ id: 'r', title: 'from Claude' }],
      links: [],
    });
    await v1.advance();
    expect((v1.get('state') as Board).cards.map((c) => c.id)).toEqual(['r']);
  });

  it('copies data into v1’s realm on request', async () => {
    const v1 = await load();
    const ArrayInV1 = v1.window.eval('Array') as ArrayConstructor;
    const copy = v1.toV1Realm({
      list: [1, 2],
      set: new Set(['a']),
      map: new Map([['k', { v: 1 }]]),
    });
    expect(copy.list).toBeInstanceOf(ArrayInV1);
    expect(copy.list).not.toBeInstanceOf(Array);
    // toEqual takes v1's plain objects and arrays as they are (see "calls
    // clean"), but not its Map and Set: bring those back first.
    expect(v1.toTestRealm(copy)).toEqual({
      list: [1, 2],
      set: new Set(['a']),
      map: new Map([['k', { v: 1 }]]),
    });
    const boards = v1.toTestRealm(v1.get('boards'));
    expect(boards).toBeInstanceOf(Map);
  });
});

describe('determinism', () => {
  it('fake.settle() throws and points at advance()', async () => {
    const v1 = await load({ fake: {} });
    expect(() => v1.fake?.settle()).toThrow(/Use v1\.advance\(ms\)/);
  });

  it("'no-uuid': uid() takes v1's Math.random fallback, seeded and repeatable", async () => {
    const a = await load({ ids: 'no-uuid' });
    const b = await load({ ids: 'no-uuid' });
    const c = await load({ ids: 'no-uuid', random: 2 });
    expect(a.window.eval('typeof crypto.randomUUID')).toBe('undefined');
    const idsOf = (v1: V1Oracle) => [v1.fn.uid(), v1.fn.uid()];
    const ids = idsOf(a);
    expect(ids[0]).toMatch(/^[0-9a-z]{1,10}$/);
    expect(ids[0]).not.toBe(ids[1]);
    expect(idsOf(b)).toEqual(ids); // same seed, same ids
    expect(idsOf(c)).not.toEqual(ids);
  });

  it('Math.random is seeded per sandbox by default, and Node’s is untouched', async () => {
    const a = await load();
    const b = await load();
    const draw = (v1: V1Oracle) => v1.window.eval('[Math.random(), Math.random()]') as number[];
    expect(draw(a)).toEqual(draw(b));
    expect(a.window.eval('Math.random') as unknown).not.toBe(Math.random);
    const native = await load({ random: 'native' });
    expect(draw(native)).not.toEqual(draw(await load()));
  });

  it("'random' ids are real UUIDs from a per-window crypto", async () => {
    const a = await load({ ids: 'random' });
    const b = await load({ ids: 'random' });
    expect(a.window.crypto).not.toBe(b.window.crypto);
    expect(a.fn.uid()).toMatch(/^[0-9a-f]{10}$/);
  });

  it('Date() without new returns a string, as in browsers; new Date() is a Date', async () => {
    const v1 = await load({ epoch: Date.UTC(2030, 0, 2) });
    const s = v1.window.eval('Date()') as unknown;
    expect(typeof s).toBe('string');
    expect(new Date(s as string).getTime()).toBe(Date.UTC(2030, 0, 2));
    expect(v1.window.eval('new Date() instanceof Date && new Date(5).getTime() === 5')).toBe(true);
    expect(v1.window.eval('Date.UTC(2000, 0, 1) === 946684800000 && Date.name')).toBe('Date');
  });
});

describe('layout', () => {
  it('has no layout by default: sizes are 0', async () => {
    const v1 = await load();
    const viewport = v1.window.document.querySelector('#viewport');
    expect(viewport?.getBoundingClientRect().width).toBe(0);
    expect((viewport as unknown as { clientWidth: number }).clientWidth).toBe(0);
  });

  it('answers layout queries from the layout function, for v1 and per element', async () => {
    const v1 = await load({
      viewport: { width: 1000, height: 600 },
      layout: (el) => {
        if (el.id === 'viewport') return { left: 0, top: 48, width: 1000, height: 552 };
        if (el.classList.contains('card')) return { width: 264, height: 120, scrollHeight: 130 };
        return null;
      },
    });
    const { document } = v1.window;
    expect(v1.window.innerWidth).toBe(1000);
    const viewport = document.querySelector('#viewport') as unknown as HTMLElement;
    expect(viewport.clientWidth).toBe(1000);
    expect(viewport.offsetHeight).toBe(552);
    const r = viewport.getBoundingClientRect();
    expect([r.left, r.top, r.width, r.height, r.right, r.bottom]).toEqual([
      0, 48, 1000, 552, 1000, 600,
    ]);
    // v1 sized its initial view from #viewport (view.x = clientWidth / 2 - CARD_W / 2).
    expect((v1.get('view') as { x: number }).x).toBe(1000 / 2 - 264 / 2);
    // v1's rectOf reads the card element's offset size.
    v1.fn.addCardAtCenter();
    const card = (v1.get('state') as Board).cards[0] as { id: string };
    expect(v1.fn.rectOf(card.id)).toMatchObject({ w: 264, h: 120 });
    const el = document.querySelector('.card') as unknown as HTMLElement;
    expect(el.scrollHeight).toBe(130);
    // Elements the function leaves alone keep happy-dom's zero layout.
    expect((document.querySelector('#status') as unknown as HTMLElement).offsetWidth).toBe(0);
  });

  it('does not leak into other sandboxes or the test window', async () => {
    const sized = await load({ layout: () => ({ width: 50, height: 50 }) });
    const plain = await load();
    const probe = (doc: { querySelector(s: string): unknown }) =>
      (doc.querySelector('#viewport') as HTMLElement).offsetWidth;
    expect(probe(sized.window.document)).toBe(50);
    expect(probe(plain.window.document)).toBe(0);
    const own = document.createElement('div');
    document.body.appendChild(own);
    expect(own.offsetWidth).toBe(0);
    own.remove();
  });
});
