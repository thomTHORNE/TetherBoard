import { describe, expect, it } from 'vitest';
import { fitCount } from '../../../src/util/fit';

// Gap 7 and "+N" 30 wide throughout.
const fit = (widths: number[], room: number) => fitCount(widths, 7, room, 30);

describe('fitCount: how many chips a line shows before "+N"', () => {
  it('shows all of them when they fit exactly, without room for "+N"', () => {
    expect(fit([50, 60, 70], 194)).toBe(3);
  });

  it('keeps room for "+N" as soon as one does not fit', () => {
    expect(fit([50, 60, 70], 193)).toBe(2); // 50 + 7 + 60 + 7 + 30 = 154
    expect(fit([50, 60, 70], 154)).toBe(2);
    expect(fit([50, 60, 70], 153)).toBe(1);
  });

  it('always shows the first, which the line then shrinks', () => {
    expect(fit([140, 60], 40)).toBe(1);
    expect(fit([140], 0)).toBe(1);
  });

  it('is 0 for nothing', () => {
    expect(fit([], 100)).toBe(0);
  });
});
