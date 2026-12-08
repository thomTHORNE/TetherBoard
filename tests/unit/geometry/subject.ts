// The module under test, in one place. File names follow the layout in
// docs/architecture/modules.md §1 (geometry/: sides, curve, links, frames,
// view); §3.2 does not say which function lives in which file, so this is the
// most literal reading. If the extractor splits them differently, only this
// file changes.
export { SIDES, facing, sidePoint, nearestSide, pinAnchor } from '../../../src/geometry/sides';
export { curve } from '../../../src/geometry/curve';
export { ensureSides, linkGeom } from '../../../src/geometry/links';
export { FRAME_PAD, FRAME_TOP, frameRect, frameAt } from '../../../src/geometry/frames';
export { screenToWorld, zoomViewAt, fitViewToRects } from '../../../src/geometry/view';
