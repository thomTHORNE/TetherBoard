// Shared Playwright fixture for every parity spec (v1 and dist projects).
//
// How to write a spec with it:
//
//   import { boardDoc, cardDoc, FIXED_NOW, test } from './fixtures';
//
//   test('a card is saved', async ({ tb }) => {
//     await tb.boot();                               // db mode, empty store
//     const card = await tb.createCardAt(400, 400);  // dbl-click the canvas
//     await tb.typeTitle(card.id, 'Hello');
//     await tb.expectSaved(tb.ids[0], boardDoc('My first board', FIXED_NOW, [
//       cardDoc(card.id, 1, -240, 76, 'Hello'),
//     ]));
//   });
//
// Booting
// - `tb.boot(options)` installs the fake Claude runtime (or none, for local
//   mode), seeds localStorage, sets the clock, ids and Math.random, and opens
//   the app. Call it once per test; reload with `tb.reload()` or `tb.goto()`.
// - Ids are stable: v1's `uid()` reads `crypto.randomUUID`, which is replaced
//   by a counter that survives reloads, so the n-th id the page makes is
//   `tb.ids[n - 1]` ('0000000100', '0000000200', ...), as in the v1 oracle.
// - Math.random is seeded (mulberry32, seed 1, restarting with each page
//   load), like the oracle's `random` option. `random: 'native'` turns that
//   off; `random: { fixed: v }` makes it always return v (pins v1's 1.5-3 s
//   save-retry delay to its bounds).
// - Time: `clock: 'fixed'` (default) freezes Date.now() at FIXED_NOW while
//   timers run in real time. `clock: 'manual'` pauses the clock at FIXED_NOW:
//   nothing time-based runs until the test calls `tb.tick(ms)`. That includes
//   requestAnimationFrame callbacks (v1 focuses a new card's title, fits the
//   view and re-renders links in rAF) and the fake's zero-delay deliveries, so
//   tick a few ms after actions whose effects you assert.
//
// Assertions
// - Assert on what was saved and what is shown. Saved documents are compared
//   whole and in key order (`tb.expectDoc`, or `tb.expectSaved`, which
//   polls); `toEqual` alone ignores key order, which v1 persists (v1-map T19).
// - Prefer `tb.expectSaved(id, doc)` over the status text: v1 shows "Saved"
//   when a write ends even if another save is already scheduled.
// - `boardDoc` / `cardDoc` build documents in v1's key order (v1-map §6.1).
//   `cardDoc` covers w/h and image/marks/mseq too, for cards whose `num` was
//   valid in the source; clean() appends a newly assigned `num` last instead
//   (bugs.md bug 8), which these builders don't model.
// - Never sleep: wait on the fake's write records, `#status` or element state.
//
// Guards (automatic)
// - The test fails if the page requests anything outside its own origin
//   (`isAllowedRequest`: data:, blob: and same-origin, /_blob/ included, are
//   fine), or if a pageerror / console.error happens that the test did not
//   announce with `errors.expect(/pattern/)`; an announced error must happen.
//
// Extending (wave 2): don't edit this file for a new area. Put helpers in
// `tests/e2e/helpers/<area>.ts` as plain functions that take `tb` first:
//
//   export async function addFrame(tb: Tether): Promise<void> {
//     await tb.act('#add-frame');
//   }
//
// `tb.page`, `tb.fake`, `tb.clock`, `tb.ids`, `tb.mode` and the locators below
// are the stable surface. Drive the page as a user does (real pointer and
// keyboard events), selecting by DOM id, then stable class, never by UI text
// or element position. Board rows are matched by board name, which is test
// data.

import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { installFakeClaude, type FakeClaudePage } from '../support/fake-claude/playwright';
import type { FakeClaudeConfig, JsonObject, WriteRecord } from '../support/fake-claude/types';

export { expect };
export type { FakeClaudePage, JsonObject, WriteRecord };

/** Date.now() inside the page unless a test moves the clock. */
export const FIXED_NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

/** localStorage keys the app uses: v1's, plus `theme` (CLAUDE.md: behaviour, not implementation). */
export const KEYS = {
  boards: 'tether-boards-v2',
  oldBoard: 'tether-board-v1',
  last: 'tether-last-board',
  viewPrefix: 'tether-view-v2-',
  theme: 'tether-theme',
} as const;

