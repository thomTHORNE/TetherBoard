// Export of every board or the open one, import, and the message line
// under those buttons (docs/architecture/modules.md section 5.15). The image
// half (collecting and re-storing images, "Clean up images") stays in images.
import type { CrosslinkEntry, ExportedBoard, ExportFile, GroupEntry } from '../../schema/types';
import { clean } from '../../schema/clean';
import { cleanCrosslink } from '../../schema/crosslink';
import { cleanGroup } from '../../schema/group';
import { linkKey } from '../../crosslinks/crosslinks';
import { visibleGroups } from '../../groups/groups';
import { bodyOf, nameOf } from '../../schema/body';
import { lockedNow, openSheet, sortedBoards, store } from '../../store/store';
import { lockOf } from '../../lock/lock';
import { collectImages, importImages } from '../images/images';
import { openBoard, renderBoardUI } from '../boards/boards';
import { agentFile, isAgentFile } from '../../changes/agent-file';
import { isChangeFile } from '../../changes/change-file';
import { openChangeFile } from '../change-file/change-file';
import { changeCrosslink } from '../persistence/crosslinks';
import { changeGroup } from '../persistence/groups';
import { handleWriteError, writeBoard } from '../persistence/persistence';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { isRecord } from '../../util/guards';
import { plural } from '../../util/text';

// Files bigger than this can't be a Tether export.
const MAX_IMPORT_BYTES = 96 * 1024 * 1024;
// An id an imported board may keep (if no board has it yet).
const IMPORT_ID = /^[A-Za-z0-9_-]{1,64}$/;

// v1 looked #io-msg up once at load; the markup is static, so looking it up
// once on first use finds the same element.
let ioMsgEl: HTMLElement | null = null;

function ioMsg(): HTMLElement {
  ioMsgEl ??= query('#io-msg', HTMLElement);
  return ioMsgEl;
}

/** Shows `text` in the export/import message line; `kind` 'error' styles it as an error. */
export function ioNote(text: string, kind?: 'error'): void {
  const el = ioMsg();
  el.textContent = text;
  el.dataset.kind = kind || '';
}

/**
 * Every board in board-list order, as it goes into an export: the open board
 * from the live state, the others from their stored bodies, each through clean().
 */
export function snapshotAll(): ExportedBoard[] {
  return sortedBoards().map((b) => {
    const open = b.id === store.currentId;
    const out: ExportedBoard = open
      ? { id: b.id, name: store.meta.name, createdAt: store.meta.createdAt, ...clean(store.state) }
      : { id: b.id, name: b.name, createdAt: b.createdAt, ...clean(b.data || {}) };
    // Last, as in a saved body.
    if (open ? lockedNow() : lockOf(b.data)) out.lock = true;
    return out;
  });
}

/** The groupings that hold among the exported boards. */
function exportedGroups(list: readonly ExportedBoard[]): GroupEntry[] {
  const ids = new Set(list.map((b) => b.id));
  return visibleGroups(store.groups, (id) => ids.has(id)).filter((g) => g.sheets.length);
}

/** The links between the exported boards, without those whose two cards are both gone. */
function exportedCrosslinks(list: readonly ExportedBoard[]): CrosslinkEntry[] {
  const cards = new Map(list.map((b) => [b.id, new Set(b.cards.map((c) => c.id))]));
  return [...store.crosslinks.values()].filter(({ a, b }) => {
    const [onA, onB] = [cards.get(a.board), cards.get(b.board)];
    return onA && onB && (onA.has(a.card) || onB.has(b.card));
  });
}

/** An export file of `list`, and the number of images it had to leave out. */
async function exportText(
  list: ExportedBoard[],
  groups: GroupEntry[],
  crosslinks: CrosslinkEntry[],
): Promise<{ payload: string; missing: number }> {
  const { images, missing } = await collectImages(list);
  // Key order (app, format, exportedAt, boards, groups, crosslinks, images) is part of the file format.
  const body: ExportFile = {
    app: 'tether-board',
    format: 1,
    exportedAt: new Date().toISOString(),
    boards: list,
  };
  if (groups.length) body.groups = groups;
  if (crosslinks.length) body.crosslinks = crosslinks;
  if (Object.keys(images).length) body.images = images;
  return { payload: JSON.stringify(body, null, 2), missing };
}

function noteMissing(missing: number): void {
  if (missing)
    setTimeout(
      () => ioNote(plural(missing, 'image', 'images') + ' couldn\u2019t be included.', 'error'),
      2500,
    );
}

