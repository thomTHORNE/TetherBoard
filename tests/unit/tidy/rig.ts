// The rig: runs the module's layout and undo on a scene, records what they
// answered in the snapshot, and hands the test the board as the page would
// hold it after the tidy and after the undo, so a test can state what it
// expects in plain terms.
//
// How the page's behaviour maps onto the new module (modules.md section 3.6):
//   tidyBoard, layout part      -> layoutBoard(cards, links, dims)
//                                  target = the Map the page builds; sides =
//                                  the `as`/`bs` it writes on the links it touches
//   tidyBoard, `before`         -> tidySnapshot(cards, links)  (v1's tidyUndo)
//   undoTidy, the link filter   -> restoreTidy(snap, links, hasCard)
// `dims` are what v1's own rectOf reports for each card (`measure`).
import { expect } from 'vitest';
import type { Snapshotter } from '../shared/snapshot';
import { outcome } from '../shared/snapshot';
import {
  answerText,
  clone,
  deepFreeze,
  shape,
  snapshotText,
  tidyRun,
  type Positions,
  type Rec,
  type Scene,
  type TidyRun,
} from './helpers';
import { layoutBoard, layoutLinks, restoreTidy, tidySnapshot } from './subject';
import type { TidySnapshot } from './subject';

type Layout = Parameters<typeof layoutBoard>;
type LinkLayout = Parameters<typeof layoutLinks>;
type SnapshotArgs = Parameters<typeof tidySnapshot>;
type RestoreArgs = Parameters<typeof restoreTidy>;

/** Tidies `scene` and records layoutBoard's answer. Returns the tidy. */
export function checkLayout(snap: Snapshotter, scene: Scene, label: string): TidyRun {
  const mine = tidyRun(scene);

  // The inputs are frozen: layoutBoard may not change them.
  const cards = deepFreeze(clone(scene.cards));
  const links = deepFreeze(clone(scene.links));
  const dims = new Map([...mine.dims].map(([k, v]) => [k, deepFreeze({ ...v })]));
  const before = shape([cards, links, dims]);
  const got = outcome(() => layoutBoard(cards as Layout[0], links as Layout[1], dims as Layout[2]));
  expect(shape([cards, links, dims]), `${label}: inputs untouched`).toBe(before);
  snap.addJson(answerText(got), label);

  if (mine.threw) {
    expect(got, `${label}: the layout threw`).toEqual({ threw: mine.threw });
    return mine;
  }
  expect(got, `${label}: layoutBoard threw`).toHaveProperty('ok');
  return mine;
}

/**
 * Tidies `scene` and records layoutLinks' answer: the sides at index i are
 * the `as`/`bs` written on links[i] itself (null where the link keeps its
 * sentinel sides), so two links sharing an id are told apart. Returns the tidy
 * and the sides, per link.
 */
export function checkLinkSides(
  snap: Snapshotter,
  scene: Scene,
  label: string,
): { run: TidyRun; want: ({ as: unknown; bs: unknown } | null)[] } {
  const mine = tidyRun(scene);

  const cards = deepFreeze(clone(scene.cards));
  const links = deepFreeze(clone(scene.links));
  const dims = new Map([...mine.dims].map(([k, v]) => [k, deepFreeze({ ...v })]));
  const before = shape([cards, links, dims]);
  const got = outcome(() =>
    layoutLinks(cards as LinkLayout[0], links as LinkLayout[1], dims as LinkLayout[2]),
  );
  expect(shape([cards, links, dims]), `${label}: inputs untouched`).toBe(before);
  snap.addJson(answerText(got), label);

  if (mine.threw) {
    expect(got, `${label}: the layout threw`).toEqual({ threw: mine.threw });
    return { run: mine, want: [] };
  }
  expect(got, `${label}: layoutLinks threw`).toHaveProperty('ok');
  const { linkSides } = (got as { ok: { linkSides: unknown } }).ok;
  expect(Array.isArray(linkSides), `${label}: linkSides is an array`).toBe(true);
  expect((linkSides as unknown[]).length, `${label}: one entry per link`).toBe(links.length);
  return { run: mine, want: linkSides as ({ as: unknown; bs: unknown } | null)[] };
}