/** The status texts v1 shows (#status). */
export const STATUS = {
  opening: 'Opening boards…',
  loading: 'Loading boards…',
  saved: 'Saved',
  savedLocal: 'Saved in this browser',
  saving: 'Saving…',
  retrying: 'Not saved, retrying',
  tooLarge: 'Board is too large to save',
  viewOnly: 'View only',
  syncStopped: 'Live sync stopped, reload to reconnect',
  unreachable: 'Can’t reach saved boards yet',
  outOfDate: 'May be out of date',
} as const;

/** The id the page's n-th `uid()` call returns (1-based). */
export const stableId = (n: number): string => n.toString(16).padStart(8, '0') + '00';

// ---------------------------------------------------------------- guards (pure)

/** Whether the page may request `url`: data:, blob:, or `origin` itself. */
export function isAllowedRequest(url: string, origin: string): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

/** Splits recorded page errors into unexpected ones and announced patterns
 * that never matched. */
export function judgeErrors(
  seen: readonly string[],
  expected: readonly RegExp[],
): { unexpected: string[]; missing: string[] } {
  return {
    unexpected: seen.filter((s) => !expected.some((re) => re.test(s))),
    missing: expected.filter((re) => !seen.some((s) => re.test(s))).map(String),
  };
}

// ---------------------------------------------------------------- documents
// Builders for board documents in the exact shape and key order v1's clean()
// and bodyOf() produce (v1-map §6.1), for seeds and for expected values.

export type ImageDoc = { asset: string; w: number; h: number };
export type CardDoc = {
  id: string;
  x: number;
  y: number;
  title: string;
  desc: string;
  done: boolean;
  tags: JsonObject[];
  w?: number;
  h?: number;
  num: number;
  image?: ImageDoc;
  marks?: JsonObject[];
  mseq?: number;
};
export type CardExtra = Partial<
  Pick<CardDoc, 'desc' | 'done' | 'tags' | 'w' | 'h' | 'image' | 'marks' | 'mseq'>
>;

/** A card as v1 saves it, keys in clean()'s order: id, x, y, title, desc,
 * done, tags, [w], [h], num, [image, marks, mseq]. With an image, `marks`
 * defaults to [] and `mseq` to the highest pin number. */
export const cardDoc = (
  id: string,
  num: number,
  x: number,
  y: number,
  title = '',
  extra: CardExtra = {},
): CardDoc => {
  const card: CardDoc = {
    id,
    x,
    y,
    title,
    desc: extra.desc ?? '',
    done: extra.done ?? false,
    tags: extra.tags ?? [],
  } as CardDoc;
  if (extra.w !== undefined) card.w = extra.w;
  if (extra.h !== undefined) card.h = extra.h;
  card.num = num;
  if (extra.image) {
    const marks = extra.marks ?? [];
    card.image = extra.image;
    card.marks = marks;
    card.mseq = extra.mseq ?? marks.reduce((m, p) => Math.max(m, Number(p.n) || 0), 0);
  }
  return card;
};

/** A board document as v1 saves it: name, createdAt, cards, seq, frames,
 * links. `seq` defaults to the highest card number. */
export const boardDoc = (
  name: string,
  createdAt: number,
  cards: CardDoc[] = [],
  rest: { seq?: number; frames?: JsonObject[]; links?: JsonObject[] } = {},
): JsonObject => ({
  name,
  createdAt,
  cards: cards as unknown as JsonObject[],
  seq: rest.seq ?? cards.reduce((m, c) => Math.max(m, c.num), 0),
  frames: rest.frames ?? [],
  links: rest.links ?? [],
});

// ---------------------------------------------------------------- options

export type RandomOption = number | 'native' | { fixed: number };

