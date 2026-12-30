// Benennt Fehler. Jeder Eintrag: Titel, was er bedeutet und was dagegen hilft.
export const MOTIFS = {
  allowedMate:   { title: 'Matt zugelassen', tip: 'Prüfe vor jedem Zug alle Schachgebote des Gegners. Steht dein König eng, gib ihm rechtzeitig ein Luftloch (h3/h6).' },
  missedMate:    { title: 'Matt übersehen', tip: 'Rechne in Angriffsstellungen zuerst jedes Schach durch, auch Opfer. Mattbilder gezielt zu üben zahlt sich am schnellsten aus.' },
  hungPiece:     { title: 'Figur auf ein angegriffenes Feld gezogen', tip: 'Letzter Blick vor dem Loslassen: Wer greift das Zielfeld an, und wie oft ist es gedeckt?' },
  ignoredThreat: { title: 'Drohung übersehen', tip: 'Frage dich nach jedem Gegnerzug: „Was will er damit?“ Erst danach kommt dein eigener Plan.' },
  lostDefender:  { title: 'Deckung aufgegeben', tip: 'Bevor eine Figur zieht: Was hat sie bisher gedeckt? Überlastete Verteidiger sind ein häufiger Grund für Materialverlust.' },
  hungPawn:      { title: 'Bauer eingestellt', tip: 'Einzelne Bauern summieren sich. Zähle bei angegriffenen Bauern kurz Angreifer und Verteidiger.' },
  badTrade:      { title: 'Schlechter Abtausch', tip: 'Rechne Schlagfolgen bis zum Ende durch und zähle das Material: Bauer 1, Springer/Läufer 3, Turm 5, Dame 9.' },
  missedCapture: { title: 'Material nicht mitgenommen', tip: 'Suche jeden Zug kurz nach ungedeckten gegnerischen Figuren. Reihenfolge: Schach, Schlagen, Drohung.' },
  allowedFork:   { title: 'In eine Gabel gelaufen', tip: 'Achte auf Springer- und Bauernsprünge, die zwei Figuren treffen. König und Dame auf gleicher Feldfarbe sind anfällig.' },
  missedFork:    { title: 'Gabel übersehen', tip: 'Zwei ungedeckte Figuren des Gegners? Dann suche das Feld, von dem aus du beide angreifst.' },
  allowedPin:    { title: 'Fesselung oder Spiess zugelassen', tip: 'Stelle König und Dame nicht auf eine Linie mit eigenen Figuren, wenn Läufer oder Türme dorthin können.' },
  missedPin:     { title: 'Fesselung oder Spiess übersehen', tip: 'Halte Ausschau nach zwei gegnerischen Figuren auf einer Linie oder Diagonale.' },
  deepTactic:    { title: 'Kombination des Gegners übersehen', tip: 'Rechne erzwungene Züge (Schach, Schlagen) mindestens zwei Züge tief, auch aus Sicht des Gegners.' },
  missedTactic:  { title: 'Eigene Kombination übersehen', tip: 'Nach einem Gegnerfehler lohnt sich Zeit: Prüfe alle erzwungenen Züge, bevor du ruhig weiterspielst.' },
  kingSafety:    { title: 'Königssicherheit vernachlässigt', tip: 'Rochiere früh und lass die Bauern vor dem König stehen, solange der Gegner angreifen kann.' },
  development:   { title: 'Entwicklung vernachlässigt', tip: 'In der Eröffnung: jede Figur einmal, Zentrum, Rochade. Die Dame kommt später.' },
  endgame:       { title: 'Ungenau im Endspiel', tip: 'Aktiviere den König, unterstütze Freibauern und stelle Türme hinter sie. Bauernendspiele genau ausrechnen.' },
  positional:    { title: 'Stellung verschlechtert', tip: 'Ohne klares taktisches Motiv. Sieh dir die beste Folge an und vergleiche: Welche Figur steht dort besser als in deiner Partie?' },
};

/** Zusatzmerkmale, unabhängig vom eigentlichen Motiv. */
export const HABITS = {
  fast:      { title: 'Zu schnell gezogen', tip: 'Diese Fehler hast du in unter 4 Sekunden gespielt. Schon ein kurzer Kontrollblick hätte Zeit für die Antwort des Gegners gelassen.' },
  thrownWin: { title: 'Gewinnstellung verspielt', tip: 'Wenn du vorne liegst: vereinfachen, Figuren tauschen und zuerst Gegenspiel verhindern.' },
};
