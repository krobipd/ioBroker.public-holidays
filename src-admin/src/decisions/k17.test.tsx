// K17 — A country or area date-holidays cannot compute correctly is left out: the settings card does not offer it. If a
// calendar already has it, the adapter says so in the log and on the card.
// (What the adapter logs: src/decisions/k17.test.ts.)
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18n } from "@iobroker/gui-components";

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
 * The card of one calendar.
 *
 * @param area the calendar's country, state and region
 * @returns the card
 */
async function cardOf(area: string): Promise<HTMLElement> {
  const [country, state = "", region = ""] = area.split("/");
  const calendar = { uid: "c1", id: "mine", name: "Mine", nameAuto: false, country, state, region };
  const { el } = await mount({ calendars: [{ ...calendar, typePublic: true }] });
  return el;
}

/**
 * Opens a picker the way a user does.
 *
 * @param el the card
 * @param label the picker's label
 * @returns the entries it offers
 */
function offered(el: HTMLElement, label: string): string[] {
  const id = Array.from(el.querySelectorAll("label")).find(l => l.textContent === label)?.htmlFor;
  const input = id ? document.getElementById(id) : null;
  if (!input) {
    throw new Error(`precondition: the card has a picker "${label}"`);
  }
  act(() => {
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  return Array.from(document.querySelectorAll('[role="option"]')).map(o => o.textContent ?? "");
}

describe("K17 an area the library cannot compute, on the card", () => {
  it("K17: such a country is not offered", async () => {
    const entries = offered(await cardOf("NZ"), en.ph_hc_country_label);
    expect(entries.join("\n")).toContain("(NZ)");
    expect(entries.join("\n")).not.toContain("(Xy)");
  });

  it("K17: such a state is not offered", async () => {
    const entries = offered(await cardOf("NZ"), en.ph_hc_state_label);
    expect(entries.join("\n")).toContain("(CAN)");
    expect(entries.join("\n")).not.toContain("(Westland)");
  });

  it("K17: such a region is not offered", async () => {
    const entries = offered(await cardOf("NZ/CAN"), en.ph_hc_region_label);
    expect(entries.join("\n")).toContain("(CHC)");
    expect(entries.join("\n")).not.toContain("(Timaru)");
  });

  it.each([
    ["region", "NZ/CAN/Timaru"],
    ["state", "NZ/Westland"],
    ["country", "Xy"],
  ])("K17: a calendar that already has such a %s shows the note", async (_level, area) => {
    expect((await cardOf(area)).textContent).toContain(en.ph_hc_scope_unloadable);
  });

  it("K17: no note for an area the library computes", async () => {
    expect((await cardOf("NZ/CAN/CHC")).textContent).not.toContain(en.ph_hc_scope_unloadable);
  });
});
