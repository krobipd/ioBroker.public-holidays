# Feiertage

Public Holidays macht aus dem Kalender Datenpunkte: ob heute ein Feiertag ist, wie er heißt, welcher
als Nächstes kommt und in wie vielen Tagen. Alles wird **offline** auf dem eigenen System berechnet —
ohne Konto, ohne API-Schlüssel, ohne Internetverbindung.

## Wie der Adapter arbeitet

Der Adapter läuft im **Zeitplan-Betrieb**. Er rechnet einmal beim Start und beim Speichern der
Einstellungen, danach täglich um Mitternacht, ausgelöst vom ioBroker-Controller. Jeder Durchgang
schreibt sein Ergebnis, danach endet der Prozess wieder — zwischen zwei Durchgängen belegt der
Adapter keinen Speicher.

Die Feiertagsdaten stammen aus der mitgelieferten Bibliothek `date-holidays`, die 207 Länder samt
Bundesländern, Kantonen, Provinzen und Regionen abdeckt. Neue Feiertagsdaten kommen mit einem Update
des Adapters, damit die Vorschau in den Einstellungen und die Datenpunkte immer dieselben Daten nutzen.

## Einrichtung

1. Adapter aus dem ioBroker-Repository (stable oder latest) installieren und eine Instanz anlegen.
   Eine Installation über eine GitHub-Adresse wird nicht unterstützt.
2. Die Instanz-Einstellungen öffnen. Sie enthalten eine Liste von Kalendern; eine neue Instanz hat einen.
   Einen Kalender aufklappen: Oben stehen sein **Name** und sein **Ordner im Objektbaum**, darunter eine
   geführte Karte, die von oben nach unten durchgearbeitet wird.
3. Speichern und die Instanz einschalten — eine neue Instanz startet ausgeschaltet, bis sie eingerichtet
   ist. Der Adapter rechnet sofort und schreibt seine Datenpunkte.

### Kalender

Jeder Kalender hat seinen eigenen Standort, seine Feiertagstypen, Brückentage und Ausschlüsse, rechnet
für sich und schreibt seine Datenpunkte in einen eigenen Ordner — zum Beispiel Deutschland Bayern Schulen,
Österreich Banken und Deutschland Nordrhein-Westfalen gesetzlich nebeneinander in einer Instanz.

- **Kalender anlegen** setzt einen neuen Kalender ans Ende der Liste. Er beginnt wie eine neue
  Instanz: kein Land (dann gilt das Systemland), nur gesetzliche Feiertage.
- **Kopieren** übernimmt alle Einstellungen; der Name bekommt „(Kopie)“, die Kennung bildet der Adapter
  neu, mit der nächsten freien Zahl. **Löschen** nimmt den Kalender sofort ohne Rückfrage aus der Liste —
  wirksam wird das erst beim Speichern. Die **Pfeile** ändern nur die Reihenfolge der Liste.
- **Name** steht am Ordner im Objektbaum. Bleibt er leer, bildet ihn der Adapter: Land · Bundesland ·
  Region, so weit gewählt — „Deutschland · Nordrhein-Westfalen“, „Systemland · Bayern“. Feiertagstypen,
  Brückentage und Ausschlüsse kommen nicht hinein. Ein selbst eingetippter Name bleibt stehen.
- **Ordner im Objektbaum** steht unter dem Namen. Seine **Kennung** bildet der Adapter, bis du im Feld eine
  eigene einträgst, zum Beispiel `oma`. Deine eigene bleibt immer stehen, auch wenn du Land, Bundesland,
  Region oder Feiertagstypen änderst. Leerst du das Feld, bildet der Adapter sie wieder. Erlaubt sind die
  Buchstaben a–z, Ziffern und Bindestriche; anderes wird beim Tippen umgewandelt (`ä` wird `ae`), und eine
  belegte Kennung bekommt eine Zahl. Die Zeile unter dem Feld zeigt immer den Ordner, der gespeichert wird.
