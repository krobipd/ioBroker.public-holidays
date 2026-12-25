// P-07 — an excluded holiday stays excluded when new data only changes its rule and it is clearly the same one: the card
// shows it as excluded under its new rule. If that is not clear, nothing is guessed, and the card shows it as left over.
// (What the adapter publishes and logs: src/decisions/p07.test.ts.)
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18n } from "@iobroker/gui-components";

// The calendar library after a data update, reduced to the two cases of the rule.
vi.mock("date-holidays", () => {
  const COUNTRIES: Record<string, { name: string; rule: string; day: string }[]> = {
    // the rule of Christmas Eve was rewritten, it was "12-24"
    HU: [{ name: "Christmas Eve", rule: "12-24 since 2026", day: "12-24" }],
    // two holidays stand on the date the excluded one had, it was "01-06"
    ER: [
      { name: "Epiphany", rule: "01-06 and if sunday then next monday", day: "01-06" },
      { name: "Geez Christmas", rule: "01-06 since 2025", day: "01-06" },
    ],
  };
  class Holidays {
    private readonly entries: { name: string; rule: string; day: string }[];
    constructor(country = "") {
      this.entries = COUNTRIES[country] ?? [];
    }
    getCountries(): Record<string, string> {
      return Object.fromEntries(Object.keys(COUNTRIES).map(code => [code, code]));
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
    getRules(): object[] {
      return this.entries.map(({ rule }) => ({ rule }));
    }
    getHolidays(year: number): object[] {
      return this.entries.map(({ name, rule, day }) => ({
        name,
        rule,
        type: "public",
        date: `${year}-${day} 00:00:00`,
        start: new Date(`${year}-${day}T00:00:00`),
        end: new Date(new Date(`${year}-${day}T00:00:00`).getTime() + 24 * 60 * 60 * 1000),
      }));
    }
  }
  return { default: Holidays };
});

import CalendarsConfig from "../CalendarsConfig";
import en from "../i18n/en.json";

type Data = Record<string, unknown>;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({
  matches: false,
  media: "",
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
});
I18n.setLanguage("en");
I18n.extendTranslations(en, "en");

/** Stands in for admin's JsonConfigComponent: owns the record and adopts every whole-record write. */
class Parent extends React.Component<{ initial: Data; onWrite: (data: Data) => void }, { data: Data }> {
  state = { data: JSON.parse(JSON.stringify(this.props.initial)) as Data };

  render(): React.ReactNode {
    return React.createElement(CalendarsConfig as unknown as React.ComponentType<Record<string, unknown>>, {
      oContext: {
        adapterName: "public-holidays",
        socket: {},
        instance: 0,
        themeType: "light",
        isFloatComma: true,
        dateFormat: "",
        forceUpdate: () => {},
        systemConfig: { country: "Germany", language: "en" },
        theme: {},
        _themeName: "light",
        onCommandRunning: () => {},
      },
      alive: true,
      changed: false,
      themeName: "light",
      common: {},
      attr: "_calendars",
      data: this.state.data,
      originalData: this.props.initial,
      onError: () => {},
      schema: { type: "custom", url: "custom/customComponents.js", name: "CalendarsConfig", i18n: true },
      onChange: (data: Data) => {
        this.props.onWrite(data);
        this.setState({ data });
      },
    });
  }
}

let root: Root | null = null;
let container: HTMLElement | null = null;

async function settle(ms: number): Promise<void> {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}

async function mount(initial: Data): Promise<{ el: HTMLElement; writes: Data[] }> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const writes: Data[] = [];
  act(() => {
    root!.render(React.createElement(Parent, { initial, onWrite: (data: Data) => void writes.push(data) }));
  });
  // ConfigGeneric renders nothing until its calculatedValues timeout (50 ms) has fired.
  await settle(200);
  return { el: container, writes };
}

afterEach(() => {
  if (root) {
    const r = root;
    act(() => r.unmount());
    root = null;
  }
  container?.remove();
  container = null;
});

/**
 * What the card shows for one calendar.
 *
 * @param country the calendar's country
 * @param excludeHolidays the stored ids of the excluded holidays
 * @returns the text on the card
 */
async function shown(country: string, excludeHolidays: string[]): Promise<string> {
  const calendar = { uid: "c1", id: "mine", name: "Mine", nameAuto: false, country, typePublic: true };
  const { el } = await mount({ calendars: [{ ...calendar, excludeHolidays }] });
  return el.textContent ?? "";
}

describe("P-07 an excluded holiday under new data, on the card", () => {
  it("P-07: clearly the same holiday — it is shown as excluded, not as left over", async () => {
    const text = await shown("HU", ["12-24"]);
    expect(text).toContain("Christmas Eve (24.12.)");
    expect(text).not.toContain(en.ph_excludeOrphans);
  });

  it("P-07: not clear — it is shown as left over", async () => {
    expect(await shown("ER", ["01-06"])).toContain(en.ph_excludeOrphans);
  });
});
