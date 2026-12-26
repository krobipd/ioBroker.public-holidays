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

describe("K11 start order", () => {
  it("K11: the translations load before the cleanup of an old setting", async () => {
    await start({ common: SCHEDULE, native: OLD_SETTING });
    expect(events).toEqual(["translations", "cleanup"]);
  });

  it("K11: the cleanup of an old setting comes before the instance repair", async () => {
    // Each of the two writes ends its start, so an instance that needs both gets there in two starts.
    const first = await start({ common: { mode: "daemon" }, native: OLD_SETTING });
    await start({ ...first.objects.get(INSTANCE) });
    expect(events.filter(e => e !== "translations")).toEqual(["cleanup", "repair"]);
  });

  it.each([
    ["an instance that still runs as a daemon", { mode: "daemon" }],
    ["a leftover message setting", { ...SCHEDULE, supportedMessages: { stopInstance: true } }],
  ])("K11: the repair comes after the translations and means a restart: %s", async (_what, common) => {
    const stub = await start({ common, native: {} });
    expect(events).toEqual(["translations", "repair"]);
    expect(stub.stops).toHaveLength(1);
  });
});
