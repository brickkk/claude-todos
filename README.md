# project-todos

Ein Mod für Claude Code: Er führt eine ToDo-Liste je Projekt. Claude trägt selbst ein, was nach einer Antwort offen bleibt, und du hakst es in einem Panel ab. So geht nichts verloren, wenn die Session endet.

*In English: a Claude Code mod that keeps a to-do list per project. Claude records what its replies leave open, and you tick items off in a panel. The panel and all texts are in German.*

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

Gebaut und getestet mit Claude Code 2.1.330. Deutlich ältere Versionen kennen Mods dieser Art noch nicht.

## Was erfasst wird

Claude bekommt ein Werkzeug (`mcp__project-todos__update`) und eine kurze Regel im System-Prompt. Bevor es eine Antwort schickt, die etwas offen lässt, legt es dafür ToDos an:

- ein Schritt, den nur du gehen kannst (Konto, Zahlung, Klick in einer Verwaltung, Gerät, Anruf),
- eine Entscheidung oder Antwort, die noch aussteht,
- eine Folgearbeit, die Claude genannt, aber nicht gemacht hat,
- etwas Unfertiges, Unveröffentlichtes oder Ungeprüftes.

Jedes ToDo hat ein Projekt, einen Titel, eine Beschreibung und, wo es passt, einen Link auf eine Datei, ein Artefakt oder eine Seite. Nicht erfasst werden Rückfragen, auf die Claude gerade wartet, bloße Ideen und Randbemerkungen.

Erledigt Claude später ein ToDo oder sagst du, dass es erledigt ist, hakt Claude es ab. Jede neue Unterhaltung erfährt zu Beginn, was offen ist.

Das Werkzeug schreibt nur die ToDo-Datei und fragt deshalb nicht nach einer Freigabe. Subagenten bekommen es nicht.

## Projekte

Ein Projekt ist ein Name, kein Ordner: Claude ordnet jedes ToDo dem Projekt zu, um das es geht („Website“, „Buchhaltung“). Das passt auch dann, wenn alle Sessions im selben Ordner laufen. Schreibweisen werden zusammengeführt: „mein-shop“ und „Mein Shop“ sind dasselbe Projekt.

## Das Panel

`/todos` öffnet es. In der Desktop-App erscheint es außerdem von selbst als kleines Widget, sobald Claude in der Session ein ToDo erfasst.

| Bedienung | Wirkung |
| --- | --- |
| ☐ | Checkbox: hakt das ToDo ab; es verschwindet aus der Liste und liegt im Archiv |
| ⚐ / ⚑ | markiert das ToDo; Markierte stehen oben |
| Offen / Archiv | wechselt zwischen offenen und erledigten ToDos |
| ↩ im Archiv | holt ein ToDo zurück in die offene Liste |
| Projektwahl | zeigt ein Projekt oder alle; bei „Alle Projekte“ stehen die Markierten aller Projekte zuerst |
| In den Chat | legt das ToDo als Aufgabe ins Eingabefeld der Session: „Löse folgenden Task: …“ mit Beschreibung, Link, Projekt und Listen-Kennung. Was dort schon steht, bleibt stehen; abgeschickt wird nichts |
| ↗ | folgt dem Link: Seiten im Browser, Dokumente in ihrem Programm, jede andere Datei wird in ihrem Ordner gezeigt (nie ausgeführt) |
| Eingabefeld | legt ein ToDo im gezeigten Projekt an |

Das Archiv zeigt das zuletzt Erledigte zuerst, mit Datum und dem Hinweis, wenn Claude abgehakt hat.

Solange das Panel offen ist, sieht es alle fünf Sekunden nach, ob eine andere Session die Liste geändert hat.

## Befehl

| Befehl | Wirkung |
| --- | --- |
| `/todos` | öffnet das Panel |
| `/todos Titel` | legt ein ToDo an: im gezeigten Projekt, sonst im zuletzt von Claude benutzten, sonst unter „Allgemein“ |
| `/todos Projekt: Titel` | legt es in dem genannten Projekt an, wenn es das Projekt schon gibt |

## Wo die Daten liegen

Alle ToDos stehen in einer Datei: `~/.claude/project-todos/todos.json`. Sie gehört dir, nicht dem Mod: Sie bleibt, wenn du den Mod entfernst oder neu installierst, und du kannst sie sichern oder von Hand ändern. Ist sie kein gültiges JSON mehr, rührt der Mod sie nicht an und meldet das.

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
| `auto_open` | `capture` | `capture`: Das Panel erscheint in der Desktop-App als Widget, sobald Claude ein ToDo erfasst. `start`: schon beim Start einer Session, wenn etwas offen ist. `never`: nur über `/todos`. |
| `data_dir` | leer | Ordner für `todos.json`, etwa ein synchronisierter Ordner. Leer bedeutet `~/.claude/project-todos`. |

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

## Entwickeln

Im Ordner des Mods:

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

Aufbau: `hooks/board.ts` ist die Liste als reine Daten (anlegen, abhaken, sortieren, Texte für Claude), `hooks/register.tsx` die Hooks und das Panel, `types/index.d.ts` die Form der Daten.

Der Hinweis auf eine veraltete Fassung vergleicht die Versionsnummer in `.claude-plugin/plugin.json`. Wer den Mod ändert, erhöht sie deshalb als Letztes, nach den Tests. Mit eingeschalteter Ordner-Überwachung lädt jede Session jede gespeicherte Änderung, auch eine halbfertige: Größere Umbauten deshalb in einer Kopie des Ordners machen und testen, dann in einem Schritt zurückkopieren.

Unter `dev/` liegen Werkzeuge für Läufe mit der echten Engine, ohne Modell-Login (macOS, mit der CLI der Claude-Desktop-App):

- `dev/harness.py` treibt die CLI ohne Oberfläche; mit `dev/probe` als zweitem Plugin-Ordner spielt ein Probe-Mod die Modellantwort vor (`probe-call {"add":[…]}` ruft das Werkzeug mit diesem Input auf). Ein Prompt `@sh <Befehl>` führt den Befehl zwischen zwei Prompts lokal aus.
- `dev/terminal.py` startet die CLI in einem Pseudo-Terminal, `dev/screen.py` zeigt die Aufzeichnung als Textbild: so sieht man das Panel, wie das Terminal es zeichnet.

Für solche Läufe `CLAUDE_CONFIG_DIR` auf einen Wegwerf-Ordner setzen, sonst landen Test-ToDos in der echten Liste.

## Entfernen

```bash
claude plugin uninstall project-todos@project-todos
```

Steht der Ordner in `CLAUDE_CODE_PLUGIN_DIRS`, lädt Claude Code den Mod weiter: dann auch die beiden Zeilen unter `env` in `~/.claude/settings.json` löschen. Die Datei mit den ToDos bleibt in jedem Fall liegen.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
