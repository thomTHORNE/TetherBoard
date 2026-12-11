// Card and frame status: the pure helpers (docs/specs/status.md section 2).
import { describe, expect, it } from 'vitest';
import {
  STATUSES,
  cardStatus,
  frameStatus,
  setCardStatus,
  setFrameStatus,
  statusLabel,
} from '../../../src/status/status';
import type { Status } from '../../../src/status/status';
import type { Card, Frame } from '../../../src/schema/types';

const card = (extra: Record<string, unknown> = {}): Card =>
  ({
    id: 'a',
    x: 1,
    y: 2,
    title: 'T',
    desc: 'D',
    done: false,
    tags: [],
    num: 1,
    ...extra,
  }) as Card;
const frame = (extra: Record<string, unknown> = {}): Frame =>
  ({ id: 'f', title: 'F', x: 0, y: 0, w: 320, h: 180, cards: ['a'], ...extra }) as Frame;

const JUNK: unknown[] = [
  'active',
  'done',
  'FOCUS',
  'Dropped',
  '',
  'bogus',
  5,
  0,
  null,
  true,
  {},
  ['focus'],
];

describe('STATUSES and statusLabel', () => {
  it('lists the statuses in menu and key order', () => {
    expect([...STATUSES]).toEqual(['focus', 'active', 'done', 'dropped']);
  });

  it('labels each status', () => {
    expect(STATUSES.map(statusLabel)).toEqual(['Focus', 'Active', 'Done', 'Dropped']);
  });
});

describe('cardStatus', () => {
  it('is active for an open card with no status, done for a done one', () => {
    expect(cardStatus({ done: false })).toBe('active');
    expect(cardStatus({ done: true })).toBe('done');
  });

  it('reads a stored focus or dropped', () => {
    expect(cardStatus({ done: false, status: 'focus' })).toBe('focus');
    expect(cardStatus({ done: false, status: 'dropped' })).toBe('dropped');
  });

  it('resolves done together with a status by precedence: dropped > done > focus > active', () => {
    expect(cardStatus({ done: true, status: 'dropped' })).toBe('dropped');
    expect(cardStatus({ done: true, status: 'focus' })).toBe('done');
    expect(cardStatus({ done: false, status: 'focus' })).toBe('focus');
    expect(cardStatus({ done: false })).toBe('active');
  });

  it('ignores a status that is not focus or dropped', () => {
    for (const status of JUNK) {
      expect(cardStatus({ done: false, status }), String(status)).toBe('active');
      expect(cardStatus({ done: true, status }), String(status)).toBe('done');
    }
  });

  it('ignores an explicit undefined status', () => {
    expect(cardStatus({ done: false, status: undefined })).toBe('active');
  });
});

describe('setCardStatus', () => {
  it('focus and dropped set the status and clear done', () => {
    for (const s of ['focus', 'dropped'] as const) {
      const c = card({ done: true });
      expect(setCardStatus(c, s)).toBeUndefined();
      expect(c.done).toBe(false);
      expect((c as { status?: unknown }).status).toBe(s);
      expect(cardStatus(c)).toBe(s);
    }
  });

  it('done sets done and removes the status key', () => {
    const c = card({ status: 'focus' });
    setCardStatus(c, 'done');
    expect(c.done).toBe(true);
    expect('status' in c).toBe(false);
    expect(cardStatus(c)).toBe('done');
  });

  it('active clears done and removes the status key', () => {
    const c = card({ done: true, status: 'dropped' });
    setCardStatus(c, 'active');
    expect(c.done).toBe(false);
    expect('status' in c).toBe(false);
    expect(cardStatus(c)).toBe('active');
  });

  it('removes the key rather than storing undefined, so the saved text has no status', () => {
    for (const s of ['active', 'done'] as const) {
      const c = card({ status: 'focus' });
      setCardStatus(c, s);
      expect('status' in c).toBe(false);
      expect(Object.keys(c)).not.toContain('status');
      expect(JSON.stringify(c)).not.toContain('status');
    }
  });

  it('also removes a junk stored status', () => {
    const c = card({ status: 'bogus' });
    setCardStatus(c, 'active');
    expect('status' in c).toBe(false);
  });

  it('is exclusive from every status to every status', () => {
    for (const from of STATUSES)
      for (const to of STATUSES) {
        const c = card();
        setCardStatus(c, from);
        setCardStatus(c, to);
        expect(cardStatus(c), `${from} -> ${to}`).toBe(to);
        expect(c.done, `${from} -> ${to}`).toBe(to === 'done');
        const stored = (c as { status?: unknown }).status;
        if (to === 'focus' || to === 'dropped') expect(stored).toBe(to);
        else expect('status' in c).toBe(false);
      }
  });

  it('is idempotent and touches no other field', () => {
    const c = card({ w: 200, status: 'focus' });
    setCardStatus(c, 'focus');
    const once = JSON.stringify(c);
    setCardStatus(c, 'focus');
    expect(JSON.stringify(c)).toBe(once);
    setCardStatus(c, 'active');
    expect(JSON.stringify(c)).toBe(JSON.stringify(card({ w: 200 })));
  });
});

describe('frameStatus', () => {
  it('is active unless a valid status is stored', () => {
    expect(frameStatus({})).toBe('active');
    expect(frameStatus({ status: undefined })).toBe('active');
  });

  it('reads focus, done and dropped', () => {
    for (const s of ['focus', 'done', 'dropped'] as const)
      expect(frameStatus({ status: s })).toBe(s);
  });

  it('ignores any other value, "active" included', () => {
    for (const status of JUNK.filter((v) => v !== 'done'))
      expect(frameStatus({ status }), String(status)).toBe('active');
  });
});

describe('setFrameStatus', () => {
  it('stores focus, done and dropped', () => {
    for (const s of ['focus', 'done', 'dropped'] as const) {
      const fr = frame();
      expect(setFrameStatus(fr, s)).toBeUndefined();
      expect((fr as { status?: unknown }).status).toBe(s);
      expect(frameStatus(fr)).toBe(s);
    }
  });

  it('active removes the key rather than storing undefined', () => {
    const fr = frame({ status: 'done' });
    setFrameStatus(fr, 'active');
    expect('status' in fr).toBe(false);
    expect(JSON.stringify(fr)).toBe(JSON.stringify(frame()));
    expect(frameStatus(fr)).toBe('active');
  });

  it('round-trips every pair of statuses', () => {
    for (const from of STATUSES)
      for (const to of STATUSES) {
        const fr = frame();
        setFrameStatus(fr, from);
        setFrameStatus(fr, to);
        expect(frameStatus(fr), `${from} -> ${to}`).toBe(to);
        expect('status' in fr, `${from} -> ${to}`).toBe(to !== 'active');
      }
  });

  it('leaves the cards and geometry alone', () => {
    const fr = frame();
    setFrameStatus(fr, 'dropped');
    expect({ ...fr, status: undefined }).toEqual({ ...frame(), status: undefined });
  });
});

describe('Status type', () => {
  it('has exactly the four values', () => {
    const all: Status[] = ['focus', 'active', 'done', 'dropped'];
    expect(all).toEqual([...STATUSES]);
  });
});
