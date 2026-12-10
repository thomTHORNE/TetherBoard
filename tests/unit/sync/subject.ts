// The module under test, in one place (modules.md section 3.7). It is built
// as the single file src/sync/sync.ts, not split into several as the section 1
// tree proposed.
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
