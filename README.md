# project-todos

Ein Mod für Claude Code: Er führt je Projekt eine ToDo-Liste und eine Roadmap. Claude trägt selbst ein, was nach einer Antwort offen bleibt, und sammelt Ideen auf der Roadmap; du hakst im Panel ab. So geht nichts verloren, wenn die Session endet. Auf dem Mac landen neue ToDos auf Wunsch von selbst in OmniFocus.

*In English: a Claude Code mod that keeps a to-do list and a roadmap per project. Claude records what its replies leave open and collects ideas on the roadmap; you tick items off in a panel. On a Mac, new to-dos can go to OmniFocus by themselves. The panel and all texts are in German.*

![Das Panel mit einem Beispielprojekt: drei offene ToDos, davon eines markiert, und zwei Milestones aus der Roadmap](docs/panel.png)

*Das Panel im Terminal, mit einem Beispielprojekt. In der Desktop-App zeichnet Claude Code es in seinem eigenen Stil.*

## Installieren

Am Prompt einer Terminal-Session:

```
/plugin install project-todos --marketplace brickkk/claude-todos
```

Aus der Shell:

```bash
claude plugin install project-todos --marketplace brickkk/claude-todos
```

In der Desktop-App, wo `/plugin` nicht läuft: auf + neben dem Eingabefeld klicken, dann Plugins, „Add marketplace“ mit `brickkk/claude-todos`, dann „Add plugin“.

Gebaut mit Claude Code 2.1.345, zuletzt getestet mit 2.1.358. Deutlich ältere Versionen kennen Mods dieser Art noch nicht.

## Was erfasst wird

Claude bekommt ein Werkzeug (`mcp__project-todos__update`) und eine kurze Regel im System-Prompt.

**ToDos.** Bevor Claude eine Antwort schickt, die etwas offen lässt, legt es dafür ToDos an:

- ein Schritt, den nur du gehen kannst (Konto, Zahlung, Klick in einer Verwaltung, Gerät, Anruf),
- eine Entscheidung oder Antwort, die noch aussteht,
- eine Folgearbeit, die Claude genannt, aber nicht gemacht hat,
- etwas Unfertiges, Unveröffentlichtes oder Ungeprüftes.

**Roadmap.** Ideen und Feature-Vorschläge, deine wie Claudes, über die noch niemand entschieden hat, kommen auf die Roadmap statt auf die ToDo-Liste.

Jeder Eintrag hat ein Projekt, einen Titel, eine Beschreibung und, wo es passt, einen Link auf eine Datei, ein Artefakt oder eine Seite. Nicht erfasst werden Rückfragen, auf die Claude gerade wartet, und Randbemerkungen.

Erledigt Claude später einen Eintrag oder sagst du, dass er erledigt ist, hakt Claude ihn ab. Sagst du, dass eine Idee umgesetzt werden soll, macht Claude daraus ein ToDo mit der Markierung „milestone“. Jede neue Unterhaltung erfährt zu Beginn, was offen ist und was auf der Roadmap steht.

Das Werkzeug schreibt nur die ToDo-Datei und fragt deshalb nicht nach einer Freigabe. Subagenten bekommen es nicht.

## Projekte

Ein Projekt ist ein Name, kein Ordner: Claude ordnet jeden Eintrag dem Projekt zu, um das es geht („Website“, „Buchhaltung“). Das passt auch dann, wenn alle Sessions im selben Ordner laufen. Schreibweisen werden zusammengeführt: „mein-shop“ und „Mein Shop“ sind dasselbe Projekt.

## Das Panel

`/todos` öffnet es auf dem Projekt der Session. Das ist das Projekt, an dem Claude in dieser Session zuletzt gearbeitet hat, auch über einen Neustart hinweg; sonst das, in dem die Session oder ihr Chat ToDos erfasst hat; sonst das, dessen Namen der Titel des Chats enthält. Kennt der Mod keins, zeigt es alle Projekte. Die Projektwahl im Panel zeigt jederzeit ein anderes Projekt oder alle, das nächste `/todos` springt wieder zum Projekt der Session.

