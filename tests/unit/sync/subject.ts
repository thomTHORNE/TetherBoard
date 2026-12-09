// The module under test, in one place (modules.md section 3.7). If the
// extractor splits it into several files (the section 1 tree), only this file
// changes.
export {
  classifyWriteError,
  retryDelay,
  compareBoards,
  pickInitialBoard,
  skipSnapshot,
  entryFromDoc,
  mergeSnapshot,
  remoteAction,
  parseLocalStore,
  entriesFromLocal,
} from '../../../src/sync/sync';
export type { WriteErrorAction, RemoteAction } from '../../../src/sync/sync';