/** Hands the file to the viewer and says `done`, or why it couldn't. */
async function saveFile(filename: string, payload: string, done: string): Promise<void> {
  if (store.downloadsCap) {
    try {
      await store.downloadsCap.save({ filename, data: payload });
      ioNote(done);
    } catch (err) {
      const code: unknown = err && (err as { code?: unknown }).code;
      if (code === 'declined') ioNote('Export cancelled.');
      else if (code === 'rate_limited')
        ioNote('Another save is open. Try again in a moment.', 'error');
      else
        ioNote(
          'Export isn\u2019t available in this view. Open the board in a browser to export.',
          'error',
        );
    }
    return;
  }
  // Inside Claude without the downloads capability a download link does nothing.
  if (window.claude && typeof window.claude.use === 'function') {
    ioNote('Export isn\u2019t available in this view.', 'error');
    return;
  }
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  ioNote(done);
}

/** The date is UTC, like exportedAt. */
const dated = (name: string): string => `${name}-${new Date().toISOString().slice(0, 10)}.json`;

async function exportBoards(): Promise<void> {
  const list = snapshotAll();
  ioNote('Preparing export\u2026');
  const { payload, missing } = await exportText(
    list,
    exportedGroups(list),
    exportedCrosslinks(list),
  );
  noteMissing(missing);
  const filename = dated('tether-boards');
  const n = plural(list.length, 'board', 'boards');
  await saveFile(filename, payload, 'Exported ' + n + ' to ' + filename + '.');
}

/** The open board as the user knows it: a sheet by its sheet name. */
const openName = (): string => openSheet()?.name ?? store.meta.name;

/** A name as part of a file name: letters and digits every system takes. */
function fileName(name: string): string {
  const ascii = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const words = ascii.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return 'tether-' + (words.join('-').slice(0, 40).replace(/-$/, '') || 'board');
}

/** The open board as an export file of one, which import adds as a board of its own. */
async function exportOpen(): Promise<void> {
  const list = snapshotAll().filter((b) => b.id === store.currentId);
  if (!list.length) return;
  // The board can be switched while its pictures are fetched.
  const name = openName();
  ioNote('Preparing export\u2026');
  const { payload, missing } = await exportText(list, [], []);
  noteMissing(missing);
  const filename = dated(fileName(name));
  await saveFile(filename, payload, 'Exported ' + name + ' to ' + filename + '.');
}

async function exportForAgent(): Promise<void> {
  const id = store.currentId;
  if (!id) return;
  const name = openName();
  const file = agentFile(id, store.meta, store.state, openSheet(), Date.now());
  await saveFile(
    dated(fileName(name) + '-for-agent'),
    JSON.stringify(file, null, 2),
    `Exported ${name} for an agent. It has no pictures, so it isn\u2019t a backup.`,
  );
}

/** Names the open board above its export buttons, which are there only with one open. */
export function renderExportOpen(): void {
  query('#io-open', HTMLElement).hidden = !store.currentId;
  query('#io-open-name', HTMLElement).textContent =
    (openSheet() ? 'This sheet: ' : 'This board: ') + openName();
}

/** An export file as far as import checks it. */
interface ImportFile {
  app: 'tether-board';
  boards: unknown[];
  groups?: unknown;
  crosslinks?: unknown;
  images?: unknown;
}

function isImportFile(v: unknown): v is ImportFile {
  // JSON.parse yields no functions, so a non-object truthy value (v1 read
  // `.app` off it) never has these fields either.
  return isRecord(v) && v.app === 'tether-board' && Array.isArray(v.boards);
}

/**
 * Groups the imported boards as they were in the file; `ids` maps the file's
 * board ids to the imported ones. Every grouping is a new one, so an existing
 * one never changes, and a board one already lists (it was deleted, and this
 * import brings it back) is left to it. Returns false if a grouping could not be written.
 */
