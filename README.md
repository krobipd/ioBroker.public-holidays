# <img src="https://cdn.jsdelivr.net/gh/krobipd/ioBroker.public-holidays@main/admin/public-holidays.svg" width="48" align="top" /> ioBroker.public-holidays

**Release:** [![npm version](https://img.shields.io/npm/v/iobroker.public-holidays)](https://www.npmjs.com/package/iobroker.public-holidays) ![stable](https://iobroker.live/badges/public-holidays-stable.svg) ![Installations](https://iobroker.live/badges/public-holidays-installed.svg) [![npm downloads](https://img.shields.io/npm/dt/iobroker.public-holidays)](https://www.npmjs.com/package/iobroker.public-holidays)

**Build:** [![Test and Release](https://github.com/krobipd/ioBroker.public-holidays/actions/workflows/test-and-release.yml/badge.svg)](https://github.com/krobipd/ioBroker.public-holidays/actions/workflows/test-and-release.yml) ![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue) [![License](https://img.shields.io/badge/license-MIT-green)](LICENSE) [![Sentry](https://img.shields.io/badge/error%20reporting-Sentry-362d59?logo=sentry&logoColor=white)](https://github.com/ioBroker/plugin-sentry#plugin-sentry)

**Support:** [![Ko-fi](https://img.shields.io/badge/Ko--fi-Support-ff5e5b?logo=ko-fi)](https://ko-fi.com/krobipd) [![PayPal](https://img.shields.io/badge/Donate-PayPal-blue.svg)](https://paypal.me/krobipd)

> [!IMPORTANT]
> This adapter cannot be installed from github

Detects public holidays for 207 countries. Calculates offline — no cloud, no API calls. Updates daily at midnight.

Holiday data provided by [date-holidays](https://github.com/commenthol/date-holidays) (ISC + CC-BY-SA-4.0).

The idea goes back to the `feiertage` adapter by pix, which brought holiday data to ioBroker in the first place. Thanks to [Jey Cee](https://github.com/Jey-Cee) for handing over the `public-holidays` package name. This adapter is an independent implementation and shares no code with either.

[🇺🇸 Documentation](./docs/en/README.md) · [🇩🇪 Dokumentation](./docs/de/README.md)

---

## Features

- **207 countries** with state/province and region support
- **Fully offline** — all holiday data is bundled, no internet required
- **Several calendars per instance** — each with its own country, state, region and holiday types, each in its own folder
- **5 holiday types** — public, bank, school, optional, observance (configurable)
- **Bridge day detection** — detects working days between holidays and weekends
- **Exclude individual holidays** — select holidays to exclude via dropdown
- **Localized holiday names** — follows system language with English fallback
- **Schedule mode** — computes once at startup and daily at midnight, no memory usage between runs

## Sentry / Error reporting

**This adapter uses Sentry libraries to automatically report exceptions and code errors to the developers.** Reporting is active by default. It stays off when the ioBroker diagnostics setting is `none` (`diag` in the system configuration), when data reporting is disabled for this instance or its host (`disableDataReporting`), and on CI systems. A report contains the error with its stack trace and technical context such as versions and platform, plus an anonymous installation ID.

For details and how to disable it, see the [Sentry plugin documentation](https://github.com/ioBroker/plugin-sentry#plugin-sentry). Error reporting requires js-controller 3.0 or newer.

## Requirements

- ioBroker js-controller >= 8.0.2
- ioBroker Admin >= 8.3.27 (the settings card is an Admin-8 component)
- Node.js >= 22

## Configuration

The settings hold a **list of calendars**. Each calendar has the settings the whole instance had
before, computes on its own and gets its own folder in the object tree — for example Germany Bavaria
schools, Austria banks and Germany North Rhine-Westphalia public holidays side by side in one instance.

Open a calendar to edit it. Its **name** and its **folder in the object tree** stand on top, below them the
guided card, worked through from top to bottom:

| Step              | Description                                                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location          | Country (207 available); state/province and region appear only for countries that have them. If country is left empty it is auto-detected from your ioBroker system settings. |
| Holiday types     | Public (default on), bank, school, optional and observance days.                                                                                                              |
| Bridge days       | Adds bridge days between a holiday and the weekend.                                                                                                                           |
| Excluded holidays | Pick individual holidays to exclude from detection.                                                                                                                           |
| Detected holidays | A live preview of the holidays the adapter will detect for the current selection.                                                                                             |

| Calendar list       | Description                                                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                | Shown on the folder. Empty means automatic: country · state · region, as far as chosen (e.g. "Germany · North Rhine-Westphalia").                          |
| Folder              | The folder's ID in the object tree. The adapter builds it from location and holiday types until you type your own, see [Calendar IDs](#calendar-ids).      |
| Add calendar        | A new calendar at the end of the list, starting like a new instance: no country (the system country applies), public holidays only.                        |
| Copy / Delete / ↑ ↓ | Copy takes every setting (name with "(copy)", an automatic ID with the next free number); delete takes effect on saving; the arrows change the order only. |

Before you save, a folder that would move shows in yellow under it and below the list, and a red box
right above the Save button lists every folder that moves or is deleted.

**Deleting datapoints:** a deleted calendar takes its folder with everything below it. Two options decide
what happens to a datapoint you record (history, sql, influxdb) or another adapter such as telegram uses:

| Setting                     | Description                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| Delete datapoints           | On (default): it is deleted too. Off: it stays, and the log names it.                                 |
| Delete the history data too | Shown when the option above is on: the values stored in history, sql or influxdb are deleted as well. |

## Calendar IDs

The ID says where a calendar applies and which holidays it holds: `<country>[-<state>][-<region>]-<types>`,
lower case, the types in the order public, bank, school, optional, observance — `de-by-school`, `at-bank`,
`de-nw-public`. A calendar that follows the system country starts with `system`. Where a state or region
code is only a number, its name stands instead: Styria (code 6) gives `at-steiermark-public`. Two calendars
with the same standard ID get `-2`, `-3` ….

This automatic ID follows: changing the country, state, region or holiday types changes it; bridge days,
exclusions and the name never do, and a `-2` stays even when its twin is deleted. **Your own ID** — type it
into the folder field, for example `grandma` — always stays, whatever else you change. Empty the field and the
adapter builds the ID again. An ID holds the letters a–z, digits and hyphens; other text is converted while you
type, and an ID that is taken gets a number. Every change of the ID moves the folder on saving, with its
values, rooms, functions, aliases and recording. Fixed paths in scripts you have to adjust yourself. Only a list
edited by hand in the instance object can hold an empty ID or one used twice — the calendar turns red, Save
stays locked, and **Build a new ID** fixes it.

## State Tree

```
public-holidays.0.
└── <calendar ID>.       one folder per calendar, e.g. de-by-public
    ├── today.
    │   ├── name         string    "Karfreitag" / "Good Friday"
    │   └── isHoliday    boolean   true / false
    ├── yesterday.
    │   ├── name         string
    │   └── isHoliday    boolean
    ├── tomorrow.
    │   ├── name         string
    │   └── isHoliday    boolean
    ├── dayAfterTomorrow.
    │   ├── name         string
    │   └── isHoliday    boolean
    └── next.
        ├── name         string    next holiday name (localized)
        ├── isHoliday    boolean   true when an upcoming holiday exists
        ├── date         string    "2026-12-25" (ISO date)
        └── daysUntil    number    days until holiday
```

When no holiday applies (e.g. today is not a holiday), the channel states are empty strings / false / 0.

**Update from 0.20.x:** the first start after the update takes the previous settings into the first
calendar, and the datapoints move into its folder — for example
`public-holidays.0.today.isHoliday` → `public-holidays.0.de-by-public.today.isHoliday`. Adjust the paths in
scripts and VIS.

## Bridge Day Algorithm

A bridge day is a single working day between two days off, at least one of them a holiday. With a
Saturday + Sunday weekend:

- Holiday on **Thursday** → Friday is a bridge day
- Holiday on **Tuesday** → Monday is a bridge day
- A weekday framed by two holidays → that day (Wednesday between Tuesday and Thursday, Tuesday between Monday and Wednesday)
- Holiday on **Wednesday** alone → no bridge day (two days missing)

The weekend is the country's own (Friday + Saturday in Israel, Saudi Arabia, Egypt, Bangladesh …). Only whole-day public and bank holidays start a bridge day. Bridge days appear in the state tree with the localized name matching the system language.

Holidays that last several days (New Year holidays in Russia, Chuseok, Tết, Eid …) count on every one of their days.

## Troubleshooting

**No holidays reported** — Check the log: it names the cause (no country, a system country without holiday data, or no holiday type enabled). Select a country in the adapter settings.

**Wrong holidays / missing regional holidays** — Check that the correct state/province is selected. Set log level to debug to see all detected holidays.

**Holiday not detected** — Some holidays are classified as `observance` rather than `public`. Enable the observance type in the holiday settings if needed.

## Changelog

<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### **WORK IN PROGRESS**

- New: Several calendars in one instance, each with its own country, state, region and holiday types — e.g. Germany Bavaria schools beside Austria banks.
- Changed: Each calendar has its own folder now. Example: public-holidays.0.today.isHoliday → public-holidays.0.de-by-public.today.isHoliday. Adjust paths in scripts and VIS.
- New: The folder of a calendar can have a name of your own. It always stays; empty the field and the adapter builds the name again.
- Changed: English holiday names use the typographic apostrophe (New Year’s Day instead of New Year's Day) — check scripts that compare names.
- Changed: Holidays carry the country's own names — "Christtag" and "Stefanitag" in Austria, "Stephanstag" in Switzerland, "Labor Day" in the US.
- Changed: Requires js-controller 8.0.2 and Admin 8.3.27, the current stable.
- Improved: An update or a changed calendar ID moves the datapoints into the new folder — values, recordings, rooms and functions stay with them.
- Changed: If you record with the sql adapter, restart it once after the update.
- New: Two settings decide what happens to a recorded datapoint when its calendar is deleted.
- Improved: A calendar list in the settings that cannot be read now shows a notification in the admin.
- Improved: An excluded holiday stays excluded when newer holiday data only changes the rule behind it.
- Changed: New holiday data now comes with an adapter update only, so the preview in the settings always matches the datapoints.
- Improved: Holiday data of date-holidays 3.40.1 — e.g. the Cook Islands' islands and Timaru and Buller in New Zealand now get their own holidays.
- Changed: The holiday type "School holidays" is now called "Days off school" — days on which schools are closed, e.g. the Day of Repentance in Bavaria. Its days stay the same.
- Fixed: Around New Year the preview in the settings also shows the holidays of the neighbouring year that the datapoints already carry.

### 0.20.0 (2026-10-02) — stable

- Changed: While a holiday lasting several days is running, the next holiday is its next day (day 2, day 3 …) instead of the following holiday.

### 0.19.0 (2026-10-02)

- Changed: New instances start switched off until you have set them up; existing instances keep running. The adapter now requires Admin 8.0.14, the current stable.
- Fixed: The settings card recognises a state or region stored with surrounding spaces, as the adapter itself always did, instead of showing it as no longer available.

### 0.18.0 (2026-09-25) — stable

- Fixed: Holidays lasting several days now count on every day (Russian New Year, Chuseok, Tết, Eid …); the next holiday skips the rest of the one running today.
- Fixed: Bridge days follow the country's own weekend (Friday and Saturday in Israel, Saudi Arabia, Egypt …) and come only from whole-day public and bank holidays.
- New: A single working day between two holidays is a bridge day too, e.g. 2 May in Poland or 7 December in Spain.
- Fixed: Excluding a holiday now excludes its substitute day as well, e.g. Boxing Day moved to the Monday.
- Fixed: The system country is recognised for the names of the first-run wizard (Korea, Vietnam, Serbia …); a country the adapter cannot use is named in the log.
- Fixed: The settings card shows holiday names in your language like the data points and previews the country detected from the system settings.
- Improved: The settings card lists countries in your admin language and keeps exclusions of holiday types you switched off.
- Changed: The bridge-day name in Russian and Ukrainian is now "День-мост" / "День-міст"; next.daysUntil uses the unit "d".
- Fixed: Error reporting via Sentry is active by default — the README and the documentation said otherwise.
- New: Holiday data for Uzbekistan.

### 0.17.0 (2026-09-15) — stable

- Fixed: Changing the country or the state in the settings now clears the narrower selection too — a leftover state code could silently publish another region's holidays.
- Fixed: Bridge days now carry their name in your language even for countries whose holiday data has no translation for it — they used to fall back to the English "Bridge day".
- Fixed: Without a configured country the adapter now publishes an empty result instead of leaving the last run's values standing.
- New: Errors during a run are reported to Sentry when error reporting is enabled in the ioBroker settings, so they can be fixed without a log file.

### 0.16.0 (2026-09-06)

- Fixed: Two holidays on one day could swap the reported name on their own with a data update. A fixed rule decides now — the name changes in 39 countries, among them Norway, Poland and Taiwan.
- Fixed: A day moved off a weekend no longer pushes aside the holiday that genuinely belongs on that date.
- New: Every data point now explains itself in the object tree, in your language.
- Fixed: Opening the settings marked them as changed when a stored state or province had vanished from the holiday data. The card points that entry out now instead.
- Fixed: A country written as a name instead of its code was rejected in the settings, although the same name worked when it came from the ioBroker system settings.
- Fixed: Refreshed holiday data — Belgian holidays now carry English names, and the entries for Albania and Andorra were corrected.
- Changed: Install the adapter from the ioBroker repository (stable or latest) — installing from GitHub is no longer supported.

[Older changelogs can be found there](CHANGELOG_OLD.md)

## Support

- [GitHub Issues](https://github.com/krobipd/ioBroker.public-holidays/issues) — bug reports, feature requests
- [ioBroker Forum](https://forum.iobroker.net/) — general questions

### Support Development

This adapter is free and open source. If you find it useful, consider buying me a coffee:

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support-ff5e5b?style=for-the-badge&logo=ko-fi)](https://ko-fi.com/krobipd)
[![PayPal](https://img.shields.io/badge/Donate-PayPal-blue.svg?style=for-the-badge)](https://paypal.me/krobipd)

---

## License

MIT License

Copyright (c) 2026 krobi <krobi@power-dreams.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

_Developed with assistance from Claude.ai_
