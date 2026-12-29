// Which screen the review of a change file shows and everything on it, worked
// out from the file and the boards as they are now
// (docs/specs/change-files.md section 3). Plain data: two screens that read the
// same are equal, which is how Apply knows the board changed under the preview.
import { boardStamp, opLabel, reasonText, rejectReport } from '../../changes/change-file';
import type { parseChangeFile } from '../../changes/change-file';
import { applyChange } from '../../changes/changes';
import type { ChangeError } from '../../changes/changes';
import { diffBoards, diffCount } from '../../changes/diff';
import type { BoardDiff, DiffLine, DiffRow } from '../../changes/diff';
import { clean } from '../../schema/clean';
import type { Board, BoardMeta, Card } from '../../schema/types';
import { groupOf, lockedNow, store } from '../../store/store';
import { isRecord } from '../../util/guards';
import { plural } from '../../util/text';

export type State = 'rejected' | 'missing' | 'other' | 'locked' | 'nothing' | 'preview';
export type Kind = 'added' | 'changed' | 'removed';
export type RowIcon = Kind;
export type Line = DiffLine | { reason: string };

/** Text of a box; `b` is set in bold. */
export type Part = string | { b: string };

export interface ScreenRow {
  /** Which section of the preview it is in; absent on the rejected screen. */
  kind?: Kind;
  icon?: RowIcon;
  num?: number;
  title?: string;
  lines: Line[];
}

export interface Screen {
  state: State;
  title: string;
  count: string;
  note: string;
  warn: string;
  box: { tone: 'plain' | 'warn' | 'danger'; parts: Part[] } | null;
  sections: { head: string; rows: ScreenRow[] }[];
  foot: string;
  cancel: 'Cancel' | 'Close';
  ok: { act: 'apply' | 'open' | 'copy'; label: string } | null;
  /** The board `Open…` opens. */
  target: string;
  /** What `Copy report` copies. */
  report: string;
}

export interface Built {
  screen: Screen;
  /** What Apply puts in place of the open board, on the preview only. */
  result: { board: Board; meta: BoardMeta; count: number; undoable: boolean } | null;
}

export interface Import {
  parsed: ReturnType<typeof parseChangeFile>;
  /** The file's `ops` as written, for the rejection and its report. */
  ops: unknown;
}

const NO_FILE = 'Import a change file';

const blank = (state: State, title: string): Screen => ({
  state,
  title,
  count: '',
  note: '',
  warn: '',
  box: null,
  sections: [],
  foot: '',
  cancel: 'Close',
  ok: null,
  target: '',
  report: '',
});

const sheetOf = (id: string) => groupOf(id)?.sheets.find((s) => s.id === id);

const boardName = (id: string): string =>
  id === store.currentId ? store.meta.name : (store.boards.get(id)?.name ?? '');

/** A sheet by its sheet name, with its grouping's when that is not the open board's; a board by its own. */
function nameFor(id: string): string {
  const sheet = sheetOf(id);
  if (!sheet) return boardName(id);
  const group = groupOf(id);
  return group && groupOf(store.currentId)?.id !== group.id
    ? `${sheet.name} in ${group.name}`
    : sheet.name;
}

const wordFor = (id: string): 'sheet' | 'board' => (sheetOf(id) ? 'sheet' : 'board');

/** The card an op is about, if it is among `cards`. */
function cardOfOp(op: unknown, cards: readonly Card[]): Card | undefined {
  if (!isRecord(op)) return undefined;
  const named =
    op.op === 'patchCard' || op.op === 'setStatus' || op.op === 'removeCard'
      ? op.id
      : op.op === 'addCard'
        ? isRecord(op.card) && op.card.id
        : op.card;
  return cards.find((c) => c.id === named);
}

/** `id`: the board the file is for, null when the file doesn't say. */
function rejected(file: Import, id: string | null, error: ChangeError, parses: boolean): Screen {
  const known = id !== null && store.boards.has(id) ? id : null;
  const s = blank('rejected', known ? 'Changes for ' + nameFor(known) : NO_FILE);
  const ops: readonly unknown[] = Array.isArray(file.ops) ? file.ops : [];
  // Only of a file that parsed: one that didn't may hold no list of changes at all.
  if (parses) s.count = plural(ops.length, 'change', 'changes');
  const word = known ? wordFor(known) : 'board';
  const why =
    error.op < 0
      ? 'This file can’t be used.'
      : ops.length === 1
        ? `The change doesn’t fit this ${word}, so it wasn’t applied.`
        : `One of the ${ops.length} changes doesn’t fit this ${word}, so none was applied.`;
  s.box = { tone: 'danger', parts: [{ b: 'Nothing was changed.' }, ' ' + why] };
  const op = ops[error.op];
  const reason: Line = { reason: reasonText(error, op) };
  if (error.op < 0) s.sections = [{ head: '', rows: [{ lines: [reason] }] }];
  else {
    const cards = !known
      ? []
      : known === store.currentId
        ? store.state.cards
        : clean(store.boards.get(known)?.data).cards;
    const card = cardOfOp(op, cards);
    const label = opLabel(op);
    const row: ScreenRow = {
      icon: 'changed',
      num: card?.num,
      title: card
        ? card.title.trim() || 'Untitled card'
        : label.charAt(0).toUpperCase() + label.slice(1),
      lines: [{ text: `Change ${error.op + 1} of ${ops.length}, ${label}` }, reason],
    };
    s.sections = [{ head: '', rows: [row] }];
  }
  s.foot = 'Paste the report to the agent to get a corrected file.';
  s.ok = { act: 'copy', label: 'Copy report' };
  s.report = rejectReport({ id, name: known ? nameFor(known) : null }, error, file.ops);
  return s;
}

