// The module under test, in one place. The functions live in the files of
// docs/architecture/modules.md §1 (src/geometry/: sides, curve, links, frames,
// view), which is how they are re-exported below. src/geometry/measure.ts
// holds only the RectOf and PinRectOf types, which the tests do not need.
export { SIDES, facing, sidePoint, nearestSide, pinAnchor } from '../../../src/geometry/sides';
export { curve } from '../../../src/geometry/curve';
export { ensureSides, linkGeom } from '../../../src/geometry/links';
export { FRAME_PAD, FRAME_TOP, frameRect, frameAt } from '../../../src/geometry/frames';
export { screenToWorld, zoomViewAt, fitViewToRects } from '../../../src/geometry/view';
