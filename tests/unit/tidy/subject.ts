// The module under test, in one place (modules.md section 3.6). If the
// extractor splits it into layout.ts and undo.ts (the section 1 tree), only
// this file changes.
export {
  GX,
  GY,
  GC,
  layoutBoard,
  layoutLinks,
  tidySnapshot,
  restoreTidy,
  easeOutCubic,
} from '../../../src/tidy/tidy';
export type { TidyLayout, TidyResult, TidySnapshot } from '../../../src/tidy/tidy';
