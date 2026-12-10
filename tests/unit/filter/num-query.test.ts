// numQuery.
//
// v1: m = input.trim().match(/^#?(\d+)(?:\.(\d+))?$/); no match -> null;
// card = state.cards.find(c => c.num === +m[1]); none -> null;
// no m[2] -> { card, pin: null }; else pin = (card.marks || []).find(p => p.n === +m[2]);
// a pin -> { card, pin }, none -> null.
// v1 callers: renderFilterMenu (the "Enter: go to" row) and the Enter key
// (goToCard, flashPin). The result holds the very objects of state.cards.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { card, deepFreeze, genScene, runScene, type Outcome, type Scene } from './helpers';

const snap = useSnapshot();

type Hit = { card: unknown; pin: unknown } | null;

/**
 * An answer holds the very objects of the board, so the snapshot holds where
 * they sit: the card's position in the list and the pin's in the card's marks
 * (an object that is not one of them shows as -1).
 */
function record(cards: readonly unknown[], answer: Outcome, label?: string): Hit | undefined {
  if ('threw' in answer) {
    snap.add(answer, label);
    return undefined;
  }
  const hit = answer.ok as Hit;
  const marks = (hit?.card as { marks?: unknown[] } | undefined)?.marks ?? [];
  snap.add(
    {
      ok: hit && {
        card: cards.indexOf(hit.card),
        pin: hit.pin === null ? null : marks.indexOf(hit.pin),
      },
    },
    label,
  );
  return hit;
}

const pin = (n: unknown, note = '') => ({ id: 'p' + String(n), n, x: 0.5, y: 0.5, note });

const C1 = card([], { num: 1 });
const C7 = card([], {
  num: 7,
  marks: [pin(1, 'first'), pin(2, 'second'), pin(2, 'dup'), pin(0, 'zero')],
});
const C12 = card([], { num: 12 });
const C0 = card([], { num: 0, marks: [pin(3)] });
const CARDS = [C1, C7, C12, C0];

function diff(input: string, cards: readonly unknown[] = CARDS, label?: string): Hit {
  return record(
    cards,
    runScene({ cards, keys: new Set(), input }).numQuery(),
    label ?? JSON.stringify(input),
  ) as Hit;
}

describe('numQuery: the card number', () => {
  it('finds a card by "#n" and by "n"', () => {
    expect(diff('#7')?.card).toBe(C7);
    expect(diff('7')?.card).toBe(C7);
    expect(diff('#1')?.card).toBe(C1);
    expect(diff('12')?.card).toBe(C12);
  });

  it('returns { card, pin: null } for a plain number, in that key order', () => {
    const hit = diff('#7');
    expect(hit).not.toBeNull();
    expect(Object.keys(hit as object)).toEqual(['card', 'pin']);
    expect(hit?.pin).toBeNull();
  });

  it('returns the very card object from the list, not a copy', () => {
    const cards = [card([], { num: 3 }), card([], { num: 4 })];
    const hit = diff('#4', cards);
    expect(hit?.card).toBe(cards[1]);
  });

  it('reads leading zeros as the number: #007 is card 7', () => {
    expect(diff('#007')?.card).toBe(C7);
    expect(diff('007')?.card).toBe(C7);
    expect(diff('0012')?.card).toBe(C12);
  });

  it('finds card 0, written as 0, #0, 00', () => {
    expect(diff('0')?.card).toBe(C0);
    expect(diff('#0')?.card).toBe(C0);
    expect(diff('00')?.card).toBe(C0);
  });

  it('returns null when no card has that number', () => {
    expect(diff('#2')).toBeNull();
    expect(diff('99')).toBeNull();
    expect(diff('#2', [])).toBeNull();
  });

  it('takes the first card with a number the board has twice', () => {
    const a = card([], { num: 5, title: 'first' });
    const b = card([], { num: 5, title: 'second' });
    expect(diff('#5', [a, b])?.card).toBe(a);
    expect(diff('#5', [b, a])?.card).toBe(b);
  });

  it('compares numbers strictly: a card with num "7" or missing num never matches', () => {
    expect(diff('#7', [card([], { num: '7' })])).toBeNull();
    expect(
      diff('#7', [card([], {}), card([], { num: null }), card([], { num: undefined })]),
    ).toBeNull();
    expect(diff('#0', [card([], { num: false }), card([], { num: '' }), card([], {})])).toBeNull();
    expect(diff('#2', [card([], { num: 2.0 })])?.card).toBeTruthy();
    expect(diff('#2', [card([], { num: 2.5 })])).toBeNull();
    expect(diff('#1', [card([], { num: NaN })])).toBeNull();
  });

  it('loses precision above 2^53 as v1 did (unary + on the digits)', () => {
    const big = card([], { num: 9007199254740992 });
    expect(diff('9007199254740993', [big])?.card).toBe(big);
    expect(diff('99999999999999999999', [card([], { num: 1e20 })])?.card).toBeTruthy();
    expect(diff('1' + '0'.repeat(400), [card([], { num: 1 })])).toBeNull();
    expect(diff('1' + '0'.repeat(400), [card([], { num: Infinity })])?.card).toBeTruthy();
  });
});

