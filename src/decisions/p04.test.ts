// P-04 — every run writes one summary with the next holiday to the log, at level info.
import { describe, expect, it, vi } from "vitest";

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

const ONE = [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "AT" }];
const TWO = [...ONE, { uid: "b1", id: "cal-b", name: "cal-b", nameAuto: false, country: "AT" }];

/**
 * One run in October 2026. On the 20th the next holiday in Austria is another one than on the 28th.
 *
 * @param day the day of the month
 * @param calendars the calendars of the settings
 * @param before the adapter of the run before, whose objects and values are still there
 * @returns the adapter after its run
 */
async function run(day: number, calendars: typeof ONE, before?: FakeAdapter): Promise<FakeAdapter> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, day, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    before?.objects.forEach((obj, id) => stub.objects.set(id, obj));
    before?.states.forEach((state, id) => stub.states.set(id, state));
    stub.config = { calendars };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", {
      type: "config",
      common: { language: "en", dateFormat: "DD.MM.YYYY" },
      native: {},
    });
    await stub.emit("ready");
    return stub;
  } finally {
    vi.useRealTimers();
  }
}

/**
 * The next holiday a run published.
 *
 * @param stub the adapter after its run
 * @returns its name, and its date the way the log tells a date (P-03)
 */
function nextOf(stub: FakeAdapter): { name: string; date: string } {
  const value = (id: string): string => {
    const val = stub.states.get(`${stub.namespace}.cal-a.next.${id}`)?.val;
    return typeof val === "string" ? val : "";
  };
  return { name: value("name"), date: value("date").split("-").reverse().join(".") };
}

/**
 * The summaries of a run: the lines that tell the next holiday, by name and date, and read differently on a day with
 * another next holiday. By that a summary is told from other lines about the same holiday, whose text and level are
 * open: a list of the year names it too, but reads the same on both days, and a hint about it tells no date.
 *
 * @param now the adapter after the run
 * @param later the adapter after the same run on a day with another next holiday
 * @returns the level of each summary, whatever level it is
 */
function summaryLevels(now: FakeAdapter, later: FakeAdapter): string[] {
  const next = nextOf(now);
  if (next.name === "" || next.date === "" || nextOf(later).name === next.name) {
    throw new Error("precondition: a holiday lies ahead, and the later day has another one");
  }
  const alike = new Set(later.lines.map(l => l.message));
  return now.lines
    .filter(l => l.message.includes(next.name) && l.message.includes(next.date) && !alike.has(l.message))
    .map(l => l.level);
}

describe("P-04 one summary per run", () => {
  it.each<[string, (day: number) => Promise<FakeAdapter>]>([
    ["the first run", day => run(day, ONE)],
    ["the run after it, when nothing has changed", async day => run(day, ONE, await run(20, ONE))],
    ["a run with two calendars", day => run(day, TWO)],
  ])("P-04: %s writes one summary with the next holiday, at info", async (_which, start) => {
    expect(summaryLevels(await start(20), await start(28))).toEqual(["info"]);
  });
});
