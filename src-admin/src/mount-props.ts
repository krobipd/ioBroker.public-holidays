import type { ConfigGenericProps } from "@iobroker/json-config";

/**
 * The system settings the runtime reads, from the admin's context.
 *
 * @param props the mount's props
 * @returns system country (a name), language and date format
 */
export function systemSettingsOf(props: ConfigGenericProps): { country: string; language: string; dateFormat: string } {
  const sys = props.oContext?.systemConfig as ioBroker.SystemConfigCommon | undefined;
  return {
    country: typeof sys?.country === "string" ? sys.country : "",
    // The runtime names folders and holidays in the SYSTEM language and prints dates in the system
    // format — the card has to read the same, whatever language the admin page itself is shown in.
    language: (typeof sys?.language === "string" ? sys.language : "") || "en",
    dateFormat: typeof sys?.dateFormat === "string" ? sys.dateFormat : "",
  };
}

/**
 * The instance namespace the folders live under.
 *
 * @param props the mount's props
 * @returns e.g. `public-holidays.0`
 */
export function namespaceOf(props: ConfigGenericProps): string {
  return `${props.oContext?.adapterName ?? "public-holidays"}.${props.oContext?.instance ?? 0}`;
}