- **Die automatische Kennung** sagt, wo ein Kalender gilt und welche Feiertage er enthält:
  `<land>[-<bundesland>][-<region>]-<arten>`, klein geschrieben, die Arten in der Reihenfolge gesetzlich,
  Bank, Schule, optional, Gedenktag — `de-by-school`, `at-bank`, `de-nw-public`. Ein Kalender, der dem
  Systemland folgt, beginnt mit `system`. Ist der Code eines Bundeslands oder einer Region nur eine Zahl,
  steht dort sein Name: die Steiermark (Code 6) ergibt `at-steiermark-public`. Zwei Kalender mit
  derselben Standard-Kennung bekommen `-2`, `-3` …. Auch eine Kennung, die ein anderer Kalender der Liste
  früher trug, gilt als belegt, denn seine Aufzeichnung läuft unter ihr weiter; auf seine eigene frühere
  Kennung darf ein Kalender immer zurück, und mit dem Löschen werden seine Kennungen frei. Nur eine von
  Hand im Instanzobjekt bearbeitete Liste kann eine leere oder doppelte Kennung tragen: Der Kalender wird
  rot, Speichern bleibt gesperrt, und **Kennung neu bilden** behebt es. Solange in einer solchen Liste ein
  Eintrag beschädigt ist, löscht der Adapter keinen Ordner und nennt den Schaden im Log.
- **Ändert sich die Kennung**, zieht der Ordner beim Speichern um, mit Werten, Räumen, Funktionen,
  Aliasen und Aufzeichnung. Die automatische ändert sich mit Land, Bundesland, Region und Feiertagstypen.
  Brückentage, Ausschlüsse und der Name ziehen nie um, und ein „-2“ bleibt, auch wenn sein Zwilling
  gelöscht wird; wer eine Einstellung zurückdreht, bekommt den gespeicherten Ordner zurück. Vor dem
  Speichern steht der Umzug gelb unter dem Ordner und unter der Liste, und ein roter Kasten direkt über
  dem Speichern-Knopf nennt jeden Ordner, der umzieht oder gelöscht wird. Fest eingetragene Pfade in
  Skripten musst du selbst anpassen.
- **Ein gelöschter Kalender** nimmt seinen Ordner mit allem darunter mit. Die zwei Optionen unter
  **Löschen von Datenpunkten** entscheiden, was mit einem Datenpunkt geschieht, den du aufzeichnest
  (history, sql, influxdb) oder den ein anderer Adapter wie telegram nutzt: Mit **Datenpunkte löschen**
  an (Standard) wird er mit gelöscht, ist die Option aus, bleibt er, und das Log nennt ihn; **Auch die
  History-Werte löschen** löscht auch seine in history, sql oder influxdb gespeicherten Werte.

**Update von 0.20.x:** Der erste Start nach dem Update übernimmt die bisherigen Einstellungen in den
ersten Kalender, und die Datenpunkte ziehen in seinen Ordner — zum Beispiel
`public-holidays.0.today.isHoliday` → `public-holidays.0.de-by-public.today.isHoliday`. Pfade in Skripten
und VIS anpassen.

### Standort

Land auswählen. Bundesland und Region erscheinen nur bei Ländern, die sie haben — Deutschland hat
zum Beispiel Bundesländer, Italien numerische Provinzcodes.

Bleibt das Land leer, übernimmt der Adapter das Land aus den **ioBroker-Systemeinstellungen**
(Systemeinstellungen → Basiseinstellungen → Land). Erkannt werden beide Listen, aus denen ioBroker ein
Land speichert — die Systemeinstellungen und der Einrichtungsassistent (bis Admin 8.0.14 schreibt der
Assistent Namen anders, z. B. „Vietnam" statt „Viet Nam") —, und die Karte zeigt die Vorschau für
das erkannte Land. Hat dieses Land keine Feiertagsdaten (z. B. Katar) oder steht es für mehrere
Länder („Serbia and Montenegro", „Netherlands Antilles"), sagt das Log das, und der Adapter
veröffentlicht ein leeres Ergebnis, bis ein Land gewählt ist. Sieben Länder der Feiertagsdaten haben
in der ioBroker-Liste gar keinen Namen — Saint-Barthélemy, Karibische Niederlande, Curaçao, die
Kanarischen Inseln, Saint-Martin, Südsudan und Sint Maarten: sie auf der Karte wählen.

### Feiertagstypen

Fünf Typen lassen sich unabhängig voneinander aktivieren:

