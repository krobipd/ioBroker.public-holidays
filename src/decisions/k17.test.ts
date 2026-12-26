// K17 — A country or area date-holidays cannot compute correctly is left out: the settings card does not offer it. If a
// calendar already has it, the adapter says so in the log and on the card.
// (What the card offers and shows: src-admin/src/decisions/k17.test.tsx.)
import { describe, expect, it, vi } from "vitest";

// The calendar library with one country, one state and one region whose key is written in mixed case. Like the real one
// it upper-cases every key it is handed, finds nothing there and computes the broader area instead.
vi.mock("date-holidays", () => {
  const AREAS = ["DE", "NZ", "NZ/CAN", "NZ/CAN/CHC", "NZ/CAN/Timaru", "NZ/Westland", "Xy"];
  const below = (path: string): Record<string, string> =>
    Object.fromEntries(
      AREAS.filter(area => area.startsWith(path) && !area.slice(path.length).includes("/"))
        .map(area => area.slice(path.length))
        .map(code => [code, `Area ${code}`]),
    );
  class Holidays {
    private readonly known: boolean;
    constructor(country = "") {
      this.known = AREAS.includes(country.toUpperCase());
    }
    getCountries(): Record<string, string> {
      return below("");
    }
    getStates(country: string): Record<string, string> {
      return below(`${country}/`);
    }
    getRegions(country: string, state: string): Record<string, string> {
      return below(`${country}/${state}/`);
    }
    getLanguages(): string[] {
      return ["en"];
    }
    setLanguages(): void {}
    getTimezones(): string[] {
      return [];
    }
    getRules(): object[] {
      return this.known ? [{ rule: "01-01" }] : [];
    }
    getHolidays(year: number): object[] {
      const day = { date: `${year}-01-01 00:00:00`, start: new Date(year, 0, 1), end: new Date(year, 0, 2) };
      return this.known ? [{ name: "New Year", rule: "01-01", type: "public", ...day }] : [];
    }
  }
  return { default: Holidays };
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
 * One run of the adapter with one calendar.
 *
 * @param area the calendar's country, state and region
 * @returns the log lines a user sees
 */
async function userLines(area: string): Promise<string[]> {
  const [country, state = "", region = ""] = area.split("/");
  const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
  const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country, state, region };
  stub.config = { calendars: [{ ...calendar, typePublic: true }] };
  stub.objects.set("system.adapter.public-holidays.0", {
    type: "instance",
    common: { mode: "schedule", schedule: "0 0 * * *" },
    native: {},
  });
  stub.objects.set("system.config", { type: "config", common: { language: "en" }, native: {} });
  await stub.emit("ready");
  return stub.lines.filter(l => l.level !== "debug" && l.level !== "silly").map(l => l.message);
}

/**
 * What the log says about an area, with the area's code taken out.
 *
 * @param area the calendar's country, state and region
 * @returns the lines that name it
 */
async function about(area: string): Promise<string[]> {
  const key = area.split("/").pop() ?? "";
  return (await userLines(area)).filter(line => line.includes(key)).map(line => line.replaceAll(key, ""));
}

describe("K17 an area the library cannot compute that a calendar already has", () => {
  it.each([
    ["region", "NZ/CAN/Timaru", "NZ/CAN/Nowhere"],
    ["state", "NZ/Westland", "NZ/Nowhere"],
    ["country", "Xy", "Qq"],
  ])("K17: the log says so for a %s, not that it does not exist", async (_level, area, unknown) => {
    const other = await about(unknown);
    expect((await about(area)).filter(line => !other.includes(line))).not.toEqual([]);
  });

  it("K17: the log says nothing of the kind for an area the library computes", async () => {
    const computed = await about("NZ/CAN/CHC");
    expect((await about("NZ/CAN/Timaru")).filter(line => computed.includes(line))).toEqual([]);
  });
});