async function importGroups(src: unknown, ids: ReadonlyMap<string, string>): Promise<boolean> {
  if (!Array.isArray(src)) return true;
  const names = new Set([...store.groups.values()].map((g) => g.name));
  const listed = new Set([...store.groups.values()].flatMap((g) => g.sheets.map((s) => s.id)));
  const at = Date.now();
  let i = 0;
  for (const raw of src as unknown[]) {
    const g = cleanGroup(raw);
    const sheets = g.sheets.flatMap((s) => {
      const id = ids.get(s.id);
      return id === undefined || listed.has(id) ? [] : [{ id, name: s.name }];
    });
    if (!sheets.length) continue;
    const suffix = ' (imported)';
    const name = names.has(g.name) ? g.name.slice(0, 80 - suffix.length) + suffix : g.name;
    names.add(name);
    // + i keeps file order, so a board two groupings claim stays with the same one.
    const createdAt = at + i++;
    try {
      await changeGroup(uid(), () => ({ name, createdAt, sheets }));
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Adds the file's links between boards that were both imported; `ids` as for
 * groupings. Each is a new one, except that a link which already joins the
 * same cards in the same way (its boards were deleted, and this import brings
 * them back) isn't added twice. Returns false if one could not be written.
 */
async function importCrosslinks(src: unknown, ids: ReadonlyMap<string, string>): Promise<boolean> {
  if (!Array.isArray(src)) return true;
  const there = new Set([...store.crosslinks.values()].map(linkKey));
  for (const raw of src as unknown[]) {
    const link = cleanCrosslink(raw);
    const a = link && ids.get(link.a.board);
    const b = link && ids.get(link.b.board);
    if (!a || !b) continue;
    const doc = { ...link, a: { ...link.a, board: a }, b: { ...link.b, board: b } };
    if (there.has(linkKey(doc))) continue;
    try {
      await changeCrosslink(uid(), () => doc);
    } catch {
      return false;
    }
  }
  return true;
}

async function importBoards(input: HTMLInputElement): Promise<void> {
  const file = input.files && input.files[0];
  // Cleared first, so choosing the same file again fires change again.
  input.value = '';
  if (!file || store.readOnly) return;
  if (file.size > MAX_IMPORT_BYTES) {
    ioNote('That file is too large to be a Tether export.', 'error');
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    ioNote('That file isn\u2019t valid JSON.', 'error');
    return;
  }
  // Changes for one board, not boards to add: previewed in the panel, not told here.
  if (isChangeFile(parsed)) return openChangeFile(parsed);
  if (isAgentFile(parsed)) {
    ioNote(
      'This is the export for an agent. Import the change file the agent answers with.',
      'error',
    );
    return;
  }
  if (!isImportFile(parsed) || !parsed.boards.length) {
    ioNote('No Tether boards found in that file.', 'error');
    return;
  }
  const incoming = parsed.boards;
  if (parsed.images) {
    ioNote('Importing images\u2026');
    const imgMap = await importImages(parsed.images);
    // Rewrites the parsed boards in place to the newly stored asset ids. The
    // checks match v1's truthiness tests: JSON values that aren't objects have
    // no `cards`, `image` or `asset`, and every map key is a string.
    incoming.forEach((src) => {
      if (isRecord(src) && Array.isArray(src.cards))
        src.cards.forEach((c: unknown) => {
          if (!isRecord(c) || !isRecord(c.image)) return;
          const asset = c.image.asset;
          if (typeof asset === 'string' && imgMap.has(asset)) c.image.asset = imgMap.get(asset);
        });
    });
  }
  const names = new Set([...store.boards.values()].map((b) => b.name));
  const created: string[] = [];
  const ids = new Map<string, string>();
  ioNote('Importing ' + plural(incoming.length, 'board', 'boards') + '\u2026');
  for (let i = 0; i < incoming.length; i++) {
    const src: unknown = incoming[i] || {};
    // src is never null or undefined here, so reading a field can't throw.
    const srcId: unknown = (src as { id?: unknown }).id;
    const keepId = typeof srcId === 'string' && IMPORT_ID.test(srcId) && !store.boards.has(srcId);
    const id = keepId ? srcId : uid();
    let name = nameOf(src);
    // v1-quirk: the cut to 80 comes after the suffix, so it can leave a broken
    // suffix (' (imp') or give the taken name again; a non-record entry becomes
    // "Untitled board" (bugs.md bug 42).
    if (names.has(name)) name = (name + ' (imported)').slice(0, 80);
    names.add(name);
    // + i keeps the imported boards in file order in the board list.
    const createdAt = Date.now() + i;
    const json = bodyOf(name, createdAt, src);
    store.boards.set(id, { id, name, createdAt, data: JSON.parse(json) as unknown, unsaved: true });
    // One write at a time; the first failure stops the import.
    try {
      await writeBoard(id, json);
      created.push(id);
      if (typeof srcId === 'string' && !ids.has(srcId)) ids.set(srcId, id);
    } catch (err) {
      store.boards.delete(id);
      // v1-quirk: the retry is a no-op, so for an error that isn't read-only
      // or too-large the status says "Not saved, retrying" but nothing retries.
      handleWriteError(err, () => {});
      ioNote('Import stopped after ' + plural(created.length, 'board', 'boards') + '.', 'error');
      renderBoardUI();
      return;
    }
  }
  const imported = 'Imported ' + plural(created.length, 'board', 'boards');
  const lost: string[] = [];
  if (!(await importGroups(parsed.groups, ids))) lost.push('how they were grouped');
  if (!(await importCrosslinks(parsed.crosslinks, ids))) lost.push('the links between them');
  if (lost.length) ioNote(imported + ', but not ' + lost.join(' or ') + '.', 'error');
  else ioNote(imported + '.');
  renderBoardUI();
  if (created[0]) {
    await openBoard(created[0]);
  }
}

/** Registers the export buttons and the import file picker (v1's export/import section). */
export function initIo(): void {
  query('#export-boards', HTMLElement).addEventListener('click', () => void exportBoards());
  query('#export-agent', HTMLElement).addEventListener('click', () => void exportForAgent());
  query('#export-open', HTMLElement).addEventListener('click', () => void exportOpen());
  const input = query('#import-file', HTMLInputElement);
  input.addEventListener('change', () => void importBoards(input));
}
