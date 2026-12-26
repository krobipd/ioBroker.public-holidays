// K14 — the card writes several fields in one write.
import { afterEach, describe, expect, it } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18n } from "@iobroker/gui-components";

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

/**
 * The settings with one calendar at this location, its name and folder the user's own.
 *
 * @param location country, state and region
 * @returns the native record
 */
function oneCalendar(location: Data): Data {
  return {
    calendars: [
      { uid: "c1", name: "Mine", nameAuto: false, id: "mine", typePublic: true, excludeHolidays: [], ...location },
    ],
  };
}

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
 * The text input of the picker with the given label.
 *
 * @param el the mounted card
 * @param label the picker's label text
 * @returns the input
 */
function picker(el: HTMLElement, label: string): HTMLInputElement {
  const tag = Array.from(el.querySelectorAll("label")).find(l => l.textContent?.startsWith(label));
  const input = tag ? document.getElementById(tag.htmlFor) : null;
  need(input instanceof HTMLInputElement, `the picker "${label}" is on the card`);
  return input;
}

/**
 * Picks the option after the current one, the way a keyboard user does.
 *
 * @param input the picker's text input
 */
function pickNext(input: HTMLInputElement): void {
  for (const key of ["ArrowDown", "ArrowDown", "Enter"]) {
    act(() => {
      input.focus();
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  }
}

/**
 * The settings of the calendar that a write changed.
 *
 * @param before the record before the write
 * @param written the written record
 * @returns the names of the changed fields
 */
function changedFields(before: Data, written: Data): string[] {
  const [old, now] = [before, written].map(data => (data.calendars as Data[])[0]);
  return Object.keys({ ...old, ...now }).filter(key => JSON.stringify(old[key]) !== JSON.stringify(now[key]));
}

describe("K14 several fields, one write", () => {
  it.each([
    ["country", en.ph_hc_country_label],
    ["state", en.ph_hc_state_label],
  ])("K14: a new %s changes several fields, all in one write", async (_level, label) => {
    const before = oneCalendar({ country: "DE", state: "BY", region: "A" });
    const { el, writes } = await mount(before);
    pickNext(picker(el, label));
    await settle(100);
    expect(writes).toHaveLength(1);
    expect(changedFields(before, writes[0]).length).toBeGreaterThan(1);
  });
});