export type BootOptions = {
  /** The fake's config. Default `{}`: db mode with an empty store.
   * `{ absent: true }` is local mode (no `window.claude`). */
  claude?: FakeClaudeConfig;
  /** Open with this location hash, without '#' (e.g. `'b-b1'`). */
  hash?: string;
  /** localStorage contents before the first load (not re-seeded on reload). */
  localStorage?: Record<string, string>;
  /** `'fixed'` (default) or `'manual'`; see the header. */
  clock?: 'fixed' | 'manual';
  /** Math.random in the page; see the header. Default seed 1. */
  random?: RandomOption;
  /** Extra init scripts, run before the app's script on every load. */
  initScripts?: string[];
  /** Wait for the app to finish loading (default: true, false with a manual
   * clock, where the test ticks first). */
  waitForLoad?: boolean;
};

export type ErrorGuard = {
  /** Announce a pageerror / console.error the test expects (must happen). */
  expect(pattern: RegExp): void;
  /** Recorded errors not (yet) announced. */
  unexpected(): string[];
};

export type RequestGuard = {
  /** Requests outside the page origin so far, not acknowledged. */
  outside(): string[];
  /** Accepts the outside requests matching `pattern` (guard self-tests). */
  acknowledge(pattern: RegExp): void;
};

type Options = {
  /** Merged into `claude.db.confirmOrder` by `tb.boot` (sync.spec runs under
   * both orders). */
  confirmOrder: 'resolve-first' | 'snapshot-first' | undefined;
};

type Fixtures = {
  guardSelfTest: void;
  errors: ErrorGuard;
  requests: RequestGuard;
  tb: Tether;
};

// ---------------------------------------------------------------- init scripts

/** Replaces crypto.randomUUID with a counter kept in sessionStorage (v1 never
 * uses sessionStorage; the fake uses its own key), so ids are repeatable and
 * don't repeat after a reload. */
const STABLE_IDS_SCRIPT = `(() => {
  const KEY = '__e2e:uuid';
  if (!window.crypto || typeof window.crypto.randomUUID !== 'function') return;
  window.crypto.randomUUID = () => {
    let n = 0;
    try { n = Number(sessionStorage.getItem(KEY)) || 0; } catch (e) {}
    n += 1;
    try { sessionStorage.setItem(KEY, String(n)); } catch (e) {}
    return n.toString(16).padStart(8, '0') + '-0000-4000-8000-000000000000';
  };
})();`;

