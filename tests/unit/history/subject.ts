// The module under test, in one place (modules.md section 3.5).
export {
  HIST_MAX,
  snapState,
  resetHistory,
  histPush,
  commit,
  undoStep,
  redoStep,
} from '../../../src/history/history';
export type { HistoryState } from '../../../src/history/history';