| Typ                   | Bedeutung                                                                              |
| --------------------- | -------------------------------------------------------------------------------------- |
| Gesetzliche Feiertage | Die staatlich festgelegten Feiertage. Standardmäßig aktiv.                             |
| Bankfeiertage         | Tage, an denen Banken und Ämter schließen, die aber keine gesetzlichen Feiertage sind. |
| Schulfreie Tage       | Tage, an denen die Schulen geschlossen sind — z. B. Buß- und Bettag in Bayern.         |
| Optionale Feiertage   | Tage, die nur für einen Teil der Bevölkerung frei sind.                                |
| Gedenktage            | Gedenk- und Aktionstage ohne arbeitsfreie Wirkung — z. B. Muttertag.                   |

Die Schulferien eines Landes sind nicht enthalten. Nur für Victoria (Australien) und Israel führt die
Feiertagsbibliothek unter den schulfreien Tagen auch mehrtägige Einträge.

Fallen zwei Feiertage auf denselben Tag, entscheiden drei Regeln in dieser Reihenfolge, welcher
Name gemeldet wird:

1. der höherrangige Typ gewinnt, in der Reihenfolge der Tabelle,
2. ein Feiertag, der wirklich auf diesen Tag gehört, schlägt einen, der nur vom Wochenende hierher
   verschoben wurde,
3. und bleibt es dann noch gleich, entscheidet eine feste interne Reihenfolge.

Alle drei sind eindeutig, der Name bleibt über Datenaktualisierungen hinweg also derselbe. Bis
Version 0.15.1 gewann bei Gleichstand schlicht der zuerst gelieferte Eintrag, was sich mit einer
Datenaktualisierung still ändern konnte — in 42 Ländern, darunter Norwegen, Polen, Rumänien,
Serbien und Taiwan.

> Sind **alle** Typen abgeschaltet, meldet der Adapter überhaupt keine Feiertage — die Karte und das
> Log sagen das ausdrücklich.

### Mehrtägige Feiertage

Manche Feiertage dauern mehrere Tage — die Neujahrsferien in Russland, Chuseok in Korea, Tết in
Vietnam, das Opferfest in vielen Ländern. Jeder dieser Tage zählt: `today.isHoliday` ist an jedem
von ihnen wahr. `next` zeigt den nächsten Feiertagstag — läuft gerade ein Feiertag, ist das sein
nächster Tag (Tag 2, Tag 3 …), nichts wird übersprungen. Ein Feiertag, der am Vorabend beginnt (jüdische und islamische Tage beginnen
mit der Dämmerung), zählt ab seinem ersten vollen Tag.

### Brückentage

Ein Brückentag ist ein einzelner Arbeitstag zwischen zwei freien Tagen, von denen mindestens einer
ein Feiertag ist — wer ihn freinimmt, überbrückt die Lücke zum Wochenende oder zum nächsten
Feiertag. Mit aktivierter Option nimmt der Adapter ihn als eigenen Feiertag auf, benannt als
„Brückentag" in der ioBroker-Systemsprache. Bei einem Wochenende Samstag + Sonntag:

- Feiertag am **Donnerstag** → der **Freitag** wird Brückentag,
- Feiertag am **Dienstag** → der **Montag** wird Brückentag,
- ein Wochentag, der von zwei Feiertagen eingerahmt ist, wird Brückentag — ein Mittwoch zwischen
  Dienstag und Donnerstag, ein Dienstag zwischen Montag und Mittwoch (z. B. der 2. Mai in Polen).

Das Wochenende ist das des Landes: Wo es auf Freitag und Samstag fällt (Israel, Saudi-Arabien,
Ägypten, Bangladesch …), überbrückt ein Mittwochs-Feiertag den Donnerstag, und ein Freitag wird nie
Brückentag. Einen Brückentag lösen nur ganztägige gesetzliche und Bankfeiertage aus — Gedenktage,
schulfreie Tage, optionale Feiertage und Halbtags-Einträge wie Heiligabend ab 14 Uhr nicht. Ein
einzelner Mittwochs-Feiertag erzeugt bei einem Wochenende Samstag + Sonntag keinen: bis zum
Wochenende wären zwei Fehltage nötig. Ein Brückentag überschreibt nie einen echten Feiertag und
erzeugt nie weitere Brückentage; ein Tag, auf dem nur ein Feiertag eines abgeschalteten Typs liegt,
gilt als Arbeitstag.

