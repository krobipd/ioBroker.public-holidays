// P-08 — The adapter builds a calendar's folder name from its location and holiday types, for example 'de-by-public'. When
// the user changes the location or the holiday types, this automatic folder name changes too. Once the user has changed
// the folder name in the adapter's settings, it always stays that way until the user changes or clears it; after clearing,
// the adapter builds it again. The datapoints move along with every change of the folder name. The calendar's name is free
// to choose as well. Left empty, it consists of country, state and region, nothing else.
// (How the name is built and that the datapoints move along: src/decisions/p08.test.ts.)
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

/** The folder name the calendar has when the card opens — one no rule would build, so a rebuilt one always differs. */
const FOLDER = "mine";

/**
 * The settings with one calendar at this location.
 *
 * @param location country, state and region
 * @returns the native record
 */
function oneCalendar(location: Data): Data {
  return {
    calendars: [
      { uid: "c1", name: "Mine", nameAuto: false, id: FOLDER, typePublic: true, excludeHolidays: [], ...location },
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

/** Closes the card, like leaving the settings page. */
function unmount(): void {
  if (root) {
    const r = root;
    act(() => r.unmount());
    root = null;
  }
  container?.remove();
  container = null;
}

afterEach(unmount);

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
 * The input with the given label.
 *
 * @param el the mounted card
 * @param label the label text
 * @returns the text field, picker or checkbox
 */
function field(el: HTMLElement, label: string): HTMLInputElement {
  const tag = Array.from(el.querySelectorAll("label")).find(l => l.textContent?.startsWith(label));
  const input = tag?.htmlFor ? document.getElementById(tag.htmlFor) : tag?.querySelector("input");
  need(input instanceof HTMLInputElement, `the field "${label}" is on the card`);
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
 * Ticks or unticks a checkbox.
 *
 * @param input the checkbox
 */
function toggle(input: HTMLInputElement): void {
  act(() => {
    input.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

/**
 * Types into a text field the way React sees it.
 *
 * @param input the field
 * @param text what it holds afterwards
 */
function type(input: HTMLInputElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/**
 * The calendar after one action on the card.
 *
 * @param location where the calendar applies before it
 * @param change the action
 * @returns the calendar as written
 */
async function after(location: Data, change: (el: HTMLElement) => void): Promise<Data> {
  return (await listAfter(location, change))[0];
}

/**
 * All calendars after one action on the card.
 *
 * @param location where the one calendar applies before it
 * @param change the action
 * @returns the calendars as written
 */
async function listAfter(location: Data, change: (el: HTMLElement) => void): Promise<Data[]> {
  const { el, writes } = await mount(oneCalendar(location));
  change(el);
  await settle(100);
  need(writes.length > 0, "the action wrote the settings");
  return writes[writes.length - 1].calendars as Data[];
}

/**
 * Presses a button of the card.
 *
 * @param el the mounted card
 * @param testId the button's data-testid
 */
function press(el: HTMLElement, testId: string): void {
  const button = el.querySelector(`[data-testid="${testId}"]`);
  need(button, `the button "${testId}" is on the card`);
  act(() => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const BAVARIA = { country: "DE", state: "BY", region: "" };

/**
 * The stored code as it stands in a folder name.
 *
 * @param code a country, state or region code
 * @returns the code in lower case
 */
function part(code: unknown): string {
  need(typeof code === "string" && /^[a-z]+$/i.test(code), "the picked entry has a code of letters");
  return code.toLowerCase();
}

describe("P-08 the folder name follows location and holiday types", () => {
  it("P-08: another country changes it", async () => {
    const cal = await after(BAVARIA, el => pickNext(field(el, en.ph_hc_country_label)));
    need(cal.country !== "DE", "another country is picked");
    expect(cal.id).toBe(`${part(cal.country)}-public`);
  });

  it("P-08: another state changes it", async () => {
    const cal = await after(BAVARIA, el => pickNext(field(el, en.ph_hc_state_label)));
    need(cal.state !== "BY", "another state is picked");
    expect(cal.id).toBe(`de-${part(cal.state)}-public`);
  });

  it("P-08: another region changes it", async () => {
    const cal = await after(BAVARIA, el => pickNext(field(el, en.ph_hc_region_label)));
    expect(cal.id).toBe(`de-by-${part(cal.region)}-public`);
  });

  it("P-08: another holiday type changes it", async () => {
    const cal = await after(BAVARIA, el => toggle(field(el, en.ph_hc_type_bank)));
    need(cal.typeBank === true, "the type is switched on");
    expect(cal.id).toBe("de-by-public-bank");
  });

  it("P-08: a new calendar gets the folder of its location and type", async () => {
    const list = await listAfter(BAVARIA, el => press(el, "cal-add"));
    need(list.length === 2 && list[1].country === "", "a calendar of the system country is added");
    expect(list[1].id).toBe("system-public");
  });

  it("P-08: a copied calendar gets it the same way", async () => {
    const list = await listAfter(BAVARIA, el => press(el, "cal-0-copy"));
    need(list.length === 2 && list[1].state === "BY", "the calendar is copied");
    expect(list[1].id).toBe("de-by-public");
  });
});

describe("P-08 a name the user did not choose", () => {
  const AUTOMATIC = { ...BAVARIA, name: "Germany · Bayern", nameAuto: true };

  it("P-08: follows the location", async () => {
    const cal = await after(AUTOMATIC, el => pickNext(field(el, en.ph_hc_state_label)));
    need(cal.state === "BE", "Berlin is picked");
    expect(cal.name).toBe("Germany · Berlin");
  });

  it("P-08: holds no holiday type", async () => {
    const cal = await after(AUTOMATIC, el => toggle(field(el, en.ph_hc_type_bank)));
    need(cal.typeBank === true, "the type is switched on");
    expect(cal.name).toBe("Germany · Bayern");
  });
});

describe("P-08 nothing else changes the folder name", () => {
  it("P-08: the calendar's name is the user's to choose and leaves it alone", async () => {
    const cal = await after(BAVARIA, el => type(field(el, en.ph_cal_name), "Oma Erna"));
    expect(cal).toMatchObject({ name: "Oma Erna", id: FOLDER });
  });

  it("P-08: the user can empty the name", async () => {
    const cal = await after(BAVARIA, el => type(field(el, en.ph_cal_name), ""));
    expect(cal).toMatchObject({ name: "", id: FOLDER });
  });

  it("P-08: bridge days leave it alone", async () => {
    const cal = await after(BAVARIA, el => toggle(field(el, en.ph_hc_bridge_label)));
    need(cal.includeBridgeDays === true, "bridge days are switched on");
    expect(cal.id).toBe(FOLDER);
  });

  it("P-08: an excluded holiday leaves it alone", async () => {
    const cal = await after(BAVARIA, el => pickNext(field(el, en.ph_excludeLabel)));
    need((cal.excludeHolidays as string[]).length === 1, "a holiday is excluded");
    expect(cal.id).toBe(FOLDER);
  });
});

describe("P-08 a folder name the user typed", () => {
  /**
   * The settings after the user typed a folder name and saved: the card opened again on what it wrote.
   *
   * @param name the typed folder name
   * @returns the card on the saved settings
   */
  async function saved(name: string): Promise<{ el: HTMLElement; writes: Data[] }> {
    const first = await mount(oneCalendar(BAVARIA));
    type(field(first.el, en.ph_cal_folder), name);
    await settle(100);
    need(first.writes.length > 0, "the typed name wrote the settings");
    const written = first.writes[first.writes.length - 1];
    unmount();
    return mount(written);
  }

  /**
   * The calendars after one more action on the saved settings.
   *
   * @param change the action
   * @returns the calendars as written
   */
  async function then(change: (el: HTMLElement) => void): Promise<Data[]> {
    const { el, writes } = await saved("oma");
    change(el);
    await settle(100);
    need(writes.length > 0, "the action wrote the settings");
    return writes[writes.length - 1].calendars as Data[];
  }

  it("P-08: is the folder name", async () => {
    const cal = await after(BAVARIA, el => type(field(el, en.ph_cal_folder), "oma"));
    expect(cal.id).toBe("oma");
  });

  it("P-08: stays when the country changes", async () => {
    const [cal] = await then(el => pickNext(field(el, en.ph_hc_country_label)));
    need(cal.country !== "DE", "another country is picked");
    expect(cal.id).toBe("oma");
  });

  it("P-08: stays when the state changes", async () => {
    const [cal] = await then(el => pickNext(field(el, en.ph_hc_state_label)));
    need(cal.state !== "BY", "another state is picked");
    expect(cal.id).toBe("oma");
  });

  it("P-08: stays when the region changes", async () => {
    const [cal] = await then(el => pickNext(field(el, en.ph_hc_region_label)));
    need(cal.region !== "", "a region is picked");
    expect(cal.id).toBe("oma");
  });

  it("P-08: stays when the holiday types change", async () => {
    const [cal] = await then(el => toggle(field(el, en.ph_hc_type_bank)));
    need(cal.typeBank === true, "the type is switched on");
    expect(cal.id).toBe("oma");
  });

  it("P-08: the user can change it again", async () => {
    const [cal] = await then(el => type(field(el, en.ph_cal_folder), "opa"));
    expect(cal.id).toBe("opa");
  });

  it("P-08: cleared, the adapter builds it again and it follows from then on", async () => {
    const { el, writes } = await saved("oma");
    const last = (): Data => (writes[writes.length - 1].calendars as Data[])[0];
    type(field(el, en.ph_cal_folder), "");
    await settle(100);
    need(writes.length > 0, "clearing wrote the settings");
    expect(last().id).toBe("de-by-public");
    toggle(field(el, en.ph_hc_type_bank));
    await settle(100);
    need(last().typeBank === true, "the type is switched on");
    expect(last().id).toBe("de-by-public-bank");
  });

  it("P-08: changing it announces that the datapoints move along", async () => {
    const { el } = await saved("oma");
    type(field(el, en.ph_cal_folder), "opa");
    await settle(100);
    const text = el.textContent ?? "";
    expect([text.includes("public-holidays.0.oma"), text.includes("public-holidays.0.opa")]).toEqual([true, true]);
  });

  it("P-08: a copy starts with the name the adapter builds", async () => {
    const list = await then(el => press(el, "cal-0-copy"));
    need(list.length === 2 && list[1].state === "BY", "the calendar is copied");
    expect(list.map(c => c.id)).toEqual(["oma", "de-by-public"]);
  });
});