function footFor(d: BoardDiff): string {
  if (!d.undoable) return 'Undo doesn’t take this back.';
  const { comments, name } = d.kept;
  const kept = [
    comments ? (comments === 1 ? 'the comment' : 'the comments') : '',
    name ? 'the name' : '',
  ].filter(Boolean);
  return kept.length
    ? `Undo takes it all back, except ${kept.join(' and ')}.`
    : 'Undo takes it all back.';
}

function sections(d: BoardDiff, sheet: boolean): Screen['sections'] {
  const rows = (kind: Kind, list: readonly DiffRow[]): ScreenRow[] =>
    list.map((r) => ({ kind, icon: kind, ...r }));
  const changed = rows('changed', d.changed);
  // The board's name is the first changed row. A sheet goes by its sheet name, which stays.
  if (sheet && d.kept.name)
    changed[0].lines = [...changed[0].lines, { text: 'The sheet keeps its own name.' }];
  return [
    { head: 'Added', rows: rows('added', d.added) },
    { head: 'Changed', rows: changed },
    { head: 'Removed', rows: rows('removed', d.removed) },
  ].filter((s) => s.rows.length);
}

export function buildScreen(file: Import): Built {
  const only = (screen: Screen): Built => ({ screen, result: null });
  const { parsed } = file;
  if (!parsed.ok) return only(rejected(file, parsed.board, parsed.error, false));
  const { board: id, base, change } = parsed.file;

  if (!store.boards.has(id)) {
    const s = blank('missing', NO_FILE);
    s.box = { tone: 'plain', parts: ['This change file is for a board that isn’t here.'] };
    s.foot = 'Nothing was changed.';
    return only(s);
  }
  const word = wordFor(id);
  if (id !== store.currentId) {
    const s = blank('other', NO_FILE);
    const open = store.currentId;
    s.box = {
      tone: 'plain',
      parts: [
        `This change file is for the ${word} `,
        { b: nameFor(id) },
        '.',
        ...(open ? [' You have ', { b: nameFor(open) }, ' open.'] : []),
      ],
    };
    s.foot = 'You see the changes before anything is applied.';
    s.cancel = 'Cancel';
    s.ok = { act: 'open', label: 'Open ' + nameFor(id) };
    s.target = id;
    return only(s);
  }
  const title = 'Changes for ' + nameFor(id);
  if (lockedNow()) {
    const s = blank('locked', title);
    s.box = {
      tone: 'warn',
      parts: [
        { b: `${nameFor(id)} is locked for everyone.` },
        ' Switch it to Edit, then import the file again.',
      ],
    };
    s.foot = 'Nothing was changed.';
    return only(s);
  }

  let r: ReturnType<typeof applyChange>;
  try {
    r = applyChange(store.state, store.meta, change);
  } catch {
    // clean() can't turn every JSON object into text (bugs.md bug 72): say so, or the import would just do nothing.
    r = { ok: false, error: { op: -1, reason: 'bad value' } };
  }
  if (!r.ok) return only(rejected(file, id, r.error, true));
  // Cleaned twice, as applyChange compares.
  const diff = diffBoards(clean(clean(store.state)), r.board, {
    before: store.meta.name,
    after: r.meta.name,
  });
  const count = diffCount(diff);
  if (r.noop || !count) {
    const s = blank('nothing', title);
    s.box = { tone: 'plain', parts: [`Everything in this file is already on the ${word}.`] };
    s.foot = 'Nothing to change.';
    return only(s);
  }

  const s = blank('preview', title);
  s.count = (['added', 'changed', 'removed'] as const)
    .filter((k) => diff[k].length)
    .map((k) => `${diff[k].length} ${k}`)
    .join(' · ');
  s.note = change.note;
  if (base !== null && base !== boardStamp(store.state))
    s.warn = `This ${word} changed after it was exported for the agent. Check the old text below before you apply.`;
  s.sections = sections(diff, !!sheetOf(id));
  s.foot = footFor(diff);
  s.cancel = 'Cancel';
  s.ok = { act: 'apply', label: 'Apply ' + plural(count, 'change', 'changes') };
  return {
    screen: s,
    result: { board: r.board, meta: r.meta, count, undoable: diff.undoable },
  };
}