/** Records tidySnapshot's answer for the board `mine` was given, and checks it leaves that board alone. */
export function checkSnapshot(snap: Snapshotter, mine: TidyRun, label: string): TidySnapshot {
  expect(mine.threw, `${label}: the tidy ran`).toBeNull();
  const cards = deepFreeze(clone(mine.input.cards));
  const links = deepFreeze(clone(mine.input.links));
  const got = tidySnapshot(
    cards as unknown as SnapshotArgs[0],
    links as unknown as SnapshotArgs[1],
  );
  snap.addJson(snapshotText(got), `tidySnapshot ${label}`);
  // Cards and links are untouched, and the link copies are copies.
  expect(shape(cards), `${label}: cards untouched`).toBe(shape(mine.input.cards));
  expect(shape(links), `${label}: links untouched`).toBe(shape(mine.input.links));
  got.links.forEach((l: unknown, i: number) =>
    expect(l, `${label}: link ${i} is a copy`).not.toBe(links[i]),
  );
  return got;
}

/** What the test may do to the board between the tidy and the undo. */
export type Mutation = (ctx: { state: { cards: Rec[]; links: Rec[] } }) => void;

export type UndoRun = {
  tidy: TidyRun;
  snap: TidySnapshot;
  /** The board just before undoTidy. */
  cardIdsBefore: string[];
  linksBefore: Rec[];
  /** The links and card positions after undoTidy, and the target it animated to. */
  linksAfter: Rec[];
  positionsAfter: Positions;
  target: [string, { x: number; y: number }][];
};

/**
 * Tidies `scene`, lets `mutate` change the board the way a user could before
 * pressing Undo, then runs restoreTidy (given the snapshot taken before the
 * tidy, the links the board has at the time, and a hasCard over its cards) and
 * records its answer. Returns what happened, including the card positions
 * animateCards leaves.
 */
export function checkRestore(
  snap: Snapshotter,
  scene: Scene,
  label: string,
  mutate?: Mutation,
  opts: { sentinel?: boolean } = {},
): UndoRun {
  const tidy = tidyRun(scene, { sentinel: opts.sentinel ?? true });
  expect(tidy.threw, `${label}: the tidy ran`).toBeNull();
  const snapshot = checkSnapshot(snap, tidy, label);

  // The board after the tidy: the cards where animateCards left them, the
  // links with the sides the tidy wrote.
  const state = {
    cards: tidy.input.cards.map((c, i) => ({
      ...c,
      x: tidy.final[i]?.x,
      y: tidy.final[i]?.y,
    })) as Rec[],
    links: clone(tidy.links),
  };
  mutate?.({ state });
  const cardIdsBefore = state.cards.map((c) => c.id as string);
  const linksBefore = clone(state.links);
  const from = new Map(
    state.cards.map((c) => [c.id as string, { x: c.x as number, y: c.y as number }]),
  );

  const ids = new Set(cardIdsBefore);
  const frozenSnap = deepFreeze(clone(snapshot));
  const frozenLinks = deepFreeze(clone(linksBefore));
  const frozenBefore = shape([frozenSnap, frozenLinks]);
  const got = outcome(() =>
    restoreTidy(frozenSnap, frozenLinks as unknown as RestoreArgs[1], (id: string) => ids.has(id)),
  );
  expect(shape([frozenSnap, frozenLinks]), `${label}: inputs untouched`).toBe(frozenBefore);
  snap.addJson(answerText(got), `restoreTidy ${label}`);
  expect(got, `${label}: restoreTidy threw`).toHaveProperty('ok');
  const { target: targetMap, links: linksAfter } = (
    got as { ok: { target: Map<string, { x: number; y: number }>; links: Rec[] } }
  ).ok;

  // animateCards: each card that has a target moves there, rounded.
  const positionsAfter = state.cards.map((c) => {
    const a = from.get(c.id as string);
    const b = targetMap.get(c.id as string);
    if (!a || !b) return { id: c.id as string, x: c.x as number, y: c.y as number };
    return {
      id: c.id as string,
      x: Math.round(a.x + (b.x - a.x) * 1),
      y: Math.round(a.y + (b.y - a.y) * 1),
    };
  });
  const target = Array.from(targetMap, ([k, p]): [string, { x: number; y: number }] => [
    k,
    { x: p.x, y: p.y },
  ]);
  const result: UndoRun = {
    tidy,
    snap: snapshot,
    cardIdsBefore,
    linksBefore,
    linksAfter: clone(linksAfter),
    positionsAfter,
    target,
  };
  return result;
}
