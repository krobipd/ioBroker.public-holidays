# Public Holidays

Public Holidays turns the calendar into data points: whether today is a holiday, what it is called,
what is coming next and how many days away it is. Everything is calculated **offline** on your own
system — there is no account, no API key and no internet connection involved.

## How it works

The adapter runs in **schedule mode**. It calculates once when it is started or when you save the
settings, and after that once a day at midnight, triggered by the ioBroker controller. Each run
writes its results and the process ends again — it does not stay in memory between runs.

The holiday data comes from the `date-holidays` library, which is shipped with the adapter and
covers 207 countries including their states, provinces and regions. New holiday data arrives with an
update of the adapter, so the preview in the settings and the data points always use the same data.

## Setup

1. Install the adapter from the ioBroker repository (stable or latest) and create an instance.
   Installing from a GitHub URL is not supported.
2. Open the instance settings. They hold a list of calendars; a new instance has one. Open a calendar:
   its **name** and its **folder in the object tree** stand on top, below them one guided card, worked
   through from top to bottom.
3. Save, then switch the instance on — a new instance starts switched off until it is set up. The
   adapter calculates immediately and writes its data points.

### Calendars

Each calendar has its own location, holiday types, bridge days and exclusions, computes on its own and
writes its data points into its own folder — for example Germany Bavaria schools, Austria banks and
Germany North Rhine-Westphalia public holidays side by side in one instance.

- **Add calendar** puts a new calendar at the end of the list. It starts like a new instance: no
  country (the system country applies), public holidays only.
- **Copy** takes every setting; the name gets "(copy)", and the adapter builds a new ID with the next free
  number. **Delete** removes the calendar from the list at once, without asking — it takes effect only when
  you save. The **arrows** change the order of the list only.
- **Name** is shown on the folder in the object tree. Left empty it is automatic: country · state ·
  region, as far as chosen — "Germany · North Rhine-Westphalia", "System country · Bavaria". Holiday types,
  bridge days and exclusions never go in. A name you type stays.
- **Folder in the object tree** stands below the name. The adapter builds its **ID** until you type your own
  into the field, for example `grandma`. Your own always stays, also when you change country, state, region or
  holiday types. Empty the field and the adapter builds the ID again. Allowed are the letters a–z, digits and
  hyphens; other text is converted while you type (`ä` becomes `ae`), and an ID that is taken gets a number.
  The line below the field always shows the folder that will be saved.
- **The automatic ID** says where a calendar applies and which holidays it holds:
  `<country>[-<state>][-<region>]-<types>`, lower case, the types in the order public, bank, school,
  optional, observance — `de-by-school`, `at-bank`, `de-nw-public`. A calendar that follows the system
  country starts with `system`. Where a state or region code is only a number, its name stands instead:
  Styria (code 6) gives `at-steiermark-public`. Two calendars with the same standard ID get `-2`, `-3` …. An ID another
  calendar of the list had before counts as used, too, because that calendar's recording goes on under it;
  a calendar may always go back to an ID of its own, and deleting it frees its IDs.
  Only a list edited by hand in the instance object can hold an empty ID or one used twice: the calendar
  turns red, Save stays locked, and **Build a new ID** fixes it. While such a list holds a damaged entry,
  the adapter deletes no folder and names the damage in the log.
- **When the ID changes**, the folder moves on saving, with its values, rooms, functions, aliases and
  recording. The automatic one changes with country, state, region and holiday types. Bridge days,
  exclusions and the name never move it, and a `-2` stays even when its twin is deleted; changing a
  setting back gives the saved folder back. Before you save, the move shows in yellow under the folder
  and below the list, and a red box right above the Save button lists every folder that moves or is
  deleted. Fixed paths in scripts you have to adjust yourself.
- **A deleted calendar** takes its folder with everything below it. The two options under **Deleting
  datapoints** decide what happens to a datapoint you record (history, sql, influxdb) or another adapter
  such as telegram uses: with **Delete datapoints** on (the default) it is deleted too, with it off it
  stays and the log names it; **Delete the history data too** also deletes its values stored in history,
  sql or influxdb.

**Update from 0.20.x:** the first start after the update takes the previous settings into the first
calendar, and the data points move into its folder — for example `public-holidays.0.today.isHoliday` →
`public-holidays.0.de-by-public.today.isHoliday`. Adjust the paths in scripts and VIS.

### Location

Pick your country. States/provinces and regions only appear for countries that have them — for
example Germany has states, Italy has numeric province codes.

