// The location pickers as the user opens them: which options the list really shows.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { ScopeOption } from "./scope-options";
import { LocationTier } from "./Tiers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHC: ScopeOption = { value: "CHC", label: "Christchurch (CHC)" };
const TIMARU: ScopeOption = { value: "Timaru", label: "Timaru (Timaru)", unloadable: true };
const NZ: ScopeOption = { value: "NZ", label: "New Zealand (NZ)" };
const CAN: ScopeOption = { value: "CAN", label: "Canterbury (CAN)" };

let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

/**
 * Renders the tier and opens the region picker.
 *
 * @param regionOptions the region options of the state
 * @param regionOption the stored region
 * @returns the labels the open list shows, null when there is no region picker
 */
function openRegions(regionOptions: ScopeOption[], regionOption: ScopeOption | null): string[] | null {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <LocationTier
        t={key => key}
        countryOptions={[NZ]}
        stateOptions={[CAN]}
        regionOptions={regionOptions}
        countryOption={NZ}
        stateOption={CAN}
        regionOption={regionOption}
        staleState=""
        staleRegion=""
        unloadable={!!regionOption?.unloadable}
        detected={null}
        systemCountry=""
        onChangeMany={() => undefined}
      />,
    );
  });
  const input = container.querySelectorAll<HTMLInputElement>("input")[2];
  if (!input) {
    return null;
  }
  act(() => {
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  return Array.from(document.querySelectorAll('[role="option"]')).map(o => o.textContent ?? "");
}

describe("LocationTier region picker", () => {
  it("does not offer an area date-holidays cannot load", () => {
    expect(openRegions([CHC, TIMARU], null)).toEqual([CHC.label]);
  });

  it("keeps a stored one visible, with the note", () => {
    expect(openRegions([CHC, TIMARU], TIMARU)).toEqual([CHC.label, TIMARU.label]);
    expect(container!.textContent).toContain("ph_hc_scope_unloadable");
  });

  it("shows no picker when nothing is left to offer", () => {
    expect(openRegions([TIMARU], null)).toBeNull();
  });
});
