// Storage keys and the db collection are behaviour (CLAUDE.md → Hard
// requirements): v1's saved data lives under exactly these names.

/** localStorage: `{ boards: { <id>: <body> }, groups?: { <id>: <grouping> }, crosslinks?: { <id>: <link> } }`. */
export const LOCAL_KEY = 'tether-boards-v2';
/** localStorage: the single-board format before v2; read once for migration, never written. */
export const OLD_LOCAL_KEY = 'tether-board-v1';
/** localStorage prefix: `tether-view-v2-<boardId>` holds the saved view. */
export const VIEW_KEY = 'tether-view-v2-';
/**
 * localStorage prefix: `tether-min-v1-<boardId>` holds `{ min: [frameId], chip: [frameId] }`,
 * the frames this viewer minimized and those shown as a chip. Per browser, never in the board.
 */
export const MIN_KEY = 'tether-min-v1-';
/** localStorage: this viewer's lens, `current` or `focus`; absent means All. One for every board. */
export const LENS_KEY = 'tether-lens';
/** localStorage: this viewer's sidebar, `{ open, fold: ['links' | 'focus'] }`. One for every board. */
export const SIDE_KEY = 'tether-side';
/** localStorage: ids of the groupings this viewer folded in the boards list. */
export const GROUP_FOLD_KEY = 'tether-group-fold';
/** localStorage: id of the board opened last. */
export const LAST_KEY = 'tether-last-board';
/** localStorage prefix: `tether-seen-v1-<boardId>` holds the comments this viewer has seen. */
export const SEEN_KEY = 'tether-seen-v1-';
/** localStorage prefix: `tether-img-<key>` holds the data URL of asset `local:<key>`. */
export const IMG_KEY = 'tether-img-';
/** db collection; one document per board at `boards/<id>`. */
export const BOARDS_COLLECTION = 'boards';
/** db collection; one document per grouping of boards at `groups/<id>`. */
export const GROUPS_COLLECTION = 'groups';
/** db collection; one document per link between cards of two boards at `crosslinks/<id>`. */
export const CROSSLINKS_COLLECTION = 'crosslinks';