describe('numQuery: the pin number', () => {
  it('finds a pin by "#n.m" and "n.m", returning the very pin object', () => {
    const hit = diff('#7.2');
    expect(hit?.card).toBe(C7);
    expect(hit?.pin).toBe(C7.marks && (C7.marks as unknown[])[1]);
    expect(diff('7.1')?.pin).toBe((C7.marks as unknown[])[0]);
  });

  it('takes the first pin when two have the same number', () => {
    expect((diff('#7.2')?.pin as { note: string }).note).toBe('second');
  });

  it('reads the pin number as a number: 7.02 is pin 2, 7.002 too', () => {
    expect(diff('7.02')?.pin).toBe((C7.marks as unknown[])[1]);
    expect(diff('#7.0002')?.pin).toBe((C7.marks as unknown[])[1]);
  });

  it('treats ".0" as pin 0, not as "no pin" (the digit string "0" is truthy)', () => {
    const hit = diff('#7.0');
    expect(hit?.pin).toBe((C7.marks as unknown[])[3]);
    expect(diff('#7.00')?.pin).toBe((C7.marks as unknown[])[3]);
    expect(diff('#0.0')).toBeNull();
    expect(diff('#0.3')?.pin).toBe((C0.marks as unknown[])[0]);
  });

  it('returns null, not the card, when the card exists but the pin does not', () => {
    expect(diff('#7.9')).toBeNull();
    expect(diff('#12.1')).toBeNull(); // card without marks
    expect(diff('#1.1')).toBeNull();
  });

  it('returns null when the card does not exist, whatever the pin', () => {
    expect(diff('#99.1')).toBeNull();
  });

  it('handles marks that are missing, null, empty or falsy as "no pins"', () => {
    for (const marks of [undefined, null, [], 0, '', false]) {
      expect(diff('#4.1', [card([], { num: 4, marks })])).toBeNull();
    }
    expect(diff('#4', [card([], { num: 4, marks: null })])?.card).toBeTruthy();
  });

  it('compares pin numbers strictly', () => {
    const c = card([], {
      num: 4,
      marks: [pin('2'), pin(null), pin(undefined), pin(1.5), pin(NaN)],
    });
    expect(diff('#4.2', [c])).toBeNull();
    expect(diff('#4.1', [c])).toBeNull();
  });

  it('throws when marks is truthy but has no find, or a pin is not an object', () => {
    for (const marks of ['abc', 7, true, {}, { find: 1 }]) {
      diff('#4.1', [card([], { num: 4, marks })], String(marks));
    }
    diff('#4.1', [card([], { num: 4, marks: [null] })]);
    diff('#4.1', [card([], { num: 4, marks: [undefined, pin(1)] })]);
    // A plain number query never reads the marks.
    expect(diff('#4', [card([], { num: 4, marks: 'abc' })])?.card).toBeTruthy();
  });
});

