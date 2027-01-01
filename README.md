# Schach

Persönliches Schachtraining im Browser: Du spielst gegen einen Bot, der deine Stärke misst und sich immer ein Stück darüber einpendelt. Danach zeigt dir die Analyse, was du hättest besser machen können und welche Fehler sich wiederholen.

Alles läuft lokal im Browser. Kein Server. Daten verlassen den Browser nur, wenn du das Speichern auf GitHub einschaltest.

## Starten

```sh
npm start        # http://localhost:8080
```

Es gibt nichts zu installieren ausser Node.js ab Version 20. Direkt per Doppelklick auf `index.html` geht es nicht, weil Browser die Engine dann blockieren.

Die App ist rein statisch und läuft auch auf GitHub Pages (Settings → Pages → Branch `main`, Ordner `/`).

## Was drin ist

- **Spielen:** Farbe, Vorsprung des Bots (knapp, fordernd, hart) und Bedenkzeit wählen. Mit Zurückblättern, Vorauszügen, Tipps, Zurücknehmen und Remisangebot. Eine angefangene Partie übersteht das Neuladen.
- **Coach:** Ordnet jeden deiner Züge schon während der Partie ein (Patzer, brillant …) und kommentiert ihn. Gute Züge werden kurz begründet. „Erklär mir das“ zeigt Grund, besseren Zug, Folgen und die entscheidende Frage; danach zählt die Partie nicht mehr fürs Rating. In Testspielen schweigt er. Jede Hilfe (Tipp, Erklärung, Zurücknehmen) wird mit ihrem Zug gespeichert und steht in der Analyse.
- **Analyse:** Genauigkeit, Einordnung jedes Zugs, Grund des Fehlers in Worten, Gewinnchance und Material vorher/nachher, die richtigen Fragen für genau diese Stellung, beste Folge, Bestrafung, „Selbst versuchen“ und freies Ausprobieren mit Live-Bewertung.
- **Training:** Deine eigenen Fehlerstellungen als Aufgaben, mit wachsenden Abständen wiederholt.
- **Fortschritt:** Rating-Verlauf, häufigste Fehler mit Bild, Datum und besserem Zug, Gewohnheiten, Partiephasen, Eröffnungen. Hier findest du auch deine Speicherdatei.

## Einstufung

Am Anfang stehen fünf Testspiele. Der Bot hält dabei seine Stärke während der Partie konstant und stellt sich erst zum nächsten Spiel neu ein. Dein Rating wird aus allen fünf Ergebnissen und der Qualität deiner Züge gemeinsam berechnet (`js/placement.js`). Danach beginnt das Training. Unter „Fortschritt“ kannst du dich jederzeit neu einstufen.

## Speichern

In Chrome und Edge am Computer legst du eine Datei an, und die App speichert nach jeder Partie automatisch hinein. Liegt sie in einem Cloud-Ordner, kannst du sie auf mehreren Computern nutzen: Beide Stände werden zusammengeführt. 

Für alle Geräte, auch das Handy, gibt es unter „Fortschritt“ das Speichern auf GitHub. Die App legt alles unter [`daten/`](daten) in diesem Repo ab: eine Datei je Partie mit Datum und Uhrzeit im Namen, dazu `stand.json` mit Rating und Training. Gespeichert wird, sobald eine Partie analysiert ist, und nur das Neue. Die Daten sind damit öffentlich lesbar. Nötig ist ein Zugangsschlüssel, der nur dieses Repo lesen und schreiben darf. Er bleibt im Browser.

Der Browser hält daneben einen Arbeitsstand, damit eine angefangene Partie das Neuladen übersteht.

## Wie sich der Bot anpasst

1. Nach jedem deiner Züge misst Stockfish, wie viel Gewinnchance er gekostet hat. Buchzüge und längst entschiedene Stellungen zählen nicht.
2. Daraus und aus deinem bisherigen Rating entsteht eine laufende Schätzung (`js/rating.js`).
3. Der Bot spielt den nächsten Zug mit dieser Schätzung plus Vorsprung (60, 150 oder 300 Punkte). Stehst du besser, legt er bis zu 100 Punkte nach.
4. Nach der Partie fliessen Ergebnis und Zugqualität in dein Rating ein.
5. Aus deinen letzten 20 Partien entsteht ein Schwächenprofil (`js/weakness.js`). Unter ähnlich guten Zügen bevorzugt der Bot jene, die dich dort prüfen: Gabeln, Drohungen, Fesselungen, Angriffe auf den König oder Abtausch ins Endspiel. Eröffnungsstellungen, in denen du danebengegriffen hast, spielt er wieder an, bis du sie löst.

Unter 1600 wählt der Bot aus allen legalen Zügen und greift je nach Stärke öfter daneben (`js/bot.js`). Offensichtliche Geschenke macht er selten, er übersieht eher Tricks, die du finden musst. Darüber übernimmt Stockfishs eigene Stärkebegrenzung.

Das Rating ist eine Schätzung auf der Skala von Stockfishs UCI_Elo und nicht mit chess.com abgeglichen. Es kann dort um einige hundert Punkte abweichen.

## Entwicklung

```sh
npm test                     # Tests
node tools/calibrate.js 6    # Bot-Stärken neu messen (Minuten)
node tools/simulate.js 60    # künstliche Spieler gegen den adaptiven Bot (Sekunden)
EINSTUFUNG=1 node tools/simulate.js   # wie genau sind die 5 Testspiele?
```

Kein Build-Schritt. Die Bibliotheken liegen in `vendor/`.

## Lizenzen

- [Stockfish.js](https://github.com/nmrugg/stockfish.js): GPL-3.0
- [Chessground](https://github.com/lichess-org/chessground) samt Figuren von Colin M. L. Burnett: GPL-3.0
- [chess.js](https://github.com/jhlywa/chess.js): BSD-2-Clause
- [chess-openings](https://github.com/lichess-org/chess-openings): CC0

Wegen Stockfish und Chessground gilt für eine Weitergabe des Gesamtpakets die GPL-3.0.
