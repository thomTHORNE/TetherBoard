// The rig: runs v1's real tidyBoard / undoTidy through the oracle and compares
// what v1 did with what the new module returns for the same input.
//
// How v1's behaviour maps onto the new module (modules.md section 3.6):
//   tidyBoard, layout part      -> layoutBoard(cards, links, dims)
//                                  target = the Map v1 builds; sides = the
//                                  `as`/`bs` v1 writes on the links it touches
//   tidyBoard, `before`         -> tidySnapshot(cards, links)  (v1's tidyUndo)
//   undoTidy, the link filter   -> restoreTidy(snap, links, hasCard)
// `dims` are what v1's own rectOf reports for each card.
import { expect } from 'vitest';
import {
  clone,
  comparable,
  deepFreeze,
  expectTargetIsWhatV1Applied,
  KEEP_AS,
  KEEP_BS,
  outcome,
  runV1Tidy,
  shape,
  spyOnTarget,
  type Harness,
  type Positions,
  type Rec,
  type Scene,
  type Size,
  type V1Tidy,
} from './helpers';
import { layoutBoard, layoutLinks, restoreTidy, tidySnapshot } from './subject';
import type { TidySnapshot } from './subject';

type Layout = Parameters<typeof layoutBoard>;
type LinkLayout = Parameters<typeof layoutLinks>;
type SnapshotArgs = Parameters<typeof tidySnapshot>;
type RestoreArgs = Parameters<typeof restoreTidy>;

/** v1's `target` and link sides, as the Maps layoutBoard should return. */
export function expectedLayout(run: V1Tidy): {
  target: Map<string, { x: number; y: number }>;
  sides: Map<string, { as: unknown; bs: unknown }>;
} {
  return {
    target: new Map(run.target),
    // A link v1 did not touch still has the sentinel sides it was given.
    sides: new Map(
      run.links
        .filter((l) => l.as !== KEEP_AS)
        .map((l) => [l.id as string, { as: l.as, bs: l.bs }]),
    ),
  };
}

/** Runs v1's tidyBoard on `scene` and checks layoutBoard against it. Returns v1's run. */
export async function checkLayout(
  hx: Harness,
  scene: Scene,
  label: string,
  opts: { spoofCount?: boolean } = {},
): Promise<V1Tidy> {
  const run = await runV1Tidy(hx, scene, { sentinel: true, spoofCount: opts.spoofCount });
  expectTargetIsWhatV1Applied(run, label);

  // The inputs are frozen: layoutBoard may not change them.
  const cards = deepFreeze(clone(scene.cards));
  const links = deepFreeze(clone(scene.links));
  const dims = new Map([...run.dims].map(([k, v]) => [k, deepFreeze({ ...v })]));
  const before = shape([cards, links, dims]);
  const got = outcome(() => layoutBoard(cards as Layout[0], links as Layout[1], dims as Layout[2]));
  expect(shape([cards, links, dims]), `${label}: inputs untouched`).toBe(before);

  if (run.threw) {
    expect(comparable(got), `${label}: v1 threw`).toBe(`threw ${run.threw}`);
    return run;
  }
  expect(got, `${label}: layoutBoard threw`).toHaveProperty('ok');
  const want = expectedLayout(run);
  expect(comparable(got), label).toBe(`ok ${shape({ target: want.target, sides: want.sides })}`);
  return run;
}

/**
 * Runs v1's tidyBoard on `scene` and checks layoutLinks against it: the sides
 * at index i are the `as`/`bs` v1 wrote on links[i] itself (null where v1
 * left the link's sentinel sides), so two links sharing an id are told apart.
 * Returns v1's run and the sides it wrote, per link.
 */
export async function checkLinkSides(
  hx: Harness,
  scene: Scene,
  label: string,
): Promise<{ run: V1Tidy; want: ({ as: unknown; bs: unknown } | null)[] }> {
  const run = await runV1Tidy(hx, scene, { sentinel: true });
  expectTargetIsWhatV1Applied(run, label);

  const cards = deepFreeze(clone(scene.cards));
  const links = deepFreeze(clone(scene.links));
  const dims = new Map([...run.dims].map(([k, v]) => [k, deepFreeze({ ...v })]));
  const before = shape([cards, links, dims]);
  const got = outcome(() =>
    layoutLinks(cards as LinkLayout[0], links as LinkLayout[1], dims as LinkLayout[2]),
  );
  expect(shape([cards, links, dims]), `${label}: inputs untouched`).toBe(before);

  if (run.threw) {
    expect(comparable(got), `${label}: v1 threw`).toBe(`threw ${run.threw}`);
    return { run, want: [] };
  }
  expect(got, `${label}: layoutLinks threw`).toHaveProperty('ok');
  const want = run.links.map((l) => {
    const touched = l.as !== KEEP_AS || l.bs !== KEEP_BS;
    return touched ? { as: l.as, bs: l.bs } : null;
  });
  const { target, linkSides } = (got as { ok: { target: unknown; linkSides: unknown } }).ok;
  expect(Array.isArray(linkSides), `${label}: linkSides is an array`).toBe(true);
  expect((linkSides as unknown[]).length, `${label}: one entry per link`).toBe(links.length);
  expect(shape(linkSides), `${label}: sides per link`).toBe(shape(want));
  expect(shape(target), `${label}: target`).toBe(shape(new Map(run.target)));
  return { run, want };
}