describe('numQuery: what counts as a number query', () => {
  const none = (input: string) => expect(diff(input)).toBeNull();

  it('rejects text that is not "#?digits(.digits)?"', () => {
    for (const input of [
      '',
      '#',
      '.',
      '#.',
      '#.5',
      '.5',
      '7.',
      '#7.',
      '#5.',
      '5.',
      '7.1.2',
      '#7.1.',
      '##7',
      '# 7',
      '#7 .1',
      '#7. 1',
      '7a',
      'a7',
      '#a',
      '-7',
      '+7',
      '7e0',
      '0x7',
      '1,2',
      '7/1',
      '#7#',
    ]) {
      none(input);
    }
  });

  it('rejects other digit scripts (\\d is ASCII only)', () => {
    for (const input of ['#７', '７', '٣', '#٧', '७']) none(input);
  });

  it('trims the text first: spaces, tabs, no-break space and BOM around it are fine', () => {
    expect(diff('  #7  ')?.card).toBe(C7);
    expect(diff('\t7\t')?.card).toBe(C7);
    expect(diff('\u00a07\u00a0')?.card).toBe(C7);
    expect(diff('\ufeff#7.1\ufeff')?.pin).toBe((C7.marks as unknown[])[0]);
    expect(diff(' 7.2 ')?.pin).toBe((C7.marks as unknown[])[1]);
  });

  it('does not trim inside the text', () => {
    none('7 .1');
    none('# 7');
    none('7\t.1');
  });

  it('returns null for an empty or blank box', () => {
    none('');
    none('   ');
    none('\t');
    none('\u00a0');
  });

  it('returns null for a tag-name search', () => {
    none('goal');
    none('alpha');
  });

  it('never matches more of the text than the whole of it', () => {
    none('#7 and more');
    none('see #7');
  });
});

describe('numQuery: messy cards', () => {
  it('throws for a card entry that is null or not an object, only if it is reached', () => {
    diff('#7', [null, C7]);
    diff('#7', [undefined, C7]);
    expect(diff('#7', [C7, null])?.card).toBe(C7); // the scan stops at the hit
    diff('#7', [5, C7]);
    expect(diff('#7', ['x', C7])?.card).toBe(C7); // a string has no `num`: skipped
  });

  it('visits the holes of a sparse list as undefined, like Array.find, so it throws before a later hit', () => {
    const cards: unknown[] = [];
    cards[1] = C7;
    diff('#7', cards);
  });

  it('works on frozen cards and does not change them', () => {
    const cards = deepFreeze([card([], { num: 2, marks: [pin(1)] })]);
    const before = JSON.stringify(cards);
    expect(diff('#2.1', cards)?.pin).toBe((cards[0]?.marks as unknown[])[0]);
    expect(JSON.stringify(cards)).toBe(before);
  });
});

describe('numQuery: generated boards', () => {
  it('300 seeded messy boards, on the box text and on number texts', () => {
    let cardHits = 0;
    let pinHits = 0;
    let nulls = 0;
    let throws = 0;
    const run = (scene: Scene, label: string): void => {
      const got = runScene(scene).numQuery();
      const value = record(scene.cards, got, label) as Hit;
      if ('threw' in got) throws++;
      else if (value === null) nulls++;
      else if (value.pin === null) cardHits++;
      else pinHits++;
      if (value) expect(scene.cards).toContain(value.card);
    };
    for (let seed = 1; seed <= 300; seed++) {
      const scene = genScene(seed);
      run(scene, `seed ${seed} input ${JSON.stringify(scene.input)}`);

      // The same board with each card number (and pin number) written as a query.
      for (const c of scene.cards) {
        const num = (c as { num?: unknown } | null | undefined)?.num;
        if (typeof num !== 'number' || !Number.isInteger(num) || num < 0 || num > 1e6) continue;
        for (const input of [
          `#${num}`,
          `${num}.1`,
          `#${num}.2`,
          `#${String(num).padStart(3, '0')}`,
        ]) {
          run({ ...scene, input }, `seed ${seed} input ${input}`);
        }
      }
    }
    expect(cardHits).toBeGreaterThan(100);
    expect(pinHits).toBeGreaterThan(50);
    expect(nulls).toBeGreaterThan(300);
    // Boards with a bad card or a bad marks list throw, as they did in v1.
    expect(throws).toBeGreaterThan(5);
  });
});
