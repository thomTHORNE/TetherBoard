// Helpers for the editing specs (cards, links, frames, tags, filter, tidy,
// history). Plain functions that take `tb` first, as fixtures.ts asks. They
// drive the page with real pointer and keyboard events and select by DOM id,
// then stable class.
//
// Most specs open a seeded board with the view pinned at the origin
// (`tether-view-v2-<id>` = {x: 0, y: 0, k: 1}): #viewport covers the window
// (position: fixed; inset: 0), so a world point (x, y) is the client point
// (x, y) and card positions in the documents are where the cards are drawn.
import { expect, KEYS, type BootOptions, type JsonObject, type Tether } from '../fixtures';

/** The id of the board most specs seed. */
export const BOARD = 'b1';
/** The pinned view: world coordinates equal client coordinates. */
export const ORIGIN_VIEW = JSON.stringify({ x: 0, y: 0, k: 1 });

export type SeedOptions = {
  /** Board id (default BOARD). */
  id?: string;
  /** `'db'` (default) or `'local'` (no window.claude). */
  mode?: 'db' | 'local';
  /** Other boards to seed too, by id (their view is not pinned). */
  others?: Record<string, JsonObject>;
  clock?: BootOptions['clock'];
};

/** Boots with `doc` as the only (or first) board, opened with the view at the
 * origin, and waits for the load (with a manual clock: after a 50 ms tick, in
 * which the fake answers use() and delivers the first snapshots). */
export async function bootBoard(
  tb: Tether,
  doc: JsonObject,
  options: SeedOptions = {},
): Promise<void> {
  const id = options.id ?? BOARD;
  const boards: Record<string, JsonObject> = { [id]: doc, ...(options.others ?? {}) };
  const localStorage: Record<string, string> = {
    [KEYS.viewPrefix + id]: ORIGIN_VIEW,
    [KEYS.last]: id,
  };
  if (options.mode === 'local') {
    localStorage[KEYS.boards] = JSON.stringify({ boards });
    await tb.boot({ claude: { absent: true }, localStorage, clock: options.clock });
  } else {
    const docs: Record<string, JsonObject> = {};
    for (const [k, v] of Object.entries(boards)) docs['boards/' + k] = v;
    await tb.boot({ claude: { db: { docs } }, localStorage, clock: options.clock });
  }
  if (options.clock === 'manual') {
    await tb.tick(50);
    await tb.waitForLoad();
  }
}

// ---------------------------------------------------------------- geometry

export type Point = { x: number; y: number };

