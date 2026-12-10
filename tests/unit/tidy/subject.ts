// The module under test, in one place (modules.md section 3.6). It is built
// as the single file src/tidy/tidy.ts, not split into layout.ts and undo.ts as
// the section 1 tree proposed.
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