If you leave the country empty, the adapter takes the country from your **ioBroker system settings**
(System settings → Main settings → Country). Both lists ioBroker stores a country from are
recognised — the system settings and the first-run wizard (up to Admin 8.0.14 the wizard spells
names differently, e.g. "Vietnam" instead of "Viet Nam") — and the card previews the detected
country. When that country has no holiday data (e.g. Qatar) or stands for several countries
("Serbia and Montenegro", "Netherlands Antilles"), the log says so and the adapter publishes an
empty result until you pick a country. Seven countries of the holiday data have no name in
ioBroker's list at all — Saint Barthélemy, Caribbean Netherlands, Curaçao, the Canary Islands,
Saint Martin, South Sudan and Sint Maarten: choose them on the card.

### Holiday types

Five types can be enabled independently:

| Type       | Meaning                                                                              |
| ---------- | ------------------------------------------------------------------------------------ |
| Public     | Statutory public holidays. Enabled by default.                                       |
| Bank       | Days on which banks and public offices are closed but which are not public holidays. |
| School     | Days on which schools are closed — e.g. the Day of Repentance in Bavaria.            |
| Optional   | Days that are a holiday only for parts of the population.                            |
| Observance | Commemorative days that are not days off — e.g. Mother's Day.                        |

The school holidays of a country are not included. Only for Victoria (Australia) and Israel does the
holiday library list entries of several days among the days off school.

If two holidays fall on the same day, three rules decide which name is reported, in this order:

1. the higher-ranking type wins, in the order of the table above,
2. a holiday that genuinely belongs on that day beats one that was only moved there off a weekend,
3. and if that still ties, a fixed internal ordering decides.

All three are unambiguous, so the name stays the same across data updates. Until version 0.15.1 a
tie was settled by whichever holiday the data happened to list first, which could change silently
with a data update — in 42 countries, among them Norway, Poland, Romania, Serbia and Taiwan.

> If you switch **all** types off, the adapter reports no holidays at all — the settings card and
> the log both say so.

### Holidays that last several days

Some holidays last several days — the New Year holidays in Russia, Chuseok in Korea, Tết in
Vietnam, Eid in many countries. Every one of those days counts: `today.isHoliday` is true on each of
them. `next` shows the next holiday day — while a holiday is running, that is its next day (day 2,
day 3, …), nothing is skipped. A holiday that begins on the evening before (Jewish and Islamic days begin at dusk) counts
from its first full day.

### Bridge days

A bridge day is a single working day squeezed between two days off, at least one of them a holiday
— taking it off bridges the gap to the weekend or to the next holiday. With the option enabled the
adapter adds them as holidays in their own right, named "Bridge day" in your ioBroker system
language. With a Saturday + Sunday weekend:

- a holiday on **Thursday** → the **Friday** becomes a bridge day,
- a holiday on **Tuesday** → the **Monday** becomes a bridge day,
- a weekday framed by two holidays becomes a bridge day — a Wednesday between Tuesday and
  Thursday, a Tuesday between Monday and Wednesday (e.g. 2 May in Poland).

The weekend is your country's own: where it falls on Friday and Saturday (Israel, Saudi Arabia,
Egypt, Bangladesh …) a Wednesday holiday bridges the Thursday, and a Friday is never a bridge day.
Only public and bank holidays that last the whole day start a bridge day — observances, days off
school, optional holidays and part-day entries such as Christmas Eve from 14:00 do not. A Wednesday holiday
alone creates none with a Saturday + Sunday weekend: reaching the weekend would need two days off. A
bridge day never overwrites a real holiday, and it never creates further bridge days; a day that
carries only a holiday of a type you switched off counts as a working day.

### Excluded holidays

Some holidays are irrelevant for a given household — you can exclude individual entries. The list
offers exactly the holidays of your selected location and enabled types, so what you can exclude is
what the adapter would otherwise report.

Excluding a holiday also excludes its substitute days — the day a holiday is moved to when it falls
on a weekend (Boxing Day to the Monday, for example); the list therefore offers the holiday only. An
exclusion of a holiday type you switched off is kept and shown apart: it acts again as soon as the
type is back on.

An exclusion is stored by an internal id derived from the holiday's calculation rule. If a later
data update only changes that rule, the holiday stays excluded as long as it is unambiguously the same
one. If that is not clear, the adapter guesses nothing: the holiday counts again, and a warning in the
log names the entry, so you can exclude the holiday anew. An entry that no area of the country has any
more is named in the log as well. The settings card shows every entry your location does not have as a
removable chip under the selection list.

