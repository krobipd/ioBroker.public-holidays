// K2 — date-holidays is the only data source, offline.
import { Socket as DatagramSocket } from "node:dgram";
import { Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The holidays the calendar library knows, as month and day. */
const library = vi.hoisted(() => ({ days: [] as string[] }));

vi.mock("date-holidays", () => {
  class Holidays {
    getCountries(): Record<string, string> {
      return { DE: "Germany" };
    }
    getStates(): Record<string, string> {
      return {};
    }
    getRegions(): Record<string, string> {
      return {};
    }
    getLanguages(): string[] {
      return ["en"];
    }
    setLanguages(): void {}
    getTimezones(): string[] {
      return [];
    }
    getRules(): object[] {
      return library.days.map(rule => ({ rule }));
    }
    getHolidays(year: number): object[] {
      return library.days.map(rule => {
        const start = new Date(`${year}-${rule}T00:00:00`);
        const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
        return { name: `Holiday ${rule}`, rule, type: "public", date: `${year}-${rule} 00:00:00`, start, end };
      });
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
 * One run on New Year's Day 2026 with a German calendar.
 *
 * @param days the holidays the calendar library knows, as month and day
 * @returns the names of all holidays the calendar publishes
 */
async function published(days: string[]): Promise<unknown[]> {
  library.days = days;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 0, 1, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "DE" }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    await stub.emit("ready");
    return [...stub.states]
      .filter(([id, state]) => id.startsWith(`${stub.namespace}.`) && id.endsWith(".name") && state.val !== "")
      .map(([, state]) => state.val)
      .sort();
  } finally {
    vi.useRealTimers();
  }
}

/** Every attempt to reach the network. */
const attempts: string[] = [];

beforeEach(() => {
  attempts.length = 0;
  const refuse = (way: string) => (): never => {
    attempts.push(way);
    throw new Error("no network");
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    attempts.push("fetch");
    return Promise.reject(new Error("no network"));
  });
  vi.spyOn(Socket.prototype, "connect").mockImplementation(refuse("connection"));
  vi.spyOn(DatagramSocket.prototype, "send").mockImplementation(refuse("datagram"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("K2 date-holidays is the only data source", () => {
  it("K2: every published holiday comes from date-holidays", async () => {
    const names = await published(["01-02", "01-03"]);
    expect(names).not.toEqual([]);
    expect(names.filter(name => name !== "Holiday 01-02" && name !== "Holiday 01-03")).toEqual([]);
  });

  it("K2: without a holiday in date-holidays there is none", async () => {
    expect(await published([])).toEqual([]);
  });

  it("K2: a run gets its holidays without reaching for the network", async () => {
    expect(await published(["01-02"])).not.toEqual([]);
    expect(attempts).toEqual([]);
  });
});
