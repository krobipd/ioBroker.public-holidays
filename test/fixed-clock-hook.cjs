// Fixture hook (FIXTURE_HOOKS): the adapter process runs on the date test/fixed-clock.json records, so
// `next.daysUntil` — days from today to the next holiday — is the same number on every run. The clock keeps
// ticking from that instant; only a Date without arguments and Date.now() are moved, an explicit date stays.
"use strict";
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const { now } = JSON.parse(readFileSync(join(__dirname, "fixed-clock.json"), "utf8"));
const RealDate = Date;
const realNow = RealDate.now.bind(RealDate);
const offset = new RealDate(now).getTime() - realNow();

RealDate.now = () => realNow() + offset;
globalThis.Date = new Proxy(RealDate, {
  construct(target, args) {
    return args.length === 0 ? new target(realNow() + offset) : Reflect.construct(target, args);
  },
  apply(target, thisArg, args) {
    return args.length === 0 ? new target(realNow() + offset).toString() : Reflect.apply(target, thisArg, args);
  },
});
