# UCC STRUCT 0.17.0

## Result inspection

- A member click now returns the station measured from the flexible i-end and evaluates N, V2, V3, T, M2 and M3 exactly at that station.
- The Inspector shows the clicked station, its percentage of member length, and all six force values.
- The Inspector shows separate diagrams for N, V2, V3, T, M2 and M3 for the currently selected load case or load combination, with a marker at the clicked station.
- The same click/station flow is used by the Building workspace and the General / SAP-style module.

## Reactions

- The shared Results Dock now includes an expandable reaction table containing every support for the selected Load Case or Load Combination.
- The table reports global FX, FY, FZ, MX, MY and MZ using the active display units.
- The existing case/combination selector and previous/next controls change both the viewport reaction display and the table.

## Beam naming

- Added deterministic automatic beam names by physical pattern (story, X/Y direction, continuous line and span).
- Added automatic beam names by force-demand band for the currently selected result.
- Both commands are under Assign and persist as the existing `memberName` operations, so names remain compatible with saving, history and exports.

## Reduced-column offsets

- Added `columnOffset` model operation and UI command for stepped/reduced columns.
- The command aligns the upper column to a selected global face or corner (+X/-X/+Y/-Y) using e = (lower size - upper size) / 2.
- Offsets are assigned to both ends and use the existing rigid-link/member-offset solver path. Centre alignment removes the horizontal offset.

## Verification

- Baseline: 157/157 tests passed before changes.
- Updated: 161/161 tests passed after changes (20 test files).
- New automated tests cover exact station forces, deterministic pattern naming, force-based naming, and reduced-column offsets.
- Changed TSX modules were transpiled successfully with esbuild.
- A full browser interaction test was not run in this environment.
- A complete `npm ci` / Vite production build could not be run because package downloads were blocked with HTTP 403. The solver suite ran with the preinstalled Vitest runtime; frontend TSX syntax/import bundling was verified with the preinstalled esbuild runtime.