### Ausgeschlossene Feiertage

Manche Feiertage sind für den eigenen Haushalt ohne Bedeutung — einzelne Einträge lassen sich
ausschließen. Die Auswahlliste bietet genau die Feiertage des gewählten Standorts und der
aktivierten Typen an, also das, was der Adapter sonst melden würde.

Ein ausgeschlossener Feiertag schließt seine Ersatztage mit aus — den Tag, auf den ein Feiertag
verschoben wird, wenn er auf ein Wochenende fällt (etwa Boxing Day auf den Montag); die Liste bietet
deshalb nur den Feiertag an. Ein Ausschluss eines abgeschalteten Feiertagstyps bleibt erhalten und
wird getrennt angezeigt: Er wirkt wieder, sobald der Typ eingeschaltet ist.

Ein Ausschluss wird über eine interne Kennung gespeichert, die aus der Berechnungsregel des
Feiertags stammt. Ändert ein späteres Datenupdate nur diese Regel, bleibt der Feiertag
ausgeschlossen, solange er eindeutig derselbe ist. Ist das nicht eindeutig, rät der Adapter nicht: Der
Feiertag zählt wieder, und eine Warnung im Log nennt den Eintrag, damit du den Feiertag neu ausschließen
kannst. Auch ein Eintrag, den kein Gebiet des Landes mehr kennt, steht im Log. Die Karte zeigt jeden
Eintrag, den dein Standort nicht hat, als entfernbaren Chip unter der Auswahlliste.

Ausschlüsse greifen **vor** der Brückentagsberechnung: Wer einen Donnerstags-Feiertag ausschließt,
verliert damit auch den zugehörigen Freitags-Brückentag.

### Erkannte Feiertage

Unten auf der Karte steht eine Vorschau der Feiertage, die der Adapter mit den aktuellen
Einstellungen für dieses Jahr erkennt — inklusive Brückentage und abzüglich der Ausschlüsse. Rund um
den Jahreswechsel kommen die Feiertage des Nachbarjahres dazu, die schon in den Datenpunkten stehen
(etwa der 1. Januar als nächster Feiertag); sie tragen ihr Jahr. Die Vorschau entsteht mit denselben
Funktionen wie im Adapter und nennt die Feiertage in der ioBroker-Systemsprache wie die Datenpunkte,
zeigt also den echten späteren Stand. Ist kein Land gewählt, zeigt sie das erkannte Systemland.

## Datenpunkte

Jeder Kalender schreibt dieselben Datenpunkte unter seinen Ordner, `public-holidays.0.<Kennung>.`:

| Datenpunkt                                             | Typ              | Bedeutung                                                                     |
| ------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------- |
| `today.name`                                           | string           | Name des heutigen Feiertags, an normalen Tagen leer                           |
| `today.isHoliday`                                      | boolean          | Ob heute ein Feiertag ist                                                     |
| `yesterday.name` / `yesterday.isHoliday`               | string / boolean | Dasselbe für gestern                                                          |
| `tomorrow.name` / `tomorrow.isHoliday`                 | string / boolean | Dasselbe für morgen                                                           |
| `dayAfterTomorrow.name` / `dayAfterTomorrow.isHoliday` | string / boolean | Dasselbe für übermorgen                                                       |
| `next.name`                                            | string           | Name des nächsten kommenden Feiertags                                         |
| `next.isHoliday`                                       | boolean          | Ob überhaupt ein kommender Feiertag gefunden wurde                            |
| `next.date`                                            | string           | Dessen Datum als `YYYY-MM-DD` — maschinenlesbar, unabhängig vom Anzeigeformat |
| `next.daysUntil`                                       | number           | Tage bis zu diesem Feiertag                                                   |

Alle Datenpunkte sind nur lesbar und tragen im Objektbaum eine kurze Erklärung in der eingestellten
Sprache. `next` schaut strikt nach vorn: Ein Feiertag, der heute ist, steht in `today`, nicht in
`next`; der nächste Tag eines heute laufenden Feiertags ist `next`.

Die Namen der Kanäle und Datenpunkte folgen der ioBroker-Systemsprache und werden bei jedem
Durchgang aufgefrischt — auch auf Anlagen, die aktualisiert statt neu installiert wurden. Ein von
Hand vergebener eigener Name wird dabei wieder überschrieben.