/** Math.random as the v1 oracle seeds it (mulberry32), or a constant. */
const randomScript = (random: RandomOption): string => `(() => {
  const mode = ${JSON.stringify(random)};
  if (mode === 'native') return;
  if (typeof mode === 'object') { const v = mode.fixed; Math.random = function random() { return v; }; return; }
  let a = mode >>> 0;
  Math.random = function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;

/** Seeds localStorage once per Playwright page, before the app's script. */
const seedScript = (items: Record<string, string>): string => `(() => {
  const FLAG = '__e2e:seeded';
  try {
    if (sessionStorage.getItem(FLAG)) return;
    sessionStorage.setItem(FLAG, '1');
    const items = ${JSON.stringify(items)};
    for (const k of Object.keys(items)) localStorage.setItem(k, items[k]);
  } catch (e) {}
})();`;

/** Records every text #status shows, in order (consecutive repeats merged),
 * so specs can assert the whole sequence instead of sampling it. v1 sets the
 * text with `textContent =`, which adds a new text node each time; reading the
 * added nodes from the mutation records keeps texts that were replaced within
 * the same task. Changes to an existing text node (characterData) are logged
 * too, so an equivalent DOM update logs the same sequence. */
const STATUS_LOG_SCRIPT = `(() => {
  const log = [];
  Object.defineProperty(window, '__e2eStatusLog', { value: log, enumerable: false });
  const push = (t) => { if (log[log.length - 1] !== t) log.push(t); };
  const attach = () => {
    const el = document.getElementById('status');
    if (!el) return false;
    push(el.textContent);
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') push(el.textContent);
        else for (const n of r.addedNodes) push(n.textContent);
      }
    }).observe(el, { childList: true, characterData: true, subtree: true });
    return true;
  };
  if (!attach()) {
    const wait = new MutationObserver(() => { if (attach()) wait.disconnect(); });
    wait.observe(document, { childList: true, subtree: true });
  }
})();`;

// ---------------------------------------------------------------- page object

export type CardHandle = { id: string; el: Locator };
export type Side = 'top' | 'right' | 'bottom' | 'left';

export class Tether {
  readonly page: Page;
  private fakeHandle: FakeClaudePage | null = null;
  private dbMode = true;
  private readonly confirmOrder: Options['confirmOrder'];

  constructor(page: Page, confirmOrder: Options['confirmOrder']) {
    this.page = page;
    this.confirmOrder = confirmOrder;
  }

  /** Stable ids in the order the page makes them: ids[0] is the first. */
  readonly ids: readonly string[] = Array.from({ length: 100 }, (_, i) => stableId(i + 1));

  /** The fake's control handle (throws in local mode: there is none). */
  get fake(): FakeClaudePage {
    if (!this.fakeHandle) throw new Error('tb.boot() has not run.');
    return this.fakeHandle;
  }

  /** Playwright's clock for this page (`tb.tick` wraps runFor). */
  get clock(): Page['clock'] {
    return this.page.clock;
  }

  /** Where boards are saved: the fake db, or localStorage. */
  get mode(): 'db' | 'local' {
    return this.dbMode ? 'db' : 'local';
  }

  // ---- boot and navigation

  async boot(options: BootOptions = {}): Promise<FakeClaudePage> {
    const { page } = this;
    const claude: FakeClaudeConfig = { ...(options.claude ?? {}) };
    if (!claude.absent && this.confirmOrder) {
      claude.db = { ...(claude.db ?? {}), confirmOrder: this.confirmOrder };
    }
    const db = claude.capabilities?.db;
    this.dbMode = !claude.absent && (db === undefined || db === 'available');
    const manual = options.clock === 'manual';
    if (manual) {
      // install() lets time flow until paused; pause exactly at FIXED_NOW.
      await page.clock.install({ time: FIXED_NOW - 60_000 });
      await page.clock.pauseAt(FIXED_NOW);
    } else {
      await page.clock.setFixedTime(FIXED_NOW);
    }
    await page.addInitScript({ content: STABLE_IDS_SCRIPT });
    await page.addInitScript({ content: randomScript(options.random ?? 1) });
    await page.addInitScript({ content: STATUS_LOG_SCRIPT });
    if (options.localStorage) {
      await page.addInitScript({ content: seedScript(options.localStorage) });
    }
    for (const content of options.initScripts ?? []) await page.addInitScript({ content });
    this.fakeHandle = await installFakeClaude(page, claude);
    await this.goto(options.hash, options.waitForLoad ?? !manual);
    return this.fakeHandle;
  }

  /** Navigates to the app (full load), optionally with a hash. */
  async goto(hash?: string, waitForLoad = true): Promise<void> {
    await this.page.goto(hash ? '#' + hash : '');
    if (waitForLoad) await this.waitForLoad();
  }

  async reload(): Promise<void> {
    await this.page.reload();
    await this.waitForLoad();
  }

  /** Manual clock only: runs the page's timers, rAF callbacks and the fake's
   * deliveries due within `ms`. */
  async tick(ms: number): Promise<void> {
    await this.page.clock.runFor(ms);
  }

  /** Navigates within the page to `#<hash>`, as a user editing the URL. */
  async navigateHash(hash: string): Promise<void> {
    await this.page.goto('#' + hash);
  }

  /** Waits until boot finished: v1 has picked a board and shows its status. */
  async waitForLoad(): Promise<void> {
    await expect(this.status).not.toHaveText(new RegExp(`^(${STATUS.opening}|${STATUS.loading})$`));
    await expect(this.boardName).not.toHaveText('Boards');
  }

  // ---- common elements

  get status(): Locator {
    return this.page.locator('#status');
  }
  get boardName(): Locator {
    return this.page.locator('#board-name');
  }
  get cards(): Locator {
    return this.page.locator('#cards .card');
  }
  card(id: string): Locator {
    return this.page.locator(`#cards .card[data-id="${id}"]`);
  }
  title(id: string): Locator {
    return this.page.locator(`#title-${id}`);
  }

  /** The text #status should show once everything is saved. */
  get savedText(): string {
    return this.dbMode ? STATUS.saved : STATUS.savedLocal;
  }

  /** Every text #status has shown since the page loaded (repeats merged). */
  async statusLog(): Promise<string[]> {
    return this.page.evaluate(() => [
      ...((window as unknown as { __e2eStatusLog?: string[] }).__e2eStatusLog ?? []),
    ]);
  }

  /** Asserts v1's view-only mode (setReadOnly(true), v1 829-844): the status,
   * `#app.readonly`, disabled toolbar buttons, hidden create/clean controls,
   * read-only card fields and disabled checkboxes. */
  async expectViewOnly(): Promise<void> {
    const p = this.page;
    await expect(this.status).toHaveText(STATUS.viewOnly);
    await expect(this.status).toHaveAttribute('data-kind', 'warn');
    await expect(p.locator('#app')).toHaveClass(/\breadonly\b/);
    for (const s of ['#new-card', '#tidy', '#add-frame', '#add-image', '#undo', '#redo']) {
      await expect(p.locator(s), s).toBeDisabled();
    }
    // Their own `hidden` flag: their containers may be hidden anyway.
    for (const s of ['#clean-images', '#empty-new', '#board-new']) {
      await expect(p.locator(s), s).toHaveJSProperty('hidden', true);
    }
    const fields = p.locator('#cards textarea');
    for (let i = 0; i < (await fields.count()); i++) {
      await expect(fields.nth(i)).toHaveJSProperty('readOnly', true);
    }
    const checks = p.locator('#cards .check');
    for (let i = 0; i < (await checks.count()); i++) await expect(checks.nth(i)).toBeDisabled();
  }

  /** The opposite of expectViewOnly for the toolbar's create buttons. */
  async expectEditable(): Promise<void> {
    const p = this.page;
    await expect(p.locator('#app')).not.toHaveClass(/\breadonly\b/);
    for (const s of ['#new-card', '#tidy', '#add-frame', '#add-image']) {
      await expect(p.locator(s), s).toBeEnabled();
    }
  }

  /** Opens the field's action list, unless it is open. */
  async openActions(): Promise<void> {
    if (await this.page.locator('#field-actions').isHidden())
      await this.page.locator('#field-space').click();
  }

  /** Clicks a control that lives in the action list, after opening it; the list is closed again. */
  async act(control: string | Locator): Promise<void> {
    await this.openActions();
    await (typeof control === 'string' ? this.page.locator(control) : control).click();
    // The lens, zoom and theme leave it open, over the board.
    if (await this.page.locator('#field-actions').isVisible())
      await this.page.keyboard.press('Escape');
  }

  // ---- cards

  /** Ids of the cards on the canvas, in DOM order. */
  async cardIds(): Promise<string[]> {
    return this.cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id ?? ''));
  }

  /** Double-clicks the empty canvas at client point (x, y); returns the new
   * card. v1 places it at the point minus (132, 24) in world units. */
  async createCardAt(x: number, y: number): Promise<CardHandle> {
    const before = new Set(await this.cardIds());
    await this.page.mouse.dblclick(x, y);
    let id = '';
    await expect
      .poll(async () => {
        id = (await this.cardIds()).find((c) => !before.has(c)) ?? '';
        return id;
      })
      .not.toBe('');
    return { id, el: this.card(id) };
  }

  /** Clicks the card's title and types `text` at the end of it. */
  async typeTitle(id: string, text: string): Promise<void> {
    const t = this.title(id);
    await t.click();
    await t.press('End');
    await this.page.keyboard.type(text);
  }

  /** Leaves the focused card textarea with Escape (v1 blurs it). */
  async leaveField(): Promise<void> {
    await this.page.keyboard.press('Escape');
  }

  /** The centre of a card's grip, the drag handle that holds no content. */
  private async gripPoint(id: string): Promise<{ x: number; y: number }> {
    const box = await this.card(id).locator('.grip').boundingBox();
    if (!box) throw new Error(`card ${id} has no grip box`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  /** Selects a card by clicking its grip (not on any content). */
  async selectCard(id: string): Promise<void> {
    const p = await this.gripPoint(id);
    await this.page.mouse.click(p.x, p.y);
  }

  /** Starts dragging a card by its grip; the returned gesture moves and drops. */
  async startCardDrag(id: string): Promise<DragGesture> {
    const p = await this.gripPoint(id);
    await this.page.mouse.move(p.x, p.y);
    await this.page.mouse.down();
    return new DragGesture(this.page, p.x, p.y);
  }

  /** Drags a card by (dx, dy) client pixels and drops it. */
  async dragCard(id: string, dx: number, dy: number): Promise<void> {
    const g = await this.startCardDrag(id);
    await g.moveBy(dx, dy);
    await g.drop();
  }

  /** Drags from `fromId`'s edge dot on `side` onto the centre of `toId`. */
  async connect(fromId: string, toId: string, side: Side = 'right'): Promise<void> {
    const anchor = this.card(fromId).locator(`.anchor[data-side="${side}"]`);
    await this.card(fromId).hover();
    const a = await anchor.boundingBox();
    const b = await this.card(toId).boundingBox();
    if (!a || !b) throw new Error('connect: missing boxes');
    await this.page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await this.page.mouse.down();
    await this.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await this.page.mouse.up();
  }

  // ---- history

  async undo(): Promise<void> {
    await this.act('#undo');
  }
  async redo(): Promise<void> {
    await this.act('#redo');
  }

  // ---- board panel

  get boardPanel(): Locator {
    return this.page.locator('#board-panel');
  }
  /** Board rows. Rows have no id; they are matched by the board's name, which
   * is test data, not UI copy. */
  boardRow(name: string): Locator {
    return this.page.locator('#board-list .board-row').filter({
      has: this.page.locator('.board-open b', { hasText: new RegExp(`^${escapeRe(name)}$`) }),
    });
  }
  /** Names in the board list, in display order. */
  async boardNames(): Promise<string[]> {
    return this.page.locator('#board-list .board-open b').allTextContents();
  }

  async openBoardPanel(): Promise<void> {
    if (await this.boardPanel.isVisible()) return;
    await this.page.locator('#board-btn').click();
    await expect(this.boardPanel).toBeVisible();
  }
  /** Closes the panel with its toggle button. */
  async closeBoardPanel(): Promise<void> {
    if (!(await this.boardPanel.isVisible())) return;
    await this.page.locator('#board-btn').click();
    await expect(this.boardPanel).toBeHidden();
  }
  /** Creates a board from the panel's form (the panel closes). */
  async createBoard(name: string): Promise<void> {
    await this.openBoardPanel();
    await this.page.locator('#board-new-name').fill(name);
    await this.page.locator('#board-new-name').press('Enter');
    await expect(this.boardPanel).toBeHidden();
  }
  async switchBoard(name: string): Promise<void> {
    await this.openBoardPanel();
    await this.boardRow(name).locator('.board-open').click();
    await expect(this.boardPanel).toBeHidden();
  }
  async renameBoard(name: string, next: string): Promise<void> {
    await this.openBoardPanel();
    await this.boardRow(name).locator('.row-btn:not(.del)').click();
    const input = this.page.locator('#board-list .row-edit input');
    await expect(input).toBeFocused();
    await input.fill(next);
    await input.press('Enter');
  }
  /** Starts deleting a board; returns its confirmation box. */
  async askDeleteBoard(name: string): Promise<Locator> {
    await this.openBoardPanel();
    await this.boardRow(name).locator('.row-btn.del').click();
    const box = this.page.locator('#board-list .row-confirm');
    await expect(box).toBeVisible();
    return box;
  }
  async deleteBoard(name: string): Promise<void> {
    const box = await this.askDeleteBoard(name);
    await box.locator('button.danger').click();
  }

  // ---- what was saved

  /** Saved boards by id: the fake db's `boards` collection in db mode, the
   * `tether-boards-v2` store in local mode. */
  async savedBoards(from: 'db' | 'local' = this.mode): Promise<Record<string, JsonObject>> {
    if (from === 'db') return this.fake.serverDocs('boards');
    const raw = await this.localItem(KEYS.boards);
    if (raw === null) return {};
    return (JSON.parse(raw) as { boards: Record<string, JsonObject> }).boards;
  }

  async localItem(key: string): Promise<string | null> {
    return this.page.evaluate((k) => localStorage.getItem(k), key);
  }

  async localKeys(): Promise<string[]> {
    return this.page.evaluate(() => Object.keys(localStorage).sort());
  }

  /** Waits until the page shows its saved status (after a pending save). */
  async waitForSaved(): Promise<void> {
    await expect(this.status).toHaveText(this.savedText);
  }

  /** Compares a saved document with the expected one: equal values and the
   * same key order (key order is part of what v1 persists, v1-map T19). */
  expectDoc(actual: unknown, expected: unknown): void {
    expect(actual).toEqual(expected);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  }

  /** Waits until board `id` is saved as exactly `expected` (values and key
   * order). Use it instead of the status text when saves can overlap: v1
   * shows "Saved" when a write finishes even if another save is already
   * scheduled. */
  async expectSaved(id: string, expected: unknown): Promise<void> {
    const want = JSON.stringify(expected);
    await expect
      .poll(async () => JSON.stringify((await this.savedBoards())[id] ?? null))
      .toBe(want);
  }
}

/** A pointer drag in progress (mouse button held). */
export class DragGesture {
  private x: number;
  private y: number;
  constructor(
    private readonly page: Page,
    x: number,
    y: number,
  ) {
    this.x = x;
    this.y = y;
  }
  async moveBy(dx: number, dy: number, steps = 5): Promise<void> {
    this.x += dx;
    this.y += dy;
    await this.page.mouse.move(this.x, this.y, { steps });
  }
  async drop(): Promise<void> {
    await this.page.mouse.up();
  }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- the test

export const test = base.extend<Options & Fixtures>({
  confirmOrder: [undefined, { option: true }],

  // Guard self-tests (smoke.spec) are test.fail tests that must fail only
  // through one guard's teardown assertion. test.fail accepts any failure,
  // so this fixture, which `requests` and `errors` depend on and which
  // therefore tears down after them, checks the reason: a test annotated
  // `{ type: 'guard-self-test', description: <guard label> }` that failed
  // other than with exactly one error naming that label is turned into a
  // real failure. With no error at all, test.fail already reports "expected
  // to fail, but passed".
  guardSelfTest: [
    async ({}, use, testInfo) => {
      await use();
      const label = testInfo.annotations.find((a) => a.type === 'guard-self-test')?.description;
      if (label === undefined || testInfo.errors.length === 0) return;
      const [only] = testInfo.errors;
      if (testInfo.errors.length !== 1 || !(only?.message ?? '').includes(label)) {
        testInfo.expectedStatus = 'passed';
      }
    },
    { auto: true },
  ],

  // Fails the test on any request outside the page's own origin.
  requests: [
    async ({ context, baseURL, guardSelfTest }, use) => {
      void guardSelfTest; // a dependency only: tear down before guardSelfTest
      const origin = new URL(baseURL ?? 'http://127.0.0.1/').origin;
      let outside: string[] = [];
      const check = (url: string): void => {
        if (!isAllowedRequest(url, origin)) outside.push(url);
      };
      context.on('request', (r) => check(r.url()));
      context.on('page', (p) => p.on('websocket', (ws) => check(ws.url())));
      for (const p of context.pages()) p.on('websocket', (ws) => check(ws.url()));
      await use({
        outside: () => [...outside],
        acknowledge: (re) => {
          outside = outside.filter((u) => !re.test(u));
        },
      });
      expect(outside, 'requests outside the page origin').toEqual([]);
    },
    { auto: true },
  ],

  // Fails the test on any pageerror / console.error it did not announce.
  errors: [
    async ({ page, guardSelfTest }, use) => {
      void guardSelfTest; // a dependency only: tear down before guardSelfTest
      const seen: string[] = [];
      const expected: RegExp[] = [];
      page.on('pageerror', (e) => seen.push('pageerror: ' + (e.stack || e.message)));
      page.on('console', (m) => {
        if (m.type() === 'error') seen.push('console.error: ' + m.text());
      });
      await use({
        expect: (re) => void expected.push(re),
        unexpected: () => judgeErrors(seen, expected).unexpected,
      });
      const { unexpected, missing } = judgeErrors(seen, expected);
      expect(unexpected, 'unexpected page errors').toEqual([]);
      expect(missing, 'announced page errors that did not happen').toEqual([]);
    },
    { auto: true },
  ],

  tb: async ({ page, confirmOrder }, use) => {
    await use(new Tether(page, confirmOrder));
  },
});