Exclusions are applied **before** bridge days are worked out, so excluding a Thursday holiday also
removes the Friday bridge day that came with it.

### Detected holidays

The bottom of the card previews the holidays the adapter will detect for the current year with your
current settings — including bridge days and minus your exclusions. Around New Year it adds the
holidays of the neighbouring year that the data points already carry (1 January as the next holiday,
for example), shown with their year. It is built by the same functions the adapter uses and names
holidays in the ioBroker system language like the data points, so what you see is what you get. With
no country chosen it shows the detected system country.

## Data points

Every calendar writes the same data points below its folder, `public-holidays.0.<calendar ID>.`:

| Data point                                             | Type             | Meaning                                                                        |
| ------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------ |
| `today.name`                                           | string           | Name of today's holiday, empty on a normal day                                 |
| `today.isHoliday`                                      | boolean          | Whether today is a holiday                                                     |
| `yesterday.name` / `yesterday.isHoliday`               | string / boolean | Same for yesterday                                                             |
| `tomorrow.name` / `tomorrow.isHoliday`                 | string / boolean | Same for tomorrow                                                              |
| `dayAfterTomorrow.name` / `dayAfterTomorrow.isHoliday` | string / boolean | Same for the day after tomorrow                                                |
| `next.name`                                            | string           | Name of the next upcoming holiday                                              |
| `next.isHoliday`                                       | boolean          | Whether an upcoming holiday was found at all                                   |
| `next.date`                                            | string           | Its date as `YYYY-MM-DD` — machine-readable, unaffected by your display format |
| `next.daysUntil`                                       | number           | Days until that holiday                                                        |

All data points are read-only, and each one carries a short explanation in your language that you
can read in the object tree. `next` looks strictly ahead: a holiday that is today appears in
`today`, not in `next`; the next day of a holiday running today is `next`.

The names of the channels and data points follow your ioBroker system language and are refreshed on
every run — including on installations that were updated rather than newly installed. If you rename
one of these data points by hand, the adapter will overwrite it again.

## Language

Holiday names are shown in your ioBroker system language when the holiday data provides that
language, otherwise in English — on the data points and in the card's preview alike. Eleven
languages are supported: German, English, Spanish, French, Italian, Dutch, Polish, Portuguese,
Russian, Ukrainian and Chinese. Where a country has its own names in your language, those are used:
"Christtag" and "Stefanitag" in Austria, "Stephanstag" in Switzerland, "Labor Day" in the United States.
Country names in the card follow the language of the admin page.

## Troubleshooting

**No holidays are reported at all.**
Check the log. "No country configured" means neither the adapter nor the ioBroker system settings
provide a country. "System country '…' has no holiday data" / "… covers several countries" / "… is
not recognized" names the system country the adapter could not use — pick a country on the card.
"No holiday type is enabled" means every type checkbox is off.

**The state or region I configured seems to be ignored.**
An unknown state or region silently falls back to the broader level. The adapter detects this and
warns: "State 'XX' is unknown for YY — using country-level holidays". Pick the entry from the
dropdown rather than typing it. If a data update removed the entry you had stored, the settings
card points it out above the dropdown and leaves your configuration untouched until you pick a new
one. An area the holiday library cannot compute correctly is not offered on the card. If a calendar
already has one, the adapter uses the broader area's holidays and says so in the log and on the card.

**The day changes a few hours early or late.**
The days follow the clock of the ioBroker host. A Docker container without a time zone runs on UTC
— set `TZ` for the container. With debug logging the adapter names a host time zone that is not one
of the country's.

**On the day daylight saving time starts, the values stay on the previous day.**
In a few time zones the clock skips midnight when daylight saving time starts (Chile, Cuba, Egypt,
Lebanon, the Azores). The midnight run does not happen that day; the values of the previous day stay
until the next run.

**A holiday is missing or appears unexpectedly.**
Enable the matching holiday type — some days count as observances rather than public holidays, and
this can change with a data update. Also check your exclusion list.

**An exclusion stopped working after an update.**
The holiday's calculation rule changed in the data and it is not clear which holiday is meant. The
adapter warns about stale exclusions on every run; remove the chip in the settings and pick the holiday
again.

**The log shows `Connection is closed.` around midnight.**
This comes from the ioBroker controller shutting the adapter down, not from the adapter itself. It
is harmless; the run has already written its data points at that point.

## Privacy

The holidays are calculated offline on your own system — the adapter makes no network request for
them.

Error reporting via Sentry is active by default; what it sends and how to switch it off is described in the [Sentry section of the main README](../../README.md#sentry--error-reporting).
