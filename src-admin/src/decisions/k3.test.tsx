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
import { buildPreviewHolidays } from "../scope-options";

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
  calls.length = 0;
  if (root) {
    const r = root;
    act(() => r.unmount());
    root = null;
  }
  container?.remove();
  container = null;
});

describe("K3 the card previews the day list of the shared builder", () => {
  it("K3: the builder computes with the calendar's settings", async () => {
    const calendar = { uid: "c1", id: "mine", name: "Mine", nameAuto: false, country: "DE" };
    const settings = { typePublic: true, typeBank: true, excludeHolidays: ["05-01"], includeBridgeDays: true };
    await mount({ calendars: [{ ...calendar, ...settings }] });
    expect(calls.map(c => c.options)).toContainEqual(
      expect.objectContaining({ country: "DE", types: ["public", "bank"], excludes: ["05-01"], bridgeDays: true }),
    );
  });

  it("K3: every previewed day is the builder's day, and none of the year is missing", () => {
    const scope = { country: "DE", state: "", region: "", types: ["public", "bank"] };
    const preview = buildPreviewHolidays(
      { ...scope, excludeHolidays: ["05-01"], includeBridgeDays: true },
      { systemLanguage: "en", referenceYear: 2026 },
    );
    const built = [...(calls.at(-1)?.days.values() ?? [])]
      .filter(d => d.date.startsWith("2026-"))
      .map(({ date, name, type }) => ({ date, name, type }));
    const byDate = (a: { date: string }, b: { date: string }): number => (a.date < b.date ? -1 : 1);
    expect([...preview].sort(byDate)).toEqual(built.sort(byDate));
  });
});
