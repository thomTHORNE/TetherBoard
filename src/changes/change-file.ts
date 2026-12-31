// Change files (docs/specs/change-files.md sections 1 and 2): telling one from
// an export, parsing it, the board's stamp, and the words and report for a
// rejection. No DOM, no state.
import { clean } from '../schema/clean';
import type { Board } from '../schema/types';
import { canon } from '../util/canon';
import { isRecord } from '../util/guards';
import { parseChange } from './changes';
import type { Change, ChangeError, ChangeOp } from './changes';

/** A file is imported by hand and previewed, so it may hold more than an inbox change. */
export const MAX_FILE_OPS = 500;
const OLD_TEXT_MAX = 120;
const REPORT_OP_MAX = 2000;

export interface ChangeFile {
  board: string;
  base: string | null;
  change: Change;
}

export function isChangeFile(v: unknown): boolean {
  return isRecord(v) && !Array.isArray(v) && v.kind === 'changes';
}

export function parseChangeFile(
  v: unknown,
  now: number,
): { ok: true; file: ChangeFile } | { ok: false; board: string | null; error: ChangeError } {
  const fail = (board: string | null, error: ChangeError) => ({
    ok: false as const,
    board,
    error,
  });
  if (!isRecord(v) || Array.isArray(v)) return fail(null, { op: -1, reason: 'not a change' });
  const { board, base } = v;
  if (typeof board !== 'string' || !board)
    return fail(null, { op: -1, reason: 'bad field: board' });
  const at = v.at === undefined ? new Date(now).toISOString() : v.at;
  const r = parseChange('', { ...v, at }, MAX_FILE_OPS);
  if (!r.ok) return fail(board, r.error);
  return {
    ok: true,
    file: { board, base: typeof base === 'string' && base ? base : null, change: r.change },
  };
}

/** 53 bits of the text in base 36: enough to tell two states of one board apart, not a signature. */
function hash(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function boardStamp(board: Board): string {
  // Cleaned twice: a first pass can leave values the second one changes (bugs.md bug 27).
  const b = clean(clean(board));
  // The app rewrites seq, frame boxes and link sides itself when it draws.
  return hash(
    canon({
      ...b,
      seq: undefined,
      frames: b.frames.map((f) => ({
        ...f,
        x: undefined,
        y: undefined,
        w: undefined,
        h: undefined,
      })),
      links: b.links.map((l) => ({ ...l, as: undefined, bs: undefined })),
    }),
  );
}

const LABELS: Record<Exclude<ChangeOp['op'], 'editText'>, string> = {
  addCard: 'add card',
  patchCard: 'change card',
  setStatus: 'set status',
  addTag: 'add tag',
  removeTag: 'remove tag',
  removeCard: 'remove card',
  addComment: 'add comment',
  editComment: 'edit comment',
  addLink: 'add link',
  patchLink: 'change link',
  removeLink: 'remove link',
  addFrame: 'add frame',
  patchFrame: 'change frame',
  removeFrame: 'remove frame',
  frameCards: 'change the cards in a frame',
  addLane: 'add lane',
  patchLane: 'change lane',
  removeLane: 'remove lane',
  renameBoard: 'rename board',
};
const UNKNOWN = 'unknown operation';

/** What an op is called in the rejection. */
export function opLabel(op: unknown): string {
  if (!isRecord(op) || typeof op.op !== 'string') return UNKNOWN;
  if (op.op === 'editText')
    return op.field === 'title' ? 'edit title' : op.field === 'desc' ? 'edit description' : UNKNOWN;
  return Object.hasOwn(LABELS, op.op) ? LABELS[op.op as keyof typeof LABELS] : UNKNOWN;
}

const REASONS: Record<string, string> = {
  'no such card': 'There is no such card on it.',
  'no such link': 'There is no such link on it.',
  'no such frame': 'There is no such frame on it.',
  'no such lane': 'There is no such lane on it.',
  'no such comment': 'There is no such comment on it.',
  'bad link ends': 'A link needs two different cards that are on it.',
  'not yours': 'An agent can’t edit your comments.',
  'lane not kept': 'The lane has no title or no valid place.',
  'comment too long': 'The comment is too long.',
  'board too large': 'It would be too large to save.',
  'bad value': 'It has a value the app can’t read.',
  'unsupported version': 'The file is in a version this app doesn’t know.',
  'bad op': 'The app doesn’t know this operation.',
};

/** The reason in words for the user. */
export function reasonText(error: ChangeError, op: unknown): string {
  const { reason } = error;
  const old = isRecord(op) && typeof op.old === 'string' ? op.old : '';
  const quoted = `“${old.length > OLD_TEXT_MAX ? old.slice(0, OLD_TEXT_MAX) + '…' : old}”`;
  if (reason === 'text not found') return `The text to replace isn’t on the card: ${quoted}`;
  const times = /^text occurs (\d+) times$/.exec(reason);
  if (times) return `The text to replace is on the card ${times[1]} times: ${quoted}`;
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason];
  const bad = /^bad field: (.*)$/.exec(reason);
  if (bad) return `“${bad[1]}” is missing or not valid.`;
  const barred = /^field not allowed: (.*)$/.exec(reason);
  if (barred) return `“${barred[1]}” can’t be changed this way.`;
  return reason;
}

/** The text Copy report copies, for the agent. `ops` is the file's raw `ops`. */
export function rejectReport(
  board: { id: string | null; name: string | null },
  error: ChangeError,
  ops: unknown,
): string {
  const lines = ['TetherBoard did not apply the change file. Nothing was changed.'];
  if (board.id !== null)
    lines.push('Board: ' + (board.name === null ? board.id : `${board.name} (${board.id})`));
  if (error.op < 0)
    lines.push(`The file: ${error.reason}`, 'Fix this and send the whole file again.');
  else {
    const list: readonly unknown[] = Array.isArray(ops) ? ops : [];
    lines.push(
      `Operation ${error.op + 1} of ${list.length} (ops[${error.op}]): ${error.reason}`,
      String(JSON.stringify(list[error.op])).slice(0, REPORT_OP_MAX),
      'No operation of the file was applied. Fix this one and send the whole file again.',
    );
  }
  return lines.join('\n');
}
