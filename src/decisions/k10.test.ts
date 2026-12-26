// K10 — country detection knows both admin name lists and names the reason when it fails.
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
import { resolveCountryName } from "../lib/country-codes";
import * as mainModule from "../main";

const SUPPORTED = new Set(["AT", "DE", "KR", "VN"]);

/**
 * One run with a calendar that follows the system country.
 *
 * @param country the country of the system settings
 * @returns the log lines a user sees
 */
async function logWith(country: string): Promise<string> {
  const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
  stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "" }] };
  stub.objects.set("system.adapter.public-holidays.0", {
    type: "instance",
    common: { mode: "schedule", schedule: "0 0 * * *" },
    native: {},
  });
  stub.objects.set("system.config", { type: "config", common: { language: "en", country }, native: {} });
  await stub.emit("ready");
  return stub.lines
    .filter(l => l.level !== "debug" && l.level !== "silly")
    .map(l => l.message)
    .join("\n");
}

describe("K10 country detection", () => {
  it.each([
    ["Viet Nam", "VN"],
    ["Korea, Republic of", "KR"],
    ["Austria", "AT"],
  ])("K10: a name of the system settings list (countries.json) resolves: %s", (name, code) => {
    expect(resolveCountryName(name, SUPPORTED).code).toBe(code);
  });

  it.each([
    ["Vietnam", "VN"],
    ["Korea", "KR"],
  ])("K10: a name of the setup wizard's own list resolves too: %s", (name, code) => {
    expect(resolveCountryName(name, SUPPORTED).code).toBe(code);
  });

  it("K10: a failed detection carries a reason", () => {
    expect(resolveCountryName("Atlantis", SUPPORTED).reason).toBeTruthy();
  });

  // How the log words a reason is open; a text without one, such as "no country", matches none of them.
  it.each([
    ["nobody knows the name", "Atlantis", /unknown|unrecogni[sz]ed|not (known|recogni[sz]ed|found)/i],
    ["it stands for several countries", "Serbia and Montenegro", /several|multiple|more than one|ambiguous/i],
  ])("K10: the log names the reason: %s", async (_reason, country, words) => {
    expect(await logWith(country)).toMatch(words);
  });
});
