# CLAUDE.md — ioBroker.public-holidays

> Belege, Messungen und Verlauf jeder Entscheidung: `.claude/dev-history.md` (lokal, gitignored).

## Projekt

**ioBroker Public Holidays** — Offline-Feiertagserkennung für alle Länder der Bibliothek `date-holidays` (die Zahl
bewacht `country-count.test.ts`) mit Brückentagen. Schedule-Mode (`allowInit: true`): rechnet bei Start und
Config-Änderung, js-controller triggert täglich um Mitternacht per Cron, danach `this.stop()`.

- **GitHub:** https://github.com/krobipd/ioBroker.public-holidays · **npm:** `iobroker.public-holidays` (Zugang
  2026-05-24; Jey-Cee 0.0.x, krobi ab 0.1.0).
- **Runtime-Deps:** `@iobroker/adapter-core`, `date-holidays` (ISC + CC-BY-SA-4.0). Eine Installation nutzt die
  mitgelieferte Kopie (Entscheidung 26). Die Fassung wählt `npm run update:date-holidays`: die neueste, deren
  `engines.node` den eigenen Node-Boden erfüllt; Wächter `date-holidays-currency.test.ts` (Boden, Karten-Pin,
  mitgelieferte Kopie). date-holidays 4.x (npm `latest`) verlangt Node 26 und bricht die CI (engine-strict); bis der
  Boden dort ist, gilt der npm-Tag `release-3`; auch der Release-Lauf misst jede Fassung am Node-Boden (Werkbank-Runde 204).
- **Test-Setup:** gemeinsame Testhilfe `test/helpers.ts` (nicht unter `src/` — dort zählte sie als Produktivcode).

## Architektur

