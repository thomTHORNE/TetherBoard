// The export of one board for an agent (docs/board-format.md section 10b).
import { describe, expect, it } from 'vitest';
import { agentFile, isAgentFile } from '../../../src/changes/agent-file';
import { boardStamp, isChangeFile, parseChangeFile } from '../../../src/changes/change-file';
import { applyChange } from '../../../src/changes/changes';
import { clean } from '../../../src/schema/clean';
import { deepFreeze } from '../schema/helpers';
import { META, board } from './fixtures';

const NOW = Date.UTC(2026, 11, 29, 10);
const make = (b = board(), sheet: { name: string; board: string } | null = null) =>
  agentFile('b1', META, deepFreeze(b), sheet, NOW);

/** Holds everything the example operations name. */
const EXAMPLE = clean({
  seq: 3,
  cards: [1, 2, 3].map((n) => ({
    id: `card-${n}`,
    num: n,
    x: n * 300,
    y: 0,
    title: `Card ${n}`,
    desc: 'some old words here',
    tags: [{ id: 't', prop: 'custom', label: 'draft', color: '#387dc9' }],
    comments: [{ id: 'comment-1', by: 'contributor', at: 1000, text: 'Why?' }],
  })),
  links: [{ id: 'link-1', a: 'card-1', b: 'card-2', dir: 'forward' }],
  frames: [{ id: 'frame-1', title: 'Frame', x: 0, y: 0, w: 320, h: 180, cards: ['card-1'] }],
  laneDir: 'across',
  lanes: [{ id: 'lane-1', title: 'Lane', at: 100 }],
});

describe('agentFile', () => {
  it('holds the board under its id and name, and says how to answer', () => {
    const b = board();
    const f = make(b);
    expect(f).toMatchObject({ app: 'tether-board', kind: 'for-agent', v: 1 });
    expect(f.exportedAt).toBe('2026-12-29T10:00:00.000Z');
    expect(f.board).toEqual({ id: 'b1', name: 'Plan', ...b });
    expect(f.instructions.answer).toEqual({
      app: 'tether-board',
      kind: 'changes',
      v: 1,
      board: 'b1',
      base: boardStamp(b),
      note: '',
      ops: [],
    });
  });

  it('names the sheet and its board only when the board is a sheet', () => {
    expect(make(board(), { name: 'Architecture', board: 'Auburn' }).board).toMatchObject({
      name: 'Plan',
      sheet: 'Architecture',
      sheetOf: 'Auburn',
    });
    expect(make().board).not.toHaveProperty('sheet');
  });

  it('keeps an image card’s reference and holds no picture data', () => {
    const image = { asset: 'asset-1', w: 800, h: 600 };
    const f = make(board({ cards: [{ id: 'c1', num: 1, x: 0, y: 0, title: 'Pic', image }] }));
    expect(f.board.cards[0].image).toEqual(image);
    expect(JSON.stringify(f)).not.toContain('data:image');
  });

  it('is told apart from a change file and an export of boards', () => {
    expect(isAgentFile(make())).toBe(true);
    expect(isChangeFile(make())).toBe(false);
    for (const v of [null, [], 'for-agent', { boards: [] }, { kind: 'changes' }])
      expect(isAgentFile(v)).toBe(false);
  });
});

describe('the example operations', () => {
  const { answer, operations } = make().instructions;

  it('show each of the 20 operations once', () => {
    expect(new Set(operations.map((o) => o.op.op)).size).toBe(20);
    expect(operations).toHaveLength(20);
  });

  it.each(operations.map((o) => [o.op.op, o.op] as const))(
    '%s fits and does something',
    (_, op) => {
      const parsed = parseChangeFile(JSON.parse(JSON.stringify({ ...answer, ops: [op] })), NOW);
      if (!parsed.ok) throw new Error(parsed.error.reason);
      expect(applyChange(EXAMPLE, META, parsed.file.change)).toMatchObject({
        ok: true,
        noop: false,
      });
    },
  );
});
