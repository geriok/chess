// Benennt Fehler. Jeder Eintrag: Titel, was er bedeutet und was dagegen hilft.
export const MOTIFS = {
  allowedMate:   { title: 'Matt zugelassen', tip: 'Schau vor jedem Zug: Kann der Gegner Schach geben?' },
  missedMate:    { title: 'Matt übersehen', tip: 'Prüf im Angriff zuerst jedes Schach.' },
  hungPiece:     { title: 'Figur ungeschützt hingestellt', tip: 'Vor dem Loslassen: Wer kann mich auf diesem Feld schlagen?' },
  ignoredThreat: { title: 'Angriff des Gegners übersehen', tip: 'Frag nach jedem Zug des Gegners: Was greift er jetzt an?' },
  lostDefender:  { title: 'Schutz weggezogen', tip: 'Bevor eine Figur zieht: Welche andere hat sie beschützt?' },
  hungPawn:      { title: 'Bauer verschenkt', tip: 'Schau kurz, ob deine angegriffenen Bauern gedeckt sind.' },
  badTrade:      { title: 'Schlechter Tausch', tip: 'Vor dem Schlagen: Wer schlägt zurück? Bauer 1, Springer und Läufer 3, Turm 5, Dame 9.' },
  missedCapture: { title: 'Freie Figur nicht genommen', tip: 'Frag dich jeden Zug: Welche gegnerische Figur kann ich gratis schlagen?' },
  allowedFork:   { title: 'Doppelangriff zugelassen', tip: 'Pass auf Springer und Bauern auf, die zwei Figuren zugleich angreifen können.' },
  missedFork:    { title: 'Doppelangriff übersehen', tip: 'Such ein Feld, von dem aus du zwei Figuren zugleich angreifst.' },
  allowedPin:    { title: 'Figur festnageln lassen', tip: 'Stell König und Dame nicht hinter eigene Figuren auf eine Linie mit Läufer oder Turm.' },
  missedPin:     { title: 'Festnageln übersehen', tip: 'Stehen zwei gegnerische Figuren auf einer Linie? Dann ziel mit Läufer, Turm oder Dame darauf.' },
  deepTactic:    { title: 'Trick des Gegners übersehen', tip: 'Denk bei Schach und Schlagen zwei Züge weiter, auch für den Gegner.' },
  missedTactic:  { title: 'Eigenen Trick übersehen', tip: 'Hat der Gegner gepatzt? Nimm dir Zeit und prüf jedes Schach und jedes Schlagen.' },
  kingSafety:    { title: 'König nicht geschützt', tip: 'Rochiere früh und lass die Bauern vor dem König stehen.' },
  development:   { title: 'Figuren zu spät ins Spiel gebracht', tip: 'Am Anfang: jede Figur einmal ziehen, dann rochieren.' },
  endgame:       { title: 'Ungenau im Endspiel', tip: 'Bring den König nach vorn und schieb deine Freibauern.' },
  positional:    { title: 'Stellung verschlechtert', tip: 'Schau dir den besseren Zug an: Welche Figur steht danach aktiver?' },
};

/** Zusatzmerkmale, unabhängig vom eigentlichen Motiv. */
export const HABITS = {
  fast:      { title: 'Zu schnell gezogen', tip: 'Diese Züge kamen nach unter 4 Sekunden. Schau vorher kurz, was der Gegner antworten kann.' },
  thrownWin: { title: 'Gewinn verspielt', tip: 'Wenn du vorne liegst: Figuren tauschen und nichts riskieren.' },
};