```
src/main.ts                   → onReady: Übersetzungen → Einstellungs-Migration (die Schlüssel von 0.20.x als erster
                                Kalender) → Instanz-Reparatur → Kalenderliste lesen (kaputt → nichts ändern) → unfertigen
                                Umzug fortsetzen (resumeMoves) → eigenen Baum lesen (KnownObjects) → Ordner abgleichen
                                (Löschen, Umziehen) → je Kalender rechnen, Ordner auffrischen, States publizieren → EINE
                                Zusammenfassung → stop(); ein gescheiterter Start endet über failStart (Code 11 mit
                                Meldung bei falschen Einstellungen, sonst 6); die zusammengesetzten Logtexte liefert run-messages
src/lib/holiday-shared.ts     → der EINE Eingang zu allem, was Runtime UND Karte gleich sehen müssen; er reicht nur die Themen-Dateien
                                weiter. Beide Seiten importieren ihn, nie eine Themen-Datei (die K3-Wächter hängen an ihm); die
                                Themen-Dateien importieren nur einander (landen in zwei Bündeln); Wächter single-source.test.ts
  calendar-settings.ts        → Leser der Einstellungen (Trim, readScope), Typen, Scope-Code-Regeln (sameCode, isLoadableScopeKey)
  calendar-days.ts            → Kalenderschlüssel, Datumsformate, die Tage eines Feiertags (expandHolidayDays)
  bridge-days.ts              → Wochenende je Land, Brückentag-Regel
  holiday-names.ts            → Sprachregel, Brückentag-Namen
  holiday-ids.ts              → toHolidayId, Abwahl-Regeln (substituteBases, currentExcludes), Gebiete eines Landes (countryAreas)
  day-list.ts                 → beats, Tagesliste über das Drei-Jahres-Fenster (buildScopeDays → buildDayMap → addBridgeDays), welche
                                Tage davon heute publiziert werden (publishedDays)
  calendar-records.ts         → Kalenderliste: Leser, Schaden (listDamage), belegte Kennungen (takenIds), treeCalendars
  calendar-naming.ts          → Kennungs-Slug, Standard-Kennung und -Name
  calendar-folders.ts         → Ordner-Regel (planFolders, sharesRecording: was umzieht, was geht — Lauf und roter Kasten der
                                Karte; ob ein Ziel frei ist, prüft der Umzugs-Master)
src/lib/calendars.ts          → die Einstellungen von 0.20.x als erster Kalender (takenOverList), Kalender-Scope, Ordnername, gültige
                                Kalender (ungültige oder doppelte Kennung → übersprungen und gewarnt)
src/lib/calendar-tree.ts      → Kalenderordner (folder mit native.uid) gegen die Liste nach `planFolders`: Ordner ohne
                                Kalender → Flotten-Löschung, Ordner mit neuer Kennung und der 0.20.x-Baum (→ Ordner des
                                ersten Kalenders, uid c1) → Flotten-Umzug `moveDatapoints` als EINE Liste (Kette und Tausch
                                ordnet der Master); danach je Kalender sein Platz aus dem wirklichen Baum (`homes`: alter
                                Ordner bei `blocked`, einzelne Kanäle außerhalb, keiner bei belegt oder offen); die offenen
                                Umzüge aus `resumeMoves` (`openMoves`) sind vorher ausgesondert
src/lib/holiday-engine.ts     → date-holidays-Wrapper: Instanz, Ergebnis today/next, Stale-Exclude-Prüfung (teure
                                Länder-Aggregation nur bei fehlendem Scope-Treffer), Scope-Diagnose, Debug-Liste
src/lib/run-messages.ts       → die zusammengesetzten Logtexte eines Laufs als reine Funktionen (Systemland, Scope, Zeitzone,
                                verwaiste Abwahl, übersprungene Kalender, Zusammenfassung); die Zeile je Umzug schreibt der Master
src/lib/country-codes.ts      → Admin-Ländernamen beider Listen → Code, resolveCountryName mit Grund (IMPORT-FREI)
src/lib/country.ts            → resolveCountry gegen die installierten date-holidays-Daten
src/lib/config.ts             → rohes native → AdapterConfig
src/lib/system-config.ts      → system.config (Land, Sprache, Datumsformat) mit Rückfall und Warnung
src/lib/state-publisher.ts    → je Kalender Ordner + 17 Objekte (Tabelle CALENDAR_OBJECTS) schreiben, nur wenn der gelesene
                                Baum sie nicht schon trägt; Altbestand räumen; 12 States je Kalender gegen EIN Sammel-Lesen
                                vergleichen und nur Änderungen schreiben
src/lib/log-text.ts           → oneLine / errLine (Fehlertext auf einer Logzeile)
src/lib/i18n.ts · types.ts
src/lib/                      → Flotten-Master, bytegleich, hier nie ändern: adapter-fake (nur Tests), datapoint-move, enum-carry,
                                err-text, known-objects, native-key-migration, object-removal, start-failure
src-admin/                    → Admin-8-Karte (Module-Federation-Remote, guiApi 2), zwei Mounts: CalendarsConfig.tsx
                                (ConfigGeneric-Mount der Liste, EINE Ganzschreibung, eine leere oder doppelte Kennung
                                einer handbearbeiteten Liste und ein beschädigter Eintrag sperren Speichern) + TreeChanges.tsx (roter Kasten über
                                Speichern: was umzieht, was gelöscht wird); CalendarList.tsx (Akkordeon je Kalender:
                                Name und Ordner als Felder, Umzugshinweis, „Kennung neu bilden“, Knöpfe) +
                                TreeChangesBox.tsx (der rote Kasten) + naming-context.ts (date-holidays und Länderliste der
                                Karte, einmal) + mount-props.ts (Systemeinstellungen und Namensraum beider Mounts) +
                                calendar-list.ts (pure Listenlogik, treeChanges wie der Lauf) + HolidayPanel.tsx (die Karte
                                eines Kalenders) + Tiers.tsx (die fünf Stufen) + scope-options.ts / exclude-options.ts (pure
                                Logik auf holiday-shared) + scoped-holidays.ts (eine Gebiets-Konstruktion)
admin/custom/                 → gebauter Karten-Bau, git-getrackt (`npm run build:admin`)
scripts/check-date-holidays.mjs → Entwickler-Werkzeug `npm run update:date-holidays` (neueste Fassung für den Node-Boden: Wurzel + Karten-Pin + gleiche Unterpakete + Test + Neubau); die Fassung wählt `src/lib/date-holidays-version.ts` (`newestRunningOn`, IMPORT-FREI, auch der Wächter zu P-01 fragt sie, der Lauf nicht)
src/lib/date-holidays-releases.json → alle Freigaben von date-holidays mit ihrem `engines.node`, geführt vom Werkzeug darüber; eine neuere als `verified` in upstream.json hält es an; der Wächter zu P-01 prüft daran die ausgelieferte Fassung ohne Netz
test/date-holidays-tree.mjs → die Pakete, mit denen date-holidays rechnet, aus einer Lock-Datei (Werkzeug und Wächter)
```

## Design-Entscheidungen

