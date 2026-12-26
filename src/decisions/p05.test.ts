// P-05 — a purely offline holiday adapter (date-holidays) with no online calendar, school holidays or ICS subscriptions;
// it connects nowhere and therefore has no connection datapoint.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/** What this guard uses of the calendar library. */
type Library = new (...area: string[]) => { getHolidays(year?: number): object[] };

// The calendar library with one more holiday, which only it can know.
vi.mock("date-holidays", async importOriginal => {
  const { default: Real } = await importOriginal<{ default: Library }>();
  class Holidays extends Real {
    override getHolidays(year = 2026): object[] {
      const day = { date: `${year}-06-10 00:00:00`, start: new Date(year, 5, 10), end: new Date(year, 5, 11) };
      return [...super.getHolidays(year), { ...day, name: "Library Day", type: "public", rule: "06-10" }];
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

const SRC = join(process.cwd(), "src");

/**
 * Every product source file under src/ — tests and the guards themselves are not product code.
 *
 * @param dir the folder to walk
 * @returns the file paths
 */
function productSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "decisions") {
        out.push(...productSources(path));
      }
    } else if (entry.name.endsWith(".ts") && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

const NETWORK = [
  /(?:from|import|require\()\s*\(?\s*["'](?:node:)?(?:http|https|http2|net|tls|dgram|dns)["']/,
  /(?:from|import|require\()\s*\(?\s*["'](?:axios|got|node-fetch|undici|ws|mqtt|ical|node-ical)["']/,
  /\bfetch\s*\(/,
  /\bnew\s+WebSocket\b/,
];

/**
 * What a Bavarian calendar with every holiday type switched on publishes for a day.
 *
 * @param day the day the adapter runs on
 * @returns the values of its `today` channel
 */
async function todayOn(day: Date): Promise<{ name: unknown; isHoliday: unknown }> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(day);
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    const types = { typePublic: true, typeBank: true, typeSchool: true, typeOptional: true, typeObservance: true };
    const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "DE", state: "BY", ...types };
    stub.config = { calendars: [calendar] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    await stub.emit("ready");
    const value = (field: string): unknown => stub.states.get(`${stub.namespace}.cal-a.today.${field}`)?.val;
    return { name: value("name"), isHoliday: value("isHoliday") };
  } finally {
    vi.useRealTimers();
  }
}

describe("P-05 a holiday adapter on date-holidays", () => {
  it("P-05: the holidays come from date-holidays", async () => {
    expect((await todayOn(new Date(2026, 5, 10, 0, 0, 30))).name).toBe("Library Day");
  });

  it("P-05: the school holidays are none of its holidays (Bavaria, in the middle of the summer holidays)", async () => {
    expect((await todayOn(new Date(2026, 7, 12, 0, 0, 30))).isHoliday).toBe(false);
  });
});

describe("P-05 offline, no connection datapoint", () => {
  it("P-05: no product source opens a network connection", () => {
    const files = productSources(SRC);
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap(file => {
      const text = readFileSync(file, "utf8");
      return NETWORK.filter(re => re.test(text)).map(re => `${file}: ${re.source}`);
    });
    expect(hits).toEqual([]);
  });

  it("P-05: there is no connection datapoint, neither in the manifest nor in the code", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "io-package.json"), "utf8")) as {
      instanceObjects: { _id: string }[];
    };
    expect(manifest.instanceObjects.map(o => o._id)).not.toContain("info.connection");
    expect(productSources(SRC).filter(file => readFileSync(file, "utf8").includes("info.connection"))).toEqual([]);
  });
});
