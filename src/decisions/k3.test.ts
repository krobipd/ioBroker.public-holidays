// K3 — the admin card and the adapter compute with the same functions; the preview shows exactly what is published.
// The adapter half: what is published is the day list of the shared builder, called with the calendar's settings. The card
// half (src-admin/src/decisions/k3.test.tsx) holds the preview against the same builder with the same settings.
import { describe, expect, it, vi } from "vitest";
import type * as Shared from "../lib/holiday-shared";

type Build = typeof Shared.buildScopeDays;

/** What the shared builder was asked for and what it answered, call by call. */
const calls = vi.hoisted(() => [] as { options: Parameters<Build>[2]; days: ReturnType<Build>["days"] }[]);

vi.mock("../lib/holiday-shared", async importOriginal => {
  const shared = await importOriginal<typeof Shared>();
  const buildScopeDays: Build = (source, year, options) => {
    const result = shared.buildScopeDays(source, year, options);
    calls.push({ options, days: result.days });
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
 * One run on Ascension Day 2026, a Thursday, with a German calendar.
 *
 * @returns the value of a state of the calendar, by its relative id
 */
async function run(): Promise<(rel: string) => unknown> {
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 4, 14, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "DE" };
    const settings = { typePublic: true, typeBank: true, excludeHolidays: ["05-01"], includeBridgeDays: true };
    stub.config = { calendars: [{ ...calendar, ...settings }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    await stub.emit("ready");
    return rel => stub.states.get(`${stub.namespace}.cal-a.${rel}`)?.val;
  } finally {
    vi.useRealTimers();
  }
}

describe("K3 the adapter publishes the day list of the shared builder", () => {
  it("K3: the builder computes with the calendar's settings", async () => {
    await run();
    expect(calls.map(c => c.options)).toContainEqual(
      expect.objectContaining({ country: "DE", types: ["public", "bank"], excludes: ["05-01"], bridgeDays: true }),
    );
  });

  it("K3: every published day is the builder's day", async () => {
    const value = await run();
    const days = calls.at(-1)?.days;
    for (const [channel, date] of [
      ["yesterday", "2026-05-13"],
      ["today", "2026-05-14"],
      ["tomorrow", "2026-05-15"],
      ["dayAfterTomorrow", "2026-05-16"],
    ]) {
      const day = days?.get(date);
      const published = { isHoliday: value(`${channel}.isHoliday`), name: value(`${channel}.name`) };
      expect(published, date).toMatchObject(day ? { isHoliday: true, name: day.name } : { isHoliday: false });
    }
    const next = [...(days?.values() ?? [])]
      .filter(d => d.date > "2026-05-14")
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    expect([value("next.date"), value("next.name")]).toEqual([next?.date, next?.name]);
  });
});
