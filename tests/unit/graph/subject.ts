// The module under test, in one place. modules.md §3.3 gives one file for
// both functions (src/graph/graph.ts); §1 proposes lineage.ts and ends.ts. If
// the extractor splits them, only this file changes.
export { lineageLinks, sameEnds } from '../../../src/graph/graph';