Von selbst geht es beim Start jeder Session auf, sobald ein ToDo oder Milestone offen ist, auch nach einem Neustart von Claude, und sobald Claude etwas Neues erfasst. Schließt du es von Hand, bleibt es in dieser Session zu, bis Claude wieder etwas erfasst. Im Terminal zeigt Claude Code ein Panel, das sich von selbst öffnet, erst ab 144 Spalten Breite (110, wenn du es schon einmal mit `/todos` geöffnet hast). Wann es von selbst aufgeht, stellt die Option `auto_open` ein (siehe „Optionen“).

| Bedienung | Wirkung |
| --- | --- |
| Offen / Roadmap / Archiv | wechselt zwischen offenen ToDos, Ideen und Erledigtem |
| ☐ | Checkbox: hakt den Eintrag ab; er verschwindet aus der Liste und liegt im Archiv |
| ⚐ / ⚑ | markiert den Eintrag; Markierte stehen oben |
| In den Chat | legt den Eintrag als Aufgabe ins Eingabefeld der Session: „Löse folgenden Task: …“ mit Beschreibung, Link, Projekt und Kennung. Was dort schon steht, bleibt stehen; abgeschickt wird nichts |
| → Task | nur auf der Roadmap: macht aus der Idee ein ToDo mit der Markierung ◆ milestone |
| ↩ im Archiv | holt einen Eintrag zurück, ein ToDo in die Liste, eine Idee auf die Roadmap |
| Projektwahl | zeigt ein Projekt oder alle; bei „Alle Projekte“ stehen die Markierten aller Projekte zuerst, danach jedes Projekt mit einem Balken, wie viel davon erledigt ist |
| ↗ | folgt dem Link: Seiten im Browser, Dokumente in ihrem Programm, jede andere Datei wird in ihrem Ordner gezeigt (nie ausgeführt) |
| Eingabefeld | legt im gezeigten Projekt ein ToDo an, auf der Roadmap eine Idee |
| OmniFocus ein- / ausschalten | unten im Panel, nur auf dem Mac |

Das Archiv zeigt das zuletzt Erledigte zuerst, mit Datum und dem Hinweis, wenn Claude abgehakt hat. Die Farben sind die von Claude Code und folgen dessen hellem oder dunklem Theme.

Solange das Panel offen ist, sieht es alle fünf Sekunden nach, ob eine andere Session die Liste geändert hat.

## Befehle

| Befehl | Wirkung |
| --- | --- |
| `/todos` | öffnet das Panel auf dem Projekt der Session (siehe „Das Panel“) |
| `/todos Titel` | legt ein ToDo an: im Projekt der Session, sonst im gezeigten Projekt, sonst unter „Allgemein“ |
| `/todos Projekt: Titel` | legt es in dem genannten Projekt an, wenn es das Projekt schon gibt |
| `/todos idee Titel` | legt eine Idee auf der Roadmap an, ebenso mit `Projekt: Titel` |
| `/todos omnifocus` | sagt, ob und wohin ToDos nach OmniFocus gehen |
| `/todos omnifocus an` / `aus` | schaltet die Übergabe ein oder aus |
| `/todos omnifocus nachsenden` | übergibt alle offenen ToDos, die noch nicht in OmniFocus sind |
| `/todos omnifocus ordner Name` | wählt den OmniFocus-Ordner; `-` statt eines Namens heißt: ohne Ordner |

## OmniFocus

Auf dem Mac gehen neue ToDos auf Wunsch von selbst nach OmniFocus: in einen Ordner (Standard „Claude“), darin in ein Projekt je Claude-Chat, das so heißt wie der Chat. ToDos, deren Chat der Mod nicht kennt, etwa ältere, kommen in ein Projekt mit dem Namen ihres ToDo-Projekts. Ein Milestone trägt den Tag „milestone“, die Notiz jeder Aufgabe nennt Beschreibung, Link, Chat und Kennung.

