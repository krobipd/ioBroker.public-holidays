// The SINGLE entrance to everything the runtime (src/) and the admin card (src-admin/) must agree on: how the
// stored settings are read, the holiday ids and the excludes, the day list with its bridge days and names, and
// the rules of the calendar list, its folders and names. Each topic has a file of its own beside this one; both
// sides import from here, never from a topic file.
//
// Until v0.15.1 each of these lived twice — once here, once in src-admin — because "importing from
// src/ would risk the MF build". That was an assertion, never a measurement. Measured 2026-09-06:
// `src-admin` type-checks (`tsc`, noEmit) and bundles (`npm run build:admin`, Vite 8 +
// @module-federation/vite 1.19.1) a relative import from `src/lib/` without complaint. So the
// copies are gone and with them the four parity guards that policed them; what remains is the
// single-source guard (single-source.test.ts), which fails if a second definition reappears.
//
// The topic files import nothing but each other. They are pulled into two independent bundles, and a
// dependency there (date-holidays, ioBroker types, React) would drag that dependency into both.
export * from "./calendar-settings";
export * from "./holiday-names";
export * from "./calendar-days";
export * from "./bridge-days";
export * from "./holiday-ids";
export * from "./day-list";
export * from "./calendar-records";
export * from "./calendar-folders";
export * from "./calendar-naming";
