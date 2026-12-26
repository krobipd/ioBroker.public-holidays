// Which date-holidays a release ships: the newest one that runs on the lowest Node.js version the adapter supports
// (sealed decision P-01). Used by the update tool (scripts/check-date-holidays.mjs) and by the guard of that decision,
// not by the running adapter. Node loads this file without a build, so it has no imports and erasable types only.

/**
 * The lowest Node.js major a `>=X[.Y.Z]` range admits; anything else is not understood.
 *
 * @param range an `engines.node` value
 * @returns the major, or undefined for a form that is not read
 */
export function floorMajor(range: string): number | undefined {
  const m = /^\s*>=\s*v?(\d+)(?:\.\d+){0,2}\s*$/.exec(range);
  return m ? Number(m[1]) : undefined;
}

/**
 * Whether a release with this `engines.node` installs on every Node.js version the adapter supports.
 *
 * @param engines the release's `engines.node`, "" when it declares none
 * @param adapterMajor the lowest Node.js major the adapter supports
 * @returns true when it installs under engine-strict on that Node.js version
 */
function runsOn(engines: string, adapterMajor: number): boolean {
  if (engines === "") {
    return true;
  }
  const needs = floorMajor(engines);
  return needs !== undefined && needs <= adapterMajor;
}

/**
 * The newest release that runs on the lowest Node.js version the adapter supports; pre-releases do not count.
 *
 * @param released every version npm lists, in any order
 * @param enginesOf the `engines.node` of a version ("" for none), asked from the newest down to the one taken
 * @param adapterMajor the lowest Node.js major the adapter supports
 * @param onSkip told about each newer release that needs another Node.js version
 * @returns the version, or undefined when none runs
 */
export function newestRunningOn(
  released: readonly string[],
  enginesOf: (version: string) => string,
  adapterMajor: number,
  onSkip?: (version: string, engines: string) => void,
): string | undefined {
  const newestFirst = released
    .filter(v => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => {
      const [x, y] = [a, b].map(v => v.split(".").map(Number));
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
  for (const version of newestFirst) {
    const engines = enginesOf(version);
    if (runsOn(engines, adapterMajor)) {
      return version;
    }
    onSkip?.(version, engines);
  }
  return undefined;
}