- OmniFocus 4 reicht in der Standard-Version. Der Mod nutzt nur die Links von OmniFocus (`omnifocus:///paste` und `omnifocus:///add`), kein AppleScript und keine Omni Automation; beides braucht OmniFocus Pro.
- Den Ordner einmal in OmniFocus anlegen. Fehlt er, legt OmniFocus statt des Ordners ein Projekt mit dem Namen „/folder/…“ an.
- Die Übergabe geht nur in eine Richtung: Was du in OmniFocus abhakst, bleibt im Panel offen, und umgekehrt. Ohne OmniFocus Pro kann der Mod dort nichts lesen oder abhaken.
- Für jedes neue Projekt zeigt OmniFocus dieses Projekt einmal an; Aufgaben kommen danach still dazu, ohne dass sich OmniFocus nach vorn drängt.
- Doppelpunkte in Chat-Namen werden zu Gedankenstrichen, weil OmniFocus sie als Gliederung liest.
- Eingeschaltet gehen nur ToDos, die danach entstehen. Den Bestand schickt `/todos omnifocus nachsenden`.

## Wo die Daten liegen

Alle Einträge und die OmniFocus-Einstellung stehen in einer Datei: `~/.claude/project-todos/todos.json`. Sie gehört dir, nicht dem Mod: Sie bleibt, wenn du den Mod entfernst oder neu installierst, und du kannst sie sichern oder von Hand ändern. Ist sie kein gültiges JSON mehr, rührt der Mod sie nicht an und meldet das.

Welches Projekt zu welcher Session und welchem Chat gehört, merkt sich der Mod zusätzlich in dem Speicher, den Claude Code jedem Mod gibt (unter `~/.claude/plugins/store/`), für die letzten 300 Sessions und Chats. Fehlt er, schließt der Mod das Projekt aus den Einträgen in `todos.json`.

## Optionen

Die Werte stehen in `~/.claude/settings.json` unter `pluginConfigs`:

```json
{
  "pluginConfigs": {
    "project-todos@project-todos": {
      "options": { "auto_open": "never" }
    }
  }
}
```

Der Schlüssel hängt davon ab, wie der Mod geladen wird: `project-todos@project-todos` nach der Installation von oben, `project-todos@inline`, solange sein Ordner in `CLAUDE_CODE_PLUGIN_DIRS` steht (siehe „Aktualisieren“).

| Option | Standard | Bedeutung |
| --- | --- | --- |
| `auto_open` | `always` | `always`: Das ganze Panel öffnet sich beim Start jeder Session, sobald ein ToDo oder Milestone offen ist, auch nach einem Neustart von Claude und wenn die Desktop-App die Session pausiert hatte, und sobald Claude etwas erfasst. Schließt du es von Hand, bleibt es zu, bis Claude etwas Neues erfasst oder die Session neu startet. `capture`: nur sobald Claude etwas erfasst, in der Desktop-App als kleines Widget. `start`: dazu schon beim Start einer Session, ebenfalls als Widget. `never`: nur über `/todos`. |
| `data_dir` | leer | Ordner für `todos.json`, etwa ein synchronisierter Ordner. Leer bedeutet `~/.claude/project-todos`. |

### Warum das Panel zugeht

Ein Panel gehört zum laufenden Prozess einer Session. Die Desktop-App pausiert Sessions, die eine Weile ruhen, sobald zu viele laufen oder der Speicher knapp wird, und startet sie neu, wenn du zu ihnen zurückkehrst; ebenso nach einem Neustart der App. Der neue Prozess hat kein Panel mehr. Mit dem Standardwert `always` öffnet der Mod es bei jedem solchen Start wieder.

## Aktualisieren

Eine laufende Session behält die Fassung des Mods, mit der sie gestartet ist. Neue Sessions lesen immer die aktuelle.

