// The adapter class as the tests import it. main.ts exports nothing by name: an `export` keyword next to its
// `module.exports` makes esbuild warn (commonjs-variable-in-esm), so the class rides on the factory at runtime and
// has its type here.
import type { Adapter, AdapterOptions } from "@iobroker/adapter-core";

declare module "../src/main" {
  /** The adapter class of main.ts. */
  export class PublicHolidaysAdapter extends Adapter {
    /** @param options the adapter options of a compact-mode start */
    constructor(options?: Partial<AdapterOptions>);
  }
}
