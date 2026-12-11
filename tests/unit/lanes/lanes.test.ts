// Lane geometry (docs/specs/lanes.md section 3): where each lane runs.
import { describe, expect, it } from 'vitest';
import { laneSegments, laneStop, laneSubtree } from '../../../src/lanes/lanes';
import type { Lane } from '../../../src/schema/types';

const I = Infinity;
const top = (id: string, at: number): Lane => ({ id, title: id, at });
const sub = (id: string, parent: string, at: number, side: 1 | -1): Lane => ({
  id,
  title: id,
  at,
  parent,
  side,
});
const seg = (m: ReturnType<typeof laneSegments>, id: string) => {
  const s = m.get(id);
  return s && { o: s.o, c: s.c, from: s.from, to: s.to, depth: s.depth };
};

describe('laneSegments', () => {
  it('top lanes span the whole board, across or down', () => {
    const lanes = [top('a', 150), top('b', 380)];
    expect(seg(laneSegments('across', lanes), 'a')).toEqual({
      o: 'h',
      c: 150,
      from: -I,
      to: I,
      depth: 0,
    });
    expect(seg(laneSegments('down', lanes), 'b')).toEqual({
      o: 'v',
      c: 380,
      from: -I,
      to: I,
      depth: 0,
    });
  });

  it('a sub-lane runs from its parent to the next top lane on its side', () => {
    const lanes = [top('a', 150), top('b', 380), top('c', 600), sub('s', 'a', 700, 1)];
    expect(seg(laneSegments('across', lanes), 's')).toEqual({
      o: 'v',
      c: 700,
      from: 150,
      to: 380,
      depth: 1,
    });
  });

  it('towards smaller coordinates with side -1, and on forever with nothing in the way', () => {
    const lanes = [top('a', 150), top('b', 380), sub('up', 'b', 10, -1), sub('down', 'b', 20, 1)];
    const m = laneSegments('across', lanes);
    expect(seg(m, 'up')).toEqual({ o: 'v', c: 10, from: 380, to: 150, depth: 1 });
    expect(seg(m, 'down')).toEqual({ o: 'v', c: 20, from: 380, to: I, depth: 1 });
    expect(seg(laneSegments('across', [top('a', 0), sub('u', 'a', 5, -1)]), 'u')!.to).toBe(-I);
  });

  it('works the same way for lanes running down', () => {
    const lanes = [top('a', 100), top('b', 500), sub('s', 'a', 420, 1)];
    expect(seg(laneSegments('down', lanes), 's')).toEqual({
      o: 'h',
      c: 420,
      from: 100,
      to: 500,
      depth: 1,
    });
  });

  it('a sub-sub-lane stops at the nearest sub-lane in its way, not at top lanes', () => {
    const lanes = [
      top('a', 100),
      top('b', 500),
      sub('s1', 'a', 300, 1), // vertical at x 300, y 100 → 500
      sub('s2', 'a', 900, 1), // vertical at x 900
      sub('t', 's1', 250, 1), // horizontal at y 250, from x 300 rightwards
      sub('far', 's1', 450, -1), // horizontal at y 450, leftwards: nothing in the way
    ];
    const m = laneSegments('across', lanes);
    expect(seg(m, 't')).toEqual({ o: 'h', c: 250, from: 300, to: 900, depth: 2 });
    expect(seg(m, 'far')).toEqual({ o: 'h', c: 450, from: 300, to: -I, depth: 2 });
  });

  it('a lane only stops at lanes that cross its path', () => {
    const lanes = [
      top('a', 100),
      sub('s1', 'a', 300, 1), // vertical x 300, from y 100 down, forever
      sub('short', 'a', 600, -1), // vertical x 600, y 100 → -inf (above a)
      sub('t', 's1', 250, 1), // horizontal y 250 from x 300: 'short' is above it
    ];
    expect(seg(laneSegments('across', lanes), 't')!.to).toBe(I);
  });

  it('a sub-lane starts within its parent: its position is clamped to the parent', () => {
    const lanes = [top('a', 100), top('b', 500), sub('s1', 'a', 300, 1), sub('t', 's1', 900, 1)];
    // s1 runs y 100 → 500, so t starts at y 500 at most.
    expect(seg(laneSegments('across', lanes), 't')!.c).toBe(500);
  });

  it('ignores lanes whose parent is unknown', () => {
    expect(laneSegments('across', [sub('s', 'nope', 1, 1)]).size).toBe(0);
  });
});

describe('laneSubtree', () => {
  it('is the lane and every lane below it', () => {
    const lanes = [
      top('a', 0),
      sub('s', 'a', 1, 1),
      sub('t', 's', 1, 1),
      top('b', 9),
      sub('u', 'b', 1, 1),
    ];
    expect(laneSubtree(lanes, 'a').sort()).toEqual(['a', 's', 't']);
    expect(laneSubtree(lanes, 'u')).toEqual(['u']);
    expect(laneSubtree(lanes, 'none')).toEqual([]);
  });
});

describe('laneStop (row 6B: the hint while a sub-lane is drawn)', () => {
  it('is the lane where a sub-lane ends, or null when it runs on forever', () => {
    const segs = laneSegments('across', [top('a', 150), top('b', 380), sub('s', 'a', 900, 1)]);
    expect(laneStop(segs, 's')).toBe('b');
    const up = laneSegments('across', [top('a', 150), top('b', 380), sub('s', 'a', 900, -1)]);
    expect(laneStop(up, 's')).toBeNull();
  });

  it('is a sub-lane for a sub-sub-lane, and null for a top lane or an unknown id', () => {
    const segs = laneSegments('across', [
      top('a', 0),
      sub('s', 'a', 500, 1),
      sub('t', 'a', 100, 1),
      sub('u', 's', 200, -1),
    ]);
    expect(laneStop(segs, 'u')).toBe('t');
    expect(laneStop(segs, 'a')).toBeNull();
    expect(laneStop(segs, 'nope')).toBeNull();
  });
});