- **Neue Fassung holen:** `claude plugin update project-todos@project-todos`.
- **In einer laufenden Session:** `/reload-plugins` eingeben, am eigenen Rechner (über Remote Control nimmt Claude Code den Befehl nicht an). Läuft eine Session auf einer älteren Fassung, steht das oben im Panel.
- **Von selbst, für einen eigenen Ordner:** Wer den Mod aus einem lokalen Ordner betreibt (etwa einem Klon dieses Repositorys), kann Claude Code den Ordner überwachen lassen. Dazu in `~/.claude/settings.json` eintragen:

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/pfad/zu/claude-todos",
    "CLAUDE_CODE_PLUGIN_DIR_WATCH": "1"
  }
}
```

  Sessions, die danach starten, laden jede gespeicherte Änderung des Ordners nach kurzer Ruhe selbst und schreiben dazu eine graue Zeile in den Verlauf. Eine Installation aus dem Marketplace kann daneben bestehen bleiben, der Mod lädt nur einmal. Zum Abschalten die beiden Zeilen wieder entfernen.

Ein Mod kann sich nicht selbst neu laden: Claude Code nimmt `/reload-plugins` nur von der Person an der Tastatur an.

Eine Session mit einer Fassung vor 0.3.0 kennt Roadmap und OmniFocus nicht: Schreibt sie die Liste, gehen deren Angaben verloren. Solche Sessions deshalb neu laden.

## Entwickeln

Im Ordner des Mods:

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

Aufbau: `hooks/board.ts` ist die Liste als reine Daten (anlegen, abhaken, befördern, sortieren, Texte für Claude, OmniFocus-Links), `hooks/register.tsx` die Hooks und das Panel, `types/index.d.ts` die Form der Daten.

Der Hinweis auf eine veraltete Fassung vergleicht die Versionsnummer in `.claude-plugin/plugin.json`. Wer den Mod ändert, erhöht sie deshalb als Letztes, nach den Tests. Mit eingeschalteter Ordner-Überwachung lädt jede Session jede gespeicherte Änderung, auch eine halbfertige: Größere Umbauten deshalb in einer Kopie des Ordners machen und testen, dann in einem Schritt zurückkopieren.

Unter `dev/` liegen Werkzeuge für Läufe mit der echten Engine, ohne Modell-Login (macOS, mit der CLI der Claude-Desktop-App):

- `dev/harness.py` treibt die CLI ohne Oberfläche; mit `dev/probe` als zweitem Plugin-Ordner spielt ein Probe-Mod die Modellantwort vor (`probe-call {"add":[…]}` ruft das Werkzeug mit diesem Input auf). Ein Prompt `@sh <Befehl>` führt den Befehl zwischen zwei Prompts lokal aus; `/rename Name` gibt der Session einen Chat-Namen.
- `dev/terminal.py` startet die CLI in einem Pseudo-Terminal, `dev/screen.py` zeigt die Aufzeichnung als Textbild: so sieht man das Panel, wie das Terminal es zeichnet.
- `dev/shot.py` macht aus einer solchen Aufzeichnung ein PNG des Panels in seinen Farben, wie das Bild oben (braucht Google Chrome; die Aufzeichnung mit `COLORTERM=truecolor` und `FORCE_HYPERLINK=1` machen).

Für solche Läufe `CLAUDE_CONFIG_DIR` auf einen Wegwerf-Ordner setzen, sonst landen Test-Einträge in der echten Liste. Mit eingeschaltetem OmniFocus landen sie dort trotzdem: Test-Projekte danach in OmniFocus löschen.

## Entfernen

```bash
claude plugin uninstall project-todos@project-todos
```

Steht der Ordner in `CLAUDE_CODE_PLUGIN_DIRS`, lädt Claude Code den Mod weiter: dann auch die beiden Zeilen unter `env` in `~/.claude/settings.json` löschen. Die Datei mit den Einträgen bleibt in jedem Fall liegen.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
