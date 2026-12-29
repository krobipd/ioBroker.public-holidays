// K11 — start order: translations, cleanup of old settings, instance repair; every repair means a restart.
import { beforeEach, describe, expect, it, vi } from "vitest";

/** What a start does, in order. */
const events = vi.hoisted(() => [] as string[]);

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("../lib/adapter-fake.js");
  class StubAdapter extends FakeAdapter {
    override extendForeignObjectAsync(id: string, obj: unknown): Promise<{ id: string }> {
      if (id === `system.adapter.${this.namespace}`) {
        // the settings live in `native`, everything else of the instance in `common`
        const { common, native } = obj as { common?: object; native?: object };
        events.push(...(native ? ["cleanup"] : []), ...(common ? ["repair"] : []));
      }
      return super.extendForeignObjectAsync(id, obj);
    }
  }
  return {
    Adapter: StubAdapter,
    I18n: {
      init: vi.fn(() => {
        events.push("translations");
        return Promise.resolve();
      }),
      getTranslatedObject: (key: string) => ({ en: key }),
    },
  };
});

import type { FakeAdapter } from "../lib/adapter-fake";
import * as mainModule from "../main";

const INSTANCE = "system.adapter.public-holidays.0";
const SCHEDULE = { mode: "schedule", schedule: "0 0 * * *" };
/** A setting an earlier version left behind. */
const OLD_SETTING = { excludePublic: "x" };

/**
 * One start of the adapter with one calendar.
 *
 * @param instance the instance object the start finds
 * @returns the adapter after the start
 */
async function start(instance: object): Promise<FakeAdapter> {
  const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
  stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "AT" }] };
  stub.objects.set(INSTANCE, { type: "instance", ...instance });
  await stub.emit("ready");
  return stub;
}

beforeEach(() => {
  events.length = 0;
});

/**
 * The guard's precondition: what only shows that it can run, never what the rule says.
 *
 * @param ok whether it holds
 * @param what what is missing otherwise
 */
function need(ok: unknown, what: string): asserts ok {
  if (!ok) {
    throw new Error(`precondition: ${what}`);
  }
}

/**
 * What had happened before a step; which other steps there are, and how often, is open.
 *
 * @param step the step
 * @returns the steps before its first occurrence
 */
function before(step: string): string[] {
  need(events.includes(step), `the start reached the ${step}`);
  return events.slice(0, events.indexOf(step));
}

/**
 * Whether js-controller starts the instance again. It does so after every change of the instance object, whatever exit
 * code the adapter ended with, but only for an enabled instance; one in schedule mode runs at once only with `allowInit`,
 * otherwise not before the next time of its schedule.
 *
 * @param stub the adapter after the start that changed its instance object
 * @returns whether the halt is a restart
 */
function startsAgain(stub: FakeAdapter): boolean {
  const { common = {} } = stub.objects.get(INSTANCE) as { common?: Record<string, unknown> };
  const { enabled, mode, schedule, allowInit } = common;
  return enabled === true && (mode === "daemon" || (mode === "schedule" && !!schedule && allowInit === true));
}

describe("K11 start order", () => {
  it("K11: the translations load before the cleanup of an old setting", async () => {
    await start({ common: SCHEDULE, native: OLD_SETTING });
    expect(before("cleanup")).toContain("translations");
  });

  it("K11: the cleanup of an old setting comes before the instance repair", async () => {
    // Each of the two writes ends its start, so an instance that needs both gets there in two starts.
    const first = await start({ common: { mode: "daemon" }, native: OLD_SETTING });
    await start({ ...first.objects.get(INSTANCE) });
    expect(before("repair")).toContain("cleanup");
  });

  it.each([
    ["the mode", { mode: "daemon" }],
    ["a leftover of an earlier version", { ...SCHEDULE, supportedMessages: { stopInstance: true } }],
  ])("K11: the repair of %s comes after the translations and means a restart", async (_what, broken) => {
    const stub = await start({ common: { ...broken, enabled: true, allowInit: true }, native: {} });
    expect(before("repair")).toContain("translations");
    expect(stub.stops).not.toEqual([]);
    expect(startsAgain(stub)).toBe(true);
  });
});
