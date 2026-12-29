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
 * The days the shared builder answered when it was asked for exactly the settings above, whatever year it was asked for.
 *
 * @returns date and name of each day, in date order; none when nobody asked for these settings
 */
function builtDays(): Day[] {
  const keys = Object.keys(ASKED);
  const days = calls
    .filter(c => JSON.stringify(keys.map(k => c.options[k])) === JSON.stringify(Object.values(ASKED)))
    .flatMap(c => [...c.days.values()]);
  return [...new Map(days.map(({ date, name }) => [date, { date, name }])).values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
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
    (numbers.includes(Number(day.date.slice(5, 7))) || date.includes(month)) &&
    // the year is free to be left out, not to be another one
    numbers.every(n => n < 1000 || n === Number(day.date.slice(0, 4)))
  );
}

/**
 * The gapless pieces of the days the entries can stand for one for one, wherever a piece begins and ends, the oldest or
 * the newest day first. The order has to count: an entry may leave out its year, and read in any order a year without
 * 3 October is also the piece from 24 December to Whit Monday.
 *
 * @param entries the texts of the entries, as they stand in the preview
 * @param days the days, in date order
 * @returns each piece that fits; none when a day is missing between the entries or stands twice
 */
function pieces(entries: string[], days: Day[]): Day[][] {
  const starts = Array.from({ length: Math.max(0, days.length - entries.length + 1) }, (_, from) => from);
  return [entries, entries.toReversed()].flatMap(shown =>
    starts
      .map(from => days.slice(from, from + shown.length))
      .filter(piece => shown.every((entry, i) => shows(entry, piece[i]))),
  );
}

/**
 * The days on which the card is opened, each with the days from yesterday to the day after tomorrow: Ascension Day 2026,
 * a Thursday with its bridge day after it, and New Year's Eve, a bank holiday whose next holiday is in another year.
 */
const AROUND = {
  "2026-05-14": ["2026-05-13", "2026-05-14", "2026-05-15", "2026-05-16"],
  "2026-12-31": ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
};
type Today = keyof typeof AROUND;
const TODAYS = Object.keys(AROUND) as Today[];

/**
 * The holidays among the days the adapter publishes today: from yesterday to the day after tomorrow, and the next one.
 *
 * @param days the days of the shared builder, in date order
 * @param today the day on which the card is opened
 * @returns the published ones
 */
function publishedDays(days: Day[], today: Today): Day[] {
  const next = days.find(day => day.date > today);
  return days.filter(day => AROUND[today].includes(day.date) || day === next);
}

/**
 * Opens the card on a day.
 *
 * @param today the day
 * @returns the texts of the preview's entries and the days the shared builder answered for the settings
 */
async function preview(today: Today): Promise<{ entries: string[]; built: Day[] }> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${today}T12:00:00`));
  const { el } = await mount({ calendars: [{ ...CALENDAR, ...SETTINGS }] });
  const list = Array.from(el.querySelectorAll('[role="list"]')).find(
    l => l.getAttribute("aria-label") === en.ph_hc_preview_title,
  );
  need(list, "the card shows its preview");
  const entries = Array.from(list.querySelectorAll('[role="listitem"]')).map(e => e.textContent ?? "");
  const built = builtDays();
  need(built.length + entries.length > 0, "the calendar has holidays");
  return { entries, built };
}

// Which period the preview covers is open: the rule names none.
describe("K3 the card previews the day list of the shared builder", () => {
  it("K3: the builder computes with the calendar's settings", async () => {
    await mount({ calendars: [{ ...CALENDAR, ...SETTINGS }] });
    expect(calls.map(c => c.options)).toContainEqual(expect.objectContaining(ASKED));
  });

  it.each(TODAYS)(
    "K3: every entry of the preview is a day the builder answers for these settings (%s)",
    async today => {
      const { entries, built } = await preview(today);
      expect(entries.filter(entry => !built.some(day => shows(entry, day)))).toEqual([]);
    },
  );

  it.each(TODAYS)(
    "K3: between the entries no day of the builder is missing, and none stands twice (%s)",
    async today => {
      const { entries, built } = await preview(today);
      const known = entries.filter(entry => built.some(day => shows(entry, day)));
      expect(pieces(known, built)).not.toEqual([]);
    },
  );

  // An entry without its year can stand for a day of another year: the piece as a whole says which days it shows.
  it.each(TODAYS)("K3: the holidays the adapter publishes today stand in the preview (%s)", async today => {
    const { entries, built } = await preview(today);
    const known = entries.filter(entry => built.some(day => shows(entry, day)));
    const published = publishedDays(built, today);
    expect(pieces(known, built).some(piece => published.every(day => piece.includes(day)))).toBe(true);
  });
});