1. **Schedule-Mode statt Daemon** — ein Lauf je Tag braucht keinen Prozess dazwischen.
2. **date-holidays ist die einzige Engine, offline** — die Daten-Lizenz ist CC-BY-SA-4.0 (SPDX des Pakets seit 3.38.1).
3. **Runtime und Karte lesen die Einstellungen und bauen die Tagesliste mit denselben Funktionen aus `holiday-shared.ts` (`buildScopeDays`, `publishedDays`, Leser, Scope-Code-Regeln)** — die Vorschau zeigt, was publiziert wird, und kann nicht auseinanderlaufen: das laufende Jahr und aus einem Nachbarjahr nur, was heute in den Datenpunkten steht (Werkbank-Leitung 2026-12-29). `buildScopeDays` setzt auch die Sprache der Feiertage und den Namen des Brückentags, beide Seiten geben nur die Systemsprache hinein.
4. **Mehrtägige Feiertage zählen an jedem Tag, an dessen Mittag (Ortszeit) sie noch laufen; der Vorabend zählt nicht** — date-holidays führt sie als EINEN Eintrag mit Dauer.
5. **`next` zeigt den nächsten Feiertagstag nach heute; läuft ein mehrtägiger Feiertag, ist das sein nächster Tag (Tag 2, Tag 3 …), nichts wird übersprungen** — krobi 2026-10-02 (Register K5); der heutige Tag selbst steht in `today`.
6. **Brückentag = einzelner Arbeitstag zwischen zwei freien Tagen, mindestens einer davon ein Feiertag des Saatjahres** — Wochenende je Land (date-holidays-Daten vor CLDR), Auslöser nur ganztägige public/bank.
7. **Ein Exclude trifft seine Ersatztage mit; ein Ersatztag wird nur eindeutig oder über den Namen zugeordnet** — eine falsche Zuordnung risse fremde Tage mit. Schreibt ein Daten-Update nur die Regel um, wirkt der Exclude unter der neuen Kennung weiter (`currentExcludes`: das Gebiet liefert die alte Kennung nicht mehr, genau ein Feiertag hat denselben Datumsteil, und die alte Regel gilt in keinem anderen Gebiet); sonst wird nichts geraten, und das Log warnt, wenn das ganze Land die alte Kennung nicht mehr kennt, ein nicht abgewählter Feiertag auf demselben Datum oder unter demselben Namen steht oder bei einer Region nur noch ihr Bundesland den alten führt (`unmatchedExcludes`) — krobi 2026-12-23 11:29, 11:59.
8. **Kollision auf einem Datum: Typ-Priorität, dann echter Feiertag vor Ersatztag, dann kleinere ID** — alle drei total, der Name hängt nie an der Lieferreihenfolge.
9. **Leere Typ-Auswahl heißt überall „keine Feiertage"** — nie still „alle".
10. **Landeserkennung kennt beide Admin-Namenslisten und nennt den Grund, wenn sie scheitert** — der Einrichtungsassistent bis Admin 8.0.14 speichert eigene Namen.
11. **`I18n.init` zuerst, dann räumt der Flotten-Helfer `migrateNativeKeys` obsolete Einstellungsschlüssel, `repairInstanceObject` nur noch `mode` + `supportedMessages` (auf `null`)** — jede Instanz-Schreibung ist ein Neustart, danach `stop()` + return.
12. **`onUnload` setzt den Stopp-Merker und ruft `callback()` erst nach dem letzten Schreiben eines noch laufenden Laufs (`running`)** — was danach geschrieben wird, erreicht die Datenbank nicht mehr; ein Stopp während des Starts ist kein Startfehler (`failStart`). Der Lauf wartet nie auf einen Zeitgeber (`reportRemovals` statt `delay`): Ein `delay` endet nach Beginn eines Stopps nicht mehr.
13. **Die Objekte jedes Kalenderordners schreibt der Lauf selbst (Manifest ohne `instanceObjects`), und nur wenn der einmal gelesene Baum (`KnownObjects`) sie nicht schon trägt** — die Ordner hängen an den Einstellungen.
14. **Die Karte schreibt die ganze Kalenderliste in EINER Ganzschreibung (`writeList`)** — `ConfigGeneric.onChange` kopiert `props.data` je Aufruf.
15. **Ein beim Öffnen verwaister Wert wird gezeigt, nie automatisch geschrieben** — sonst bewaffnet das bloße Öffnen den Speichern-Knopf.
16. **Die Tage folgen der Host-Uhr; eine abweichende Host-Zeitzone steht nur im Debug-Log** — Rechnen in der Landeszeit wäre bei einem UTC-Container falscher.
17. **Ein Gebiet, das date-holidays nicht richtig berechnen kann (Mischschreibung des Schlüssels), bietet die Karte nicht an (`offeredOptions`); ist es schon eingestellt, sagen es Log und Karte** — krobi 2026-12-17 09:00; die Bibliothek fällt dort still auf das Elterngebiet zurück.
18. **Neue Instanzen starten deaktiviert (`common.enabled: false`)** — Paket-Check `instance-enabled`; bestehende Instanzen behalten ihre Einstellung.
19. **Die zwölf States je Kalender sind schreibgeschützt und werden im Speicher gegen EIN Sammel-Lesen verglichen** — `setStateChangedAsync` liest jeden State einzeln (Ressourcen-Prüfung des Inventars).
20. **Mehrere Kalender je Instanz, auch mehrere desselben Landes; jeder rechnet für sich und schreibt in seinen Ordner `<Kennung>`, die uid in `native` bindet Ordner und Kalender** — krobi 2026-11-20 22:43 (Konzept abgenommen), Bau 22:59.
21. **Den Ordnernamen eines Kalenders bildet der Adapter aus Standort und Feiertagsarten, zum Beispiel ‚de-by-public‘. Ändert der Nutzer Standort oder Feiertagsarten, ändert sich dieser automatische Ordnername mit. Hat der Nutzer den Ordnernamen in den Einstellungen des Adapters selbst geändert, bleibt er immer so, bis der Nutzer ihn wieder ändert oder löscht; nach dem Löschen bildet ihn wieder der Adapter. Bei jeder Änderung des Ordnernamens ziehen die Datenpunkte mit um. Auch der Name des Kalenders ist frei wählbar. Bleibt er leer, besteht er aus Land, Bundesland und Region, sonst nichts.** — krobi 2026-12-25 18:58, Satz angenommen krobi 2026-12-25 19:11. Aufbau: `<land|system>[-<gebiet>][-<region>]-<arten>`, ein reiner Zahlen-Code wird zum Gebietsnamen, Gleichstand `-2`; zurück auf dem gespeicherten Stand gilt wieder die gespeicherte automatische Kennung. Eigene Kennung = `idAuto: false` am Eintrag, ohne den Vermerk ist sie automatisch (auch nach der Übernahme aus 0.20.x). Belegt ist jede Kennung, die ein ANDERER Kalender der Liste trägt, gespeichert trug oder früher trug (`takenIds`, Vermerk `formerIds` am Eintrag; er steht auch in `native` des umgezogenen Ordners, weil der Eintrag beim Löschen verschwindet, Entscheidung 22), dazu immer die Kanalnamen des 0.20.x-Baums (`OLD_ROOT_CHANNELS`); auf die eigene frühere darf er zurück. Unter einer früheren Kennung läuft die Aufzeichnung des anderen Kalenders weiter (Werkbank-Leitung 2026-12-25). „Kennung neu bilden“ erscheint nur bei einer ungültigen oder doppelten Kennung aus einer von Hand bearbeiteten Liste und macht sie automatisch.
22. **Ein Ordner folgt der uid seines Kalenders (Entscheidung 20): neue Kennung → Umzug nur über den Flotten-Umzugs-Master (`moveDatapoints`, `resumeMoves` beim Start), nie mit eigenem Code; gelöschter Kalender → Flotten-Löschung mit den zwei Löschoptionen, außer ein Kalender ohne eigenen Ordner trägt jetzt seine Kennung und war selbst überall, wo der Ordner früher lag (`mayTakeOver`, sonst zeichneten zwei Kalender in eine Reihe auf); was dabei nicht gehen darf, belegt die Kennung; teilt der Rest eines gelöschten Kalenders eine heutige oder frühere Kennung mit einem Ordner, der bleibt, bleibt auch er, mit Warnung (`sharesRecording`, sonst löschte die Flotten-Löschung die Aufzeichnung des lebenden mit); der Baum von 0.20.x zieht in den Ordner des ersten Kalenders (uid c1) und geht ohne ihn über die Flotten-Löschung; Lauf und roter Kasten der Karte rechnen mit denselben Regeln (`planFolders`, `sharesRecording`); stehen Wurzelkanäle von 0.20.x neben dem eigenen Ordner, füllen sie nur auf, was dort fehlt (`fill`), in den Ordner eines gelöschten Kalenders gehen sie nie; ist das Ziel belegt (`blocked`), lebt der Kalender unter seiner alten Kennung weiter; unter den Kennungen eines offenen Umzugs wird nichts angelegt, umgezogen oder gelöscht, und sein Ordner ist der, an dem der Umzug gerade liegt, nie das Ziel** — Umzug als Flottenstandard krobi 2026-11-20 23:08, Werkbank Antwort 99eb2a0a9bce; Vermerk am Ordner: „iobroker“ 2026-12-25.
23. **Die Einstellungen von 0.20.x werden beim ersten Start zum ersten Kalender (`migrateNativeKeys`, eine Schreibung, Neustart): er ersetzt nur die unberührte Vorgabe an ihrem Platz, fehlt sie, kommt er ans Ende, einen vom Nutzer geänderten ersten Kalender lässt er stehen (`takenOverList`, immer die ganze Liste); das Update warnt per `common.messages`** — krobi 2026-11-20 22:43 „aktuelle datenbäume werde beim update auf ihre settings umgezogen dazu gibs dann auch eine warnung beim update“.
24. **Eine unlesbare Kalenderliste ändert nichts am Baum und beendet den Start als Einstellungsfehler (`SettingsError` → `failStart`: eine error-Zeile, Meldung `userActionRequired`, Code 11); ein beschädigter Eintrag (kein Datensatz, uid fehlt oder doppelt, `listDamage`) bindet keinen Ordner, und solange einer da ist, wird nichts gelöscht, das Log nennt ihn, die Karte sperrt Speichern und vergibt auf Knopfdruck neue uids (`repairUids`); eine uid wird nie zweimal vergeben (`nextUid`); eine ungültige oder doppelte Kennung überspringt nur ihren Kalender, sein Ordner bleibt; wer in diesen Ordner wollte, schreibt in seinem alten weiter, ein neuer Kalender ohne eigenen Ordner wird übersprungen, auch an einem Ordner ohne uid** — sonst löschte ein kaputter Eintrag fremde Ordner (Flottenstandard „Umziehen“ Punkt 3 und 8, krobi 2026-12-23 13:35); der Abschluss folgt dem Flotten-Startfehler-Standard (krobi 2026-11-11 23:32).
25. **Feiertagsnamen in der Systemsprache, wo das Land sie führt in dessen eigener Form (`de-at`, `de-ch`, `en-us`), sonst Englisch (`pickHolidayLanguages`)** — krobi 2026-12-23 11:29; die Laufzeit und die Vorschau der Karte bekommen sie von `buildScopeDays` gesetzt, die Abwahl-Liste der Karte fragt sie selbst.
26. **date-holidays reist samt seinen Unterpaketen im eigenen npm-Paket mit (`bundleDependencies`), in genau den Fassungen der Karte** — krobi 2026-12-23 11:29: Vorschau und Ergebnis rechnen mit denselben Daten, neue kommen nur mit einem Adapter-Update; Wächter `date-holidays-currency.test.ts`.

