// K3 — the admin card and the adapter compute with the same functions; the preview shows exactly what is published.
// The card half: the preview is the day list of the shared builder, called with the calendar's settings. The adapter half
// (src/decisions/k3.test.ts) holds what is published against the same builder with the same settings.
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18n } from "@iobroker/gui-components";

/** The arguments and the answer of the shared builder, as far as this guard reads them. */
interface Call {
  options: Record<string, unknown>;
  days: Map<string, { date: string; name: string; type: string }>;
}
type Build = (source: unknown, year: number, options: Call["options"]) => { days: Call["days"] };

/** What the shared builder was asked for and what it answered, call by call. */
const calls = vi.hoisted(() => [] as Call[]);

vi.mock("../../../src/lib/holiday-shared.js", async importOriginal => {
  const shared = await importOriginal<{ buildScopeDays: Build }>();
  const buildScopeDays: Build = (source, year, options) => {
    const result = shared.buildScopeDays(source, year, options);
    calls.push({ options, days: result.days });
    return result;
  };
  return { ...shared, buildScopeDays };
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
  vi.useRealTimers();
  calls.length = 0;
  if (root) {
    const r = root;
    act(() => r.unmount());
    root = null;
  }
  container?.remove();
  container = null;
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

const CALENDAR = { uid: "c1", id: "mine", name: "Mine", nameAuto: false, country: "DE" };
const SETTINGS = { typePublic: true, typeBank: true, excludeHolidays: ["05-01"], includeBridgeDays: true };
/** The same settings, as the shared builder is asked for them. */
const ASKED = { country: "DE", types: ["public", "bank"], excludes: ["05-01"], bridgeDays: true };

interface Day {
  date: string;
  name: string;
}

/**
 * The days of 2026 the shared builder answered when it was asked for exactly the settings above.
 *
 * @returns date and name of each day; none when nobody asked for these settings
 */
function builtDays(): Day[] {
  const keys = Object.keys(ASKED);
  const call = calls.find(c => JSON.stringify(keys.map(k => c.options[k])) === JSON.stringify(Object.values(ASKED)));
  return [...(call?.days.values() ?? [])]
    .filter(d => d.date.startsWith("2026-"))
    .map(({ date, name }) => ({ date, name }));
}

/**
 * Whether an entry of the preview shows a day: its name and its date, however the date is written.
 *
 * @param entry the text of the entry
 * @param day the day
 * @returns whether it does
 */
function shows(entry: string, day: Day): boolean {
  const date = entry.replace(day.name, "");
  const numbers = (date.match(/\d+/g) ?? []).map(Number);
  const month = new Date(`${day.date}T12:00:00`).toLocaleString("en", { month: "short" });
  return (
    entry.includes(day.name) &&
    numbers.includes(Number(day.date.slice(8))) &&
    (numbers.includes(Number(day.date.slice(5, 7))) || date.includes(month))
  );
}

describe("K3 the card previews the day list of the shared builder", () => {
  it("K3: the builder computes with the calendar's settings", async () => {
    await mount({ calendars: [{ ...CALENDAR, ...SETTINGS }] });
    expect(calls.map(c => c.options)).toContainEqual(expect.objectContaining(ASKED));
  });

  it("K3: the opened card shows exactly the days the builder answers for these settings", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 4, 14, 12));
    const { el } = await mount({ calendars: [{ ...CALENDAR, ...SETTINGS }] });
    const list = Array.from(el.querySelectorAll('[role="list"]')).find(
      l => l.getAttribute("aria-label") === en.ph_hc_preview_title,
    );
    need(list, "the card shows its preview");
    const entries = Array.from(list.querySelectorAll('[role="listitem"]')).map(e => e.textContent ?? "");
    const built = builtDays();
    need(built.length + entries.length > 0, "the calendar has holidays in the year shown");
    expect(built.filter(day => !entries.some(entry => shows(entry, day)))).toEqual([]);
    expect(entries.filter(entry => !built.some(day => shows(entry, day)))).toEqual([]);
    expect(entries).toHaveLength(built.length);
  });
});