async function centreOf(tb: Tether, selector: string): Promise<Point> {
  const box = await tb.page.locator(selector).boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The centre of a card's grip (the drag handle that holds no content). */
export async function gripPoint(tb: Tether, id: string): Promise<Point> {
  return centreOf(tb, `#cards .card[data-id="${id}"] .grip`);
}

/** Layout size of a card element (offsetWidth / offsetHeight, as v1 reads). */
export async function cardSize(tb: Tether, id: string): Promise<{ w: number; h: number }> {
  return tb.card(id).evaluate((el) => ({
    w: (el as HTMLElement).offsetWidth,
    h: (el as HTMLElement).offsetHeight,
  }));
}

/** A client point on a link's path that a user can click. Hovering a link
 * shows its toolbar (about 97 × 26 px) centred on the path's midpoint, on top
 * of the path, so a click there lands on a toolbar button: pick the point
 * nearest a quarter of the length that lies outside that box. */
export async function linkPoint(tb: Tether, linkId: string): Promise<Point> {
  return tb.page.locator(`#links-back .link-hit[data-link="${linkId}"]`).evaluate((el) => {
    const path = el as SVGPathElement;
    const m = path.getScreenCTM();
    if (!m) throw new Error('link path has no screen CTM');
    const at = (f: number) => {
      const p = path.getPointAtLength(path.getTotalLength() * f);
      return new DOMPoint(p.x, p.y).matrixTransform(m);
    };
    const mid = at(0.5);
    for (const f of [0.25, 0.2, 0.15, 0.1, 0.06]) {
      const q = at(f);
      if (Math.abs(q.x - mid.x) > 56 || Math.abs(q.y - mid.y) > 20) return { x: q.x, y: q.y };
    }
    throw new Error('link too short to click clear of its toolbar');
  });
}

// ---------------------------------------------------------------- locators

export const frameEl = (tb: Tether, id: string) =>
  tb.page.locator(`#frames .frame[data-id="${id}"]`);
export const frameTitle = (tb: Tether, id: string) => frameEl(tb, id).locator('.frame-title');
export const linkHit = (tb: Tether, id: string) =>
  tb.page.locator(`#links-back .link-hit[data-link="${id}"]`);
/** The link's base path. Its group holds the `.link-hit` that carries the id;
 * v1 marks lineage links ("far") on it. */
export const linkBase = (tb: Tether, id: string) =>
  tb.page.locator(`#links-back g.lb:has(> .link-hit[data-link="${id}"]) > .link-base`);
/** The link's label (hidden without a label). v1 toggles `.on` on it with the
 * highlighted link, labelled or not. */
export const linkLabel = (tb: Tether, id: string) =>
  tb.page.locator(`#link-labels .link-label[data-link="${id}"]`);
export const tagChip = (tb: Tether, cardId: string, tagId: string) =>
  tb.card(cardId).locator(`.tag[data-tag="${tagId}"]`);
export const toast = (tb: Tether) => tb.page.locator('#toast');

// ---------------------------------------------------------------- pointer

/** Shift-clicks a card's grip (toggles it in the multi-selection). */
export async function shiftClickCard(tb: Tether, id: string): Promise<void> {
  const p = await gripPoint(tb, id);
  await tb.page.keyboard.down('Shift');
  await tb.page.mouse.click(p.x, p.y);
  await tb.page.keyboard.up('Shift');
}

/** Drags a Shift-marquee on the empty canvas from `a` to `b` (client). */
export async function marquee(tb: Tether, a: Point, b: Point): Promise<void> {
  const m = tb.page.mouse;
  await m.move(a.x, a.y);
  await tb.page.keyboard.down('Shift');
  await m.down();
  await m.move(b.x, b.y, { steps: 6 });
  await m.up();
  await tb.page.keyboard.up('Shift');
}

/** Drags a card's resize corner by (dx, dy) client pixels in `steps`
 * pointer moves (default one). The height v1 ends with depends on the number
 * of moves (see cards.spec.ts, resize), so callers pin it. */
export async function resizeCard(
  tb: Tether,
  id: string,
  dx: number,
  dy: number,
  steps = 1,
): Promise<void> {
  await tb.card(id).hover();
  const p = await centreOf(tb, `#cards .card[data-id="${id}"] .resize`);
  const m = tb.page.mouse;
  await m.move(p.x, p.y);
  await m.down();
  await m.move(p.x + dx, p.y + dy, { steps });
  await m.up();
}

/** Clicks the empty canvas (clears the selection). */
export async function clickCanvas(tb: Tether, p: Point): Promise<void> {
  await tb.page.mouse.click(p.x, p.y);
}

/** Selects a link by clicking a quarter of the way along its path. */
export async function selectLink(tb: Tether, linkId: string): Promise<void> {
  const p = await linkPoint(tb, linkId);
  await tb.page.mouse.click(p.x, p.y);
  await expect(tb.page.locator('#link-tools')).toHaveClass(/\bshow\b/);
  await expect(tb.page.locator('#link-tools')).toHaveAttribute('data-link', linkId);
}

/** Clicks one of the link toolbar's buttons (reverse, label, style, delete). */
export async function linkTool(
  tb: Tether,
  act: 'reverse' | 'label' | 'style' | 'delete',
): Promise<void> {
  await tb.page.locator(`#link-tools button[data-act="${act}"]`).click();
}

/** Drags a frame by a point on its border area (inside the frame, outside
 * every card) by (dx, dy). `at` is the client point to grab. */
export async function dragFrom(tb: Tether, at: Point, dx: number, dy: number): Promise<void> {
  const m = tb.page.mouse;
  await m.move(at.x, at.y);
  await m.down();
  await m.move(at.x + dx, at.y + dy, { steps: 6 });
  await m.up();
}

// ---------------------------------------------------------------- tags

/** Clicks a card's "+ Tag" button; the tag popover opens for the new tag. */
export async function addTag(tb: Tether, cardId: string): Promise<void> {
  await tb.card(cardId).locator('.tag-add').click();
  await expect(tb.page.locator('#tag-pop')).toBeVisible();
}

// ---------------------------------------------------------------- touch

/** A finger put down on the page (CDP touch input: a `pointerdown` with
 * pointerType "touch" and, until the finger is lifted, no compatibility mouse
 * events, so nothing but the page's own code moves focus). */
export async function touchDown(tb: Tether, p: Point): Promise<{ lift(): Promise<void> }> {
  const cdp = await tb.page.context().newCDPSession(tb.page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 1, x: p.x, y: p.y }],
  });
  return {
    lift: async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}
