// P-04 — every run writes one summary with the next holiday to the log, at level info.
import { describe, expect, it, vi } from "vitest";
import type * as Shared from "../lib/holiday-shared";

type Build = typeof Shared.buildScopeDays;

/** The day lists the runs computed, in order. */
const computed = vi.hoisted(() => [] as ReturnType<Build>["days"][]);

vi.mock("../lib/holiday-shared", async importOriginal => {
  const shared = await importOriginal<typeof Shared>();
  const buildScopeDays: Build = (source, year, options) => {
    const result = shared.buildScopeDays(source, year, options);
    computed.push(result.days);
    return result;
  };
  return { ...shared, buildScopeDays };
});

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("../lib/adapter-fake.js");
  class StubAdapter extends FakeAdapter {}
  return {
    Adapter: StubAdapter,
    I18n: { init: vi.fn(() => Promise.resolve()), getTranslatedObject: (key: string) => ({ en: key }) },
  };
});

import type { FakeAdapter } from "../lib/adapter-fake";
import * as mainModule from "../main";

/**
 * One run on 20 October 2026 with an Austrian calendar.
 *
 * @param before the adapter of the run before, whose objects and values are still there
 * @returns the adapter after its run
 */
async function run(before?: FakeAdapter): Promise<FakeAdapter> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 20, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    before?.objects.forEach((obj, id) => stub.objects.set(id, obj));
    before?.states.forEach((state, id) => stub.states.set(id, state));
    stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "AT" }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    await stub.emit("ready");
    return stub;
  } finally {
    vi.useRealTimers();
  }
}

/**
 * The summaries of a run: the lines at info that name the next holiday and no other holiday of the calendar. A line that
 * names others as well, such as a list of the year, is no summary; such lines and the other levels are open.
 *
 * @param stub the adapter after its run
 * @returns the lines
 */
function summaries(stub: FakeAdapter): string[] {
  const next = stub.states.get(`${stub.namespace}.cal-a.next.name`)?.val;
  if (typeof next !== "string" || !next) {
    throw new Error("precondition: a holiday lies ahead");
  }
  const others = [...(computed.at(-1)?.values() ?? [])].map(d => d.name).filter(name => name !== next);
  if (others.length === 0) {
    throw new Error("precondition: the calendar has other holidays");
  }
  return stub.lines
    .filter(l => l.level === "info" && l.message.includes(next) && !others.some(name => l.message.includes(name)))
    .map(l => l.message);
}

describe("P-04 one summary per run", () => {
  it("P-04: a run writes one summary with the next holiday, at info", async () => {
    const lines = summaries(await run());
    expect(lines).toHaveLength(1);
  });

  it("P-04: so does the run after it, when nothing has changed", async () => {
    const lines = summaries(await run(await run()));
    expect(lines).toHaveLength(1);
  });
});