<!-- core-decisions:begin (generated from the sealed register — change only through the Werkbank) -->

## Core decisions (sealed)

krobi's decisions for this adapter. The register with his verbatim words lives in the locked Werkbank tool tree; a change is a request to the Werkbank, never an edit here. Each guarded rule has a test under `src/decisions/`.

- **P-01** Every release ships the newest version of the holiday library that runs on the ioBroker standard valid at that time inside the adapter package. The settings page computes with exactly the same version. New holiday data arrives only with an adapter update.
- **P-02** Every datapoint is always there; no setting creates or omits single datapoints.
- **P-03** The log line names the next holiday's date in the system's date format; the datapoint `next.date` stays machine-readable (ISO).
- **P-04** Every run writes one summary with the next holiday to the log, at level info.
- **P-05** public-holidays is a purely offline holiday adapter (date-holidays) with no online calendar, school holidays or ICS subscriptions; it connects nowhere and therefore has no connection datapoint.
- **P-06** In the system language, holidays carry the names customary in the country when the holiday library knows them, for example 'Christtag' in Austria.
- **P-07** An excluded holiday stays excluded when new data only changes its rule and it is unambiguously the same one. If that is not clear, nothing is guessed and the adapter reports it in the log.
- **P-08** The adapter builds a calendar's folder name from its location and holiday types, for example 'de-by-public'. When the user changes the location or the holiday types, this automatic folder name changes too. Once the user has changed the folder name in the adapter's settings, it always stays that way until the user changes or clears it; after clearing, the adapter builds it again. The datapoints move along with every change of the folder name. The calendar's name is free to choose as well. Left empty, it consists of country, state and region, nothing else.
- **K1** One run a day (schedule mode), no long-running process.
- **K2** date-holidays is the only data source, offline.
- **K3** The admin card and the adapter compute with the same functions; the preview shows exactly what is published.
- **K4** A holiday counts on every calendar day it covers, even when it starts in the afternoon; a multi-day holiday counts on each of its days; a start on the evening before does not make that day a holiday.
- **K5** `next` shows the next holiday day; while a multi-day holiday runs, that is its next day too (day 2, day 3, …), nothing is skipped.
- **K6** A bridge day is a single working day between two days off, at least one of them a holiday; the weekend follows the country.
- **K7** An excluded holiday takes its substitute days with it; a substitute is matched only when unambiguous or by name.
- **K8** When two holidays fall on one date, the type rank decides, then a real holiday before a substitute day, then the id.
- **K9** No holiday type selected means no holidays, never silently all.
- **K10** Country detection knows both admin name lists and names the reason when it fails.
- **K11** Start order: translations, cleanup of old settings, instance repair; every repair means a restart.
- **K14** The card writes several fields in one write.
- **K15** A value orphaned on opening is shown, never saved automatically.
- **K16** The days follow the server clock; a different time zone shows only in the debug log.
- **K17** A country or area date-holidays cannot compute correctly is left out: the settings card does not offer it. If a calendar already has it, the adapter says so in the log and on the card.

