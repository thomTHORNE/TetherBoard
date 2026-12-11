// Lane geometry (docs/specs/lanes.md section 3): pure, no DOM.
import type { Lane, LaneDir } from '../schema/types';

/** A lane's line: horizontal (`h`, at y = c) or vertical (`v`, at x = c), from `from` to `to` along it. */
export interface LaneSegment {
  id: string;
  o: 'h' | 'v';
  c: number;
  /** Where it starts: on its parent for a sub-lane, -Infinity for a top lane. */
  from: number;
  /** Where it ends; ±Infinity when nothing stops it. May be less than `from` (side -1). */
  to: number;
  depth: number;
}

/**
 * Every lane's segment. Lanes are resolved by depth, so a sub-lane can only be
 * stopped by perpendicular lanes of smaller depth: ends never depend on each
 * other in a loop. A lane whose parent is unknown is left out.
 */
export function laneSegments(dir: LaneDir, lanes: readonly Lane[]): Map<string, LaneSegment> {
  const out = new Map<string, LaneSegment>();
  const topO = dir === 'across' ? 'h' : 'v';
  let level: Lane[] = lanes.filter((l) => l.parent === undefined);
  level.forEach((l) =>
    out.set(l.id, { id: l.id, o: topO, c: l.at, from: -Infinity, to: Infinity, depth: 0 }),
  );
  const done: LaneSegment[] = [...out.values()];
  for (let depth = 1; level.length; depth++) {
    const parents = new Set(level.map((l) => l.id));
    level = lanes.filter((l) => l.parent !== undefined && parents.has(l.parent));
    const resolved = level.map((l) => {
      const p = out.get(l.parent as string) as LaneSegment;
      const lo = Math.min(p.from, p.to),
        hi = Math.max(p.from, p.to);
      const c = Math.min(hi, Math.max(lo, l.at));
      const o = p.o === 'h' ? 'v' : 'h';
      const side = l.side === -1 ? -1 : 1;
      // The nearest perpendicular lane of smaller depth that crosses this path.
      let to = side * Infinity;
      done.forEach((q) => {
        if (q.o === o) return;
        const d = (q.c - p.c) * side;
        if (d <= 0 || d >= Math.abs(to - p.c)) return;
        if (c < Math.min(q.from, q.to) || c > Math.max(q.from, q.to)) return;
        to = q.c;
      });
      return { id: l.id, o, c, from: p.c, to, depth } satisfies LaneSegment;
    });
    resolved.forEach((s) => out.set(s.id, s));
    done.push(...resolved);
  }
  return out;
}

/** The lane and every lane below it. */
export function laneSubtree(lanes: readonly Lane[], id: string): string[] {
  if (!lanes.some((l) => l.id === id)) return [];
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    lanes.forEach((l) => {
      if (l.parent === out[i] && !out.includes(l.id)) out.push(l.id);
    });
  }
  return out;
}

/** The lane where sub-lane `id` ends, or null when it runs on forever (or is a top lane). */
export function laneStop(segs: ReadonlyMap<string, LaneSegment>, id: string): string | null {
  const s = segs.get(id);
  if (!s || !s.depth || !Number.isFinite(s.to)) return null;
  for (const q of segs.values()) {
    if (q.o === s.o || q.depth >= s.depth || q.c !== s.to) continue;
    if (s.c >= Math.min(q.from, q.to) && s.c <= Math.max(q.from, q.to)) return q.id;
  }
  return null;
}
