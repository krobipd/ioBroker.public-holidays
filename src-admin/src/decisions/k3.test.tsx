// K3 — the admin card and the adapter compute with the same functions; the preview shows exactly what is published.
// The card half: each calendar's preview shows the days the shared builder gives for its settings in the system language
// (P-06), with their dates and names. The adapter half (src/decisions/k3.test.ts) holds what is published for the same
// two calendars against the same measure.
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18n } from "@iobroker/gui-components";

type Options = Record<string, unknown>;
type Days = Map<string, { date: string; name: string; type: string }>;
/** The shared builder, as far as this guard uses it. */
type Build = (source: object, year: number, options: Options) => { days: Days };

/**
 * The language of the system, another one than that of the card's own texts (English). Switzerland's holidays have their
 * own names in it, Germany's data does not carry it.
 */
const SYSTEM_LANGUAGE = "fr";
/** Two calendars: their location and settings, and the same settings as the shared builder is asked for them. */
const CALENDARS = [
  {
    id: "luzern",
    area: { country: "CH", state: "LU", region: "" },
    settings: { typePublic: true, typeObservance: true, excludeHolidays: ["08-01"], includeBridgeDays: true },
    asked: { country: "CH", types: ["public", "observance"], excludes: ["08-01"], bridgeDays: true },
  },
  {
    id: "augsburg",
    area: { country: "DE", state: "BY", region: "A" },
    settings: { typePublic: true, typeBank: true, excludeHolidays: [], includeBridgeDays: true },
    asked: { country: "DE", types: ["public", "bank"], excludes: [], bridgeDays: true },
  },
];
type Calendar = (typeof CALENDARS)[number];

/** What the card asked the shared builder for, and what it gives for a calendar's settings in the same year. */
const calls = vi.hoisted(() => [] as { options: Options; year: number; measure: (calendar: Calendar) => Days }[]);

/**
 * An entry may leave out its year. So that it still says which day it shows, every holiday carries its year in its name;
 * a bridge day keeps its own, and none falls on the same day and month as another one.
 *
 * @param days the days the shared builder gives
 * @returns the same days with these names
 */
function withYear(days: Days): Days {
  return new Map(
    [...days].map(([date, day]) => [
      date,
      day.type === "bridge" ? day : { ...day, name: `${day.name} ${date.slice(0, 4)}` },
    ]),
  );
}