<!-- core-decisions:end -->

## State Tree

Je Kalender ein Ordner `<Kennung>` (`folder`, Name = Kalendername, `native.uid`) mit 4 Tages-Kanälen × (name, isHoliday)
und next × (name, isHoliday, date, daysUntil `unit: d`) = 12 States, 17 Objekte. Das Manifest trägt keine `instanceObjects`.

## Tests

- **Wurzel-Suite** (`vitest.config.mts`, Flotten-Master): Engine, geteilte Logik gegen echte Daten (`holiday-days`,
  `bridge-days-real-data`, `holiday-shared`), Logtexte (`run-messages`), Landesnamen beider Admin-Listen
  (`country-resolution`), Orchestrierung über einen Stub mit Datenbank-Semantik (`main.test.ts`: die Tests lösen
  `ready`/`unload` über die registrierten Handler aus; JSON-Merge, Kopien, Schreibzähler), Umzug im Start und am Baum
  auf dem Flotten-`FakeAdapter` (`main-tree.test.ts`, `calendar-tree.test.ts`: 0.20.x-Baum, neue Kennung, Kette,
  Ring, belegtes Ziel und offener Umzug über mehrere Starts, kaputte Liste, zweiter Start ohne Schreiben), Läufe gegen
  eine erfundene Bibliothek (`main-library.test.ts`: Abwahl, wenn ein anderes Gebiet beteiligt ist, nicht berechenbare Gebiete), Wächter (`single-source`,
  `instance-objects-reach`, `country-count`, `date-holidays-currency`).