/** Checks tidySnapshot against the `tidyUndo` v1 took in `run`. */
export function checkSnapshot(run: V1Tidy, label: string): TidySnapshot {
  expect(run.threw, `${label}: v1 tidied`).toBeNull();
  const cards = deepFreeze(clone(run.input.cards));
  const links = deepFreeze(clone(run.input.links));
  const got = tidySnapshot(
    cards as unknown as SnapshotArgs[0],
    links as unknown as SnapshotArgs[1],
  );
  expect(shape(got), label).toBe(shape(run.undo));
  // Cards and links are untouched, and the link copies are copies.
  expect(shape(cards), `${label}: cards untouched`).toBe(shape(run.input.cards));
  expect(shape(links), `${label}: links untouched`).toBe(shape(run.input.links));
  got.links.forEach((l: unknown, i: number) =>
    expect(l, `${label}: link ${i} is a copy`).not.toBe(links[i]),
  );
  return got;
}

/** What the test may do to v1's board between the tidy and the undo. */
export type Mutation = (ctx: {
  state: { cards: Rec[]; links: Rec[] };
  /** Copies plain data into v1's realm. */
  v1: <T>(value: T) => T;
}) => void;

export type UndoRun = {
  tidy: V1Tidy;
  snap: TidySnapshot;
  /** v1's board just before undoTidy. */
  cardIdsBefore: string[];
  linksBefore: Rec[];
  /** v1's links and card positions after undoTidy, and the target it animated to. */
  linksAfter: Rec[];
  positionsAfter: Positions;
  target: [string, { x: number; y: number }][];
};

/**
 * Tidies `scene` with v1, lets `mutate` change v1's board, then runs v1's
 * undoTidy and checks restoreTidy (given the snapshot the new module takes
 * before the tidy, the links v1 has at the time, and a hasCard over v1's
 * cards) against it. Returns what happened.
 */
export async function checkRestore(
  hx: Harness,
  scene: Scene,
  label: string,
  mutate?: Mutation,
  opts: { sentinel?: boolean } = {},
): Promise<UndoRun> {
  const { v1 } = hx;
  const tidy = await runV1Tidy(hx, scene, { sentinel: opts.sentinel ?? true });
  expect(tidy.threw, `${label}: v1 tidied`).toBeNull();
  const snap = checkSnapshot(tidy, label);

  const state = v1.get('state') as { cards: Rec[]; links: Rec[] };
  mutate?.({ state, v1: (value) => v1.toV1Realm(value) });
  const cardIdsBefore = state.cards.map((c) => c.id as string);
  const linksBefore = v1.toTestRealm(state.links);
  const from = state.cards.map((c) => ({ id: c.id as string, x: c.x as number, y: c.y as number }));
  // The tidy left cards in cardEls only when the scene had sizes; undo needs the same stubs.
  loadStubs(hx, scene);
  v1.errors.length = 0;

  const target = await undoWithV1(hx);
  const linksAfter = v1.toTestRealm((v1.get('state') as { links: Rec[] }).links);
  const positionsAfter = (v1.get('state') as { cards: Rec[] }).cards.map((c) => ({
    id: c.id as string,
    x: c.x as number,
    y: c.y as number,
  }));
  (v1.get('cardEls') as Map<string, unknown>).clear();
  expect(v1.errors, `${label}: errors in v1`).toEqual([]);
  expect(v1.get('tidyUndo'), `${label}: undo is single use`).toBeNull();

  // Harness self-check: v1 applied exactly this target.
  const targetMap = new Map(target);
  from.forEach((a, i) => {
    const b = targetMap.get(a.id);
    const f = positionsAfter[i] as { x: number; y: number };
    const wantX = b ? Math.round(a.x + (b.x - a.x)) : a.x;
    const wantY = b ? Math.round(a.y + (b.y - a.y)) : a.y;
    expect(shape([f.x, f.y]), `${label}: card ${a.id} applied`).toBe(shape([wantX, wantY]));
  });

  // The new side.
  const ids = new Set(cardIdsBefore);
  const frozenSnap = deepFreeze(clone(snap));
  const frozenLinks = deepFreeze(clone(linksBefore));
  const frozenBefore = shape([frozenSnap, frozenLinks]);
  const got = outcome(() =>
    restoreTidy(frozenSnap, frozenLinks as unknown as RestoreArgs[1], (id: string) => ids.has(id)),
  );
  expect(shape([frozenSnap, frozenLinks]), `${label}: inputs untouched`).toBe(frozenBefore);
  expect(comparable(got), label).toBe(
    `ok ${shape({ target: new Map(target), links: linksAfter })}`,
  );
  return {
    tidy,
    snap,
    cardIdsBefore,
    linksBefore,
    linksAfter,
    positionsAfter,
    target,
  };
}

function loadStubs(hx: Harness, scene: Scene): void {
  if (!scene.sizes) return;
  const cardEls = hx.v1.get('cardEls') as Map<string, unknown>;
  cardEls.clear();
  for (const [id, size] of Object.entries(scene.sizes)) {
    const el = hx.v1.window.document.createElement('div');
    hx.boxes.set(el, size as Size);
    cardEls.set(id, el);
  }
}

async function undoWithV1(hx: Harness): Promise<[string, { x: number; y: number }][]> {
  const { v1 } = hx;
  const spy = spyOnTarget(v1);
  try {
    v1.fn.undoTidy();
    await v1.advance(20);
  } finally {
    spy.stop();
    v1.fn.hideToast();
  }
  const map = spy.first();
  return map
    ? Array.from(map as Map<string, { x: number; y: number }>, ([k, p]) => [k, { x: p.x, y: p.y }])
    : [];
}