## Sprache

Feiertagsnamen erscheinen in der ioBroker-Systemsprache, sofern die Feiertagsdaten diese Sprache
führen, sonst auf Englisch — in den Datenpunkten wie in der Vorschau der Karte. Unterstützt sind
elf Sprachen: Deutsch, Englisch, Spanisch, Französisch, Italienisch, Niederländisch, Polnisch,
Portugiesisch, Russisch, Ukrainisch und Chinesisch. Hat ein Land eigene Namen in dieser Sprache,
gelten sie: „Christtag“ und „Stefanitag“ in Österreich, „Stephanstag“ in der Schweiz, „Labor Day“ in
den USA. Die Ländernamen auf der Karte folgen der Sprache der Admin-Seite.

## Fehlersuche

**Es werden überhaupt keine Feiertage gemeldet.**
Ins Log sehen. „No country configured" heißt, dass weder der Adapter noch die
ioBroker-Systemeinstellungen ein Land liefern. „System country '…' has no holiday data" / „… covers
several countries" / „… is not recognized" nennt das Systemland, das der Adapter nicht verwenden
konnte — auf der Karte ein Land wählen. „No holiday type is enabled" heißt, dass alle Typ-Häkchen
aus sind.

**Das eingestellte Bundesland oder die Region wird scheinbar ignoriert.**
Ein unbekanntes Bundesland oder eine unbekannte Region fällt still auf die gröbere Ebene zurück. Der
Adapter erkennt das und warnt: „State 'XX' is unknown for YY — using country-level holidays". Den
Eintrag aus der Auswahlliste wählen, statt ihn einzutippen. Ist der gespeicherte Eintrag durch eine
Datenaktualisierung weggefallen, weist die Karte oberhalb der Auswahlliste darauf hin und lässt die
Konfiguration unangetastet, bis ein neuer Eintrag gewählt wird. Ein Gebiet, das die
Feiertagsbibliothek nicht richtig berechnen kann, bietet die Karte nicht an. Ist es in einem Kalender
schon eingestellt, verwendet der Adapter die Feiertage des übergeordneten Gebiets und sagt das im Log
und auf der Karte.

**Der Tag wechselt einige Stunden zu früh oder zu spät.**
Die Tage folgen der Uhr des ioBroker-Hosts. Ein Docker-Container ohne Zeitzone läuft auf UTC — für
den Container `TZ` setzen. Mit Debug-Log nennt der Adapter eine Host-Zeitzone, die keine des Landes
ist.

**Am Tag der Sommerzeit-Umstellung bleiben die Werte auf dem Vortag.**
In einigen Zeitzonen überspringt die Uhr bei Beginn der Sommerzeit die Mitternacht (Chile, Kuba,
Ägypten, Libanon, Azoren). Der Mitternachtslauf findet an diesem Tag nicht statt; die Werte des
Vortags bleiben bis zum nächsten Lauf stehen.

**Ein Feiertag fehlt oder taucht unerwartet auf.**
Den passenden Feiertagstyp aktivieren — manche Tage zählen als Gedenktag statt als gesetzlicher
Feiertag, und das kann sich mit einem Datenupdate ändern. Ebenso die Ausschlussliste prüfen.

**Ein Ausschluss wirkt nach einem Update nicht mehr.**
Die Berechnungsregel des Feiertags hat sich in den Daten geändert, und es ist nicht eindeutig, welcher
Feiertag gemeint ist. Der Adapter warnt bei jedem Durchgang vor veralteten Ausschlüssen; den Chip in
den Einstellungen entfernen und den Feiertag neu auswählen.

**Im Log steht um Mitternacht `Connection is closed.`**
Das kommt vom ioBroker-Controller beim Herunterfahren des Adapters, nicht vom Adapter selbst. Es ist
folgenlos — der Durchgang hat seine Datenpunkte zu diesem Zeitpunkt bereits geschrieben.

## Datenschutz

Die Feiertage werden offline auf dem eigenen System berechnet — dafür stellt der Adapter keine
Netzwerkanfrage.

Die Fehlermeldung über Sentry ist ab Werk aktiv; was sie sendet und wie man sie abschaltet, steht im [Abschnitt Sentry der Haupt-README](../../README.md#sentry--error-reporting).