- **Karten-Suite** (`src-admin/vitest.config.ts`, Flotten-Master, jsdom, gegen die echte `ConfigGeneric`):
  `CalendarsConfig.test.tsx` (Liste, Ordnerfeld, „Kennung neu bilden“, Umzugs- und Löschhinweise) plus die
  Logik-Tests der Karte (`calendar-list`, `scope-options`, `exclude-options`, `card-parity` = Vorschau gegen
  Runtime Tag für Tag) — sie liegen neben der Karte, der Nadel-Harness schickt Karten-Nadeln an
  diese Suite. `npm run test:admin` = `check:admin` (typprüft die Tests mit) + Lint + Suite; braucht `build:admin` davor.
- **Objekt-Inventar** (`test/inventory.js`, Flotten-Vorlage): ein Kalender DE/BY (`de-by-public`); `waitForAdapterWork`
  wartet auf `de-by-public.next.daysUntil > 0`, den Wert, den nur ein vollständiger Lauf mit Land schreibt; `MOVES`
  nennt den Umzug der zwölf States. `next.daysUntil` hängt am Datum, darum läuft der Adapterprozess dort ab dem Zeitpunkt
  aus `test/fixed-clock.json` (Haken `test/fixed-clock-hook.cjs` in `FIXTURE_HOOKS`, Beleg `test/unit-values.json`).
- **Mutationen:** die Nadeltabelle `mutations_publicholidays.py` des Flotten-Harness ist HANDGEPFLEGT
  (der Plan ist veraltet, nie `build_mutations.py`); Nadeln auf Flotten-Mastern liegen in `mutations_tooling.py`.