vi.mock("../../../src/lib/holiday-shared.js", async importOriginal => {
  const shared = await importOriginal<{ buildScopeDays: Build }>();
  const buildScopeDays: Build = (source, year, options) => {
    // The measure is computed on a calendar object of its own, the card's stays untouched.
    const Library = source.constructor as new (country: string, state: string, region: string) => object;
    const measure = ({ area, asked }: Calendar): Days =>
      withYear(
        shared.buildScopeDays(new Library(area.country, area.state, area.region), year, {
          ...asked,
          systemLanguage: SYSTEM_LANGUAGE,
        }).days,
      );
    calls.push({ options, year, measure });
    const result = shared.buildScopeDays(source, year, options);
    return { ...result, days: withYear(result.days) };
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
        systemConfig: { country: "Switzerland", language: SYSTEM_LANGUAGE },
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

interface Day {
  date: string;
  name: string;
}

/**
 * The days the shared builder gives for a calendar in the system language, in every year it was asked for.
 *
 * @param calendar the calendar
 * @returns date and name of each day, in date order; none when nobody asked the builder
 */
function builtDays(calendar: Calendar): Day[] {
  const years = [...new Map(calls.map(c => [c.year, c.measure])).values()];
  const days = new Map(years.flatMap(measure => [...measure(calendar)]));
  need(
    [...days.values()].every(day => day.name),
    "every day of the measure has a name",
  );
  return [...days.values()].map(({ date, name }) => ({ date, name })).sort((a, b) => a.date.localeCompare(b.date));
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
 * The days on which the card is opened, each with the days from yesterday to the day after tomorrow: Corpus Christi, a
 * Thursday with its bridge day after it in both calendars, and New Year's Eve, whose next holiday is in another year.
 */
const AROUND = {
  "2026-06-04": ["2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06"],
  "2026-12-31": ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
};
type Today = keyof typeof AROUND;
const CASES = (Object.keys(AROUND) as Today[]).flatMap(today =>
  CALENDARS.map(calendar => ({ today, calendar, id: calendar.id })),
);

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

/** Opens the card with both calendars and folds each of them open. */
async function openCard(): Promise<HTMLElement> {
  const { el } = await mount({
    calendars: CALENDARS.map(({ id, area, settings }) => ({
      uid: `u-${id}`,
      id,
      idAuto: false,
      name: id,
      nameAuto: false,
      ...area,
      ...settings,
    })),
  });
  for (const fold of Array.from(el.querySelectorAll('[aria-expanded="false"]'))) {
    if (CALENDARS.some(({ id }) => fold.textContent?.includes(id))) {
      act(() => void fold.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    }
  }
  await settle(50);
  return el;
}

/**
 * Whose preview a list is: the calendar whose name stands nearest to it.
 *
 * @param list the list
 * @returns the calendar's id
 */
function ownerOf(list: Element): string | undefined {
  for (let el = list.parentElement; el; el = el.parentElement) {
    const near = CALENDARS.filter(({ id }) => el?.textContent?.includes(id));
    if (near.length > 0) {
      need(near.length === 1, "a preview stands with one calendar");
      return near[0].id;
    }
  }
  return undefined;
}

/**
 * Opens the card on a day.
 *
 * @param today the day
 * @param calendar the calendar whose preview is read
 * @returns the days the shared builder gives for the calendar, in date order, and the preview's entries as they stand
 *   there, each with the one of these days it shows
 */
async function preview(
  today: Today,
  calendar: Calendar,
): Promise<{ built: Day[]; entries: { text: string; day?: Day }[] }> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${today}T12:00:00`));
  const el = await openCard();
  const list = Array.from(el.querySelectorAll('[role="list"]')).find(
    l => l.getAttribute("aria-label") === en.ph_hc_preview_title && ownerOf(l) === calendar.id,
  );
  need(list, "the card shows the calendar's preview");
  const built = builtDays(calendar);
  const entries = Array.from(list.querySelectorAll('[role="listitem"]')).map(item => {
    const text = item.textContent ?? "";
    const days = built.filter(day => shows(text, day));
    need(days.length <= 1, `"${text}" shows one day only`);
    return { text, day: days[0] };
  });
  need(built.length + entries.length > 0, "the calendar has holidays");
  return { built, entries };
}

// Which period the preview covers and in which order its entries stand is open: the rule names neither.
describe("K3 the card previews the day list of the shared builder", () => {
  it.each(CALENDARS)("K3: the builder computes with the calendar's settings ($id)", async ({ asked }) => {
    await openCard();
    expect(calls.map(c => c.options)).toContainEqual(expect.objectContaining(asked));
  });

  it.each(CASES)(
    "K3: every entry of the preview shows date and name of a day the builder gives for the calendar ($id, $today)",
    async ({ today, calendar }) => {
      const { entries } = await preview(today, calendar);
      expect(entries.filter(entry => !entry.day)).toEqual([]);
    },
  );

  it.each(CASES)("K3: no day stands twice in the preview ($id, $today)", async ({ today, calendar }) => {
    const { entries } = await preview(today, calendar);
    const dates = entries.flatMap(entry => entry.day?.date ?? []);
    expect(dates.filter((date, i) => dates.indexOf(date) !== i)).toEqual([]);
  });

  it.each(CASES)(
    "K3: no day of the builder is missing between the days of the preview ($id, $today)",
    async ({ today, calendar }) => {
      const { built, entries } = await preview(today, calendar);
      const shown = built.filter(day => entries.some(entry => entry.day === day));
      const between = built.slice(built.indexOf(shown[0]), built.indexOf(shown[shown.length - 1]) + 1);
      expect(between.filter(day => !shown.includes(day))).toEqual([]);
    },
  );

  it.each(CASES)(
    "K3: the holidays the adapter publishes today stand in the preview ($id, $today)",
    async ({ today, calendar }) => {
      const { built, entries } = await preview(today, calendar);
      expect(publishedDays(built, today).filter(day => !entries.some(entry => entry.day === day))).toEqual([]);
    },
  );
});
