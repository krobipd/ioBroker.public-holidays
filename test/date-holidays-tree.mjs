// The packages date-holidays computes with, read from an npm lock file. Shared by the update tool
// (scripts/check-date-holidays.mjs) and the guard src/lib/date-holidays-currency.test.ts: the adapter ships them
// in its own package (bundleDependencies), the admin card carries them in its bundle, and both must be
// the same versions — a newer date-holidays-parser alone already changes computed days.

/** Read only by date-holidays' own data script (scripts/holidays2json.cjs), never while computing. */
const NOT_COMPUTING = new Set(["js-yaml"]);

/**
 * Every package date-holidays computes with, itself included.
 *
 * @param {{ packages: Record<string, { version?: string; dependencies?: Record<string, string> }> }} lock
 *   the parsed package-lock.json
 * @returns {Map<string, string | undefined>} the folder in the installation → the version
 */
export function dateHolidaysTree(lock) {
  /** @type {Map<string, string | undefined>} */
  const tree = new Map();
  /**
   * @param {string} from the folder of the package that asks for it ("" for the project itself)
   * @param {string} name the package asked for
   * @returns {string} its folder, by Node's lookup: the nearest node_modules upwards
   */
  const folderOf = (from, name) => {
    for (let base = from; ; base = base.slice(0, Math.max(0, base.lastIndexOf("node_modules/") - 1))) {
      const folder = `${base ? `${base}/` : ""}node_modules/${name}`;
      if (lock.packages[folder]) {
        return folder;
      }
      if (!base) {
        throw new Error(`${name} (asked for by ${from || "the project"}) is not in the lock file`);
      }
    }
  };
  /** @param {string} folder the package to add with everything it needs */
  const add = folder => {
    if (tree.has(folder)) {
      return;
    }
    const { version, dependencies = {} } = lock.packages[folder];
    tree.set(folder, version);
    for (const name of Object.keys(dependencies)) {
      if (!NOT_COMPUTING.has(name)) {
        add(folderOf(folder, name));
      }
    }
  };
  add(folderOf("", "date-holidays"));
  return tree;
}
