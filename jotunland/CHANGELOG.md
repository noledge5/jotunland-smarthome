# Changelog

## 1.11.0
Eigener Sonnenstrom in der günstigsten Zeit (Paket-Version 14 – nach dem Update einmal Einrichtung → „Aktualisieren“,
sonst kennt Home Assistant die Sonnenvorhersage nicht)

**Automationen**
- **Zur günstigsten Zeit, jetzt mit Sonne**: Jotunland rechnet ein, wann vom Dach voraussichtlich mehr kommt, als Haus und
  Batterie brauchen. An sonnigen Tagen läuft die Spülmaschine dann mittags mit eigenem Strom, an trüben Tagen wie bisher
  dann, wenn der Netzstrom am billigsten ist
- Dafür sagst du nur, wie viel Strom das Gerät ungefähr braucht. Die Kurve im Blatt zeigt beide Preise: aus dem Netz und
  mit Sonne
- Neue Abläufe rechnen die Sonne gleich mit. Deine bisherigen bleiben, wie sie sind: Ablauf öffnen, „Wenn“ antippen und
  „Eigenen Strom einrechnen“ einschalten
- Der Rückblick nimmt für die letzten sieben Tage den Strom, der wirklich übrig war

**Energie**
- **Sonnenvorhersage**: neue Karte. Sie zeigt, wie viel heute und morgen vom Dach kommt und von wann bis wann etwas übrig
  bleibt
- „Wie gut war die Vorhersage?“ stellt daneben, was an den letzten Tagen wirklich kam
- Dafür braucht es keine Anmeldung und keinen neuen Dienst: Jotunland nimmt die Wettervorhersage, die Home Assistant schon
  hat, und lernt aus den letzten drei Wochen, was deine Anlage bei Sonne und bei Wolken liefert
- Karte „Strompreis“: Die günstigste Zeit rechnet die Sonne ein und sagt, wie viel vom Strom dann vom Dach kommt
- Die Seite geht schneller auf: Was erst beim Scrollen zu sehen ist, kommt einen Augenblick später dazu

**Außerdem**
- Neue Anleitung „Sonnenvorhersage“ unter Mehr → Anleitungen

**Behoben**
- Links in den Hinweisen unter Eingabefeldern waren nicht als Links zu erkennen

## 1.10.0
Geräte zur günstigsten Zeit einschalten (Paket-Version 13 – nach dem Update einmal Einrichtung → „Aktualisieren“,
sonst kennt Home Assistant die Preise im Voraus nicht)

**Automationen**
- **Zur günstigsten Zeit einschalten**: neue Vorlage. Du sagst, wie lange ein Gerät läuft. Home Assistant sucht dazu die
  billigsten Stunden am Stück und startet es, auf Wunsch nur in einem Zeitraum wie 20 bis 6 Uhr
- Schon beim Einstellen siehst du die Kurve mit den gewählten Stunden, ihren Preis und wie viel weniger das ist als im
  Tagesschnitt. Der Rückblick zeigt, wann das Gerät in den letzten sieben Tagen gelaufen wäre
- Nach dem Speichern bereitet der Baukasten auf Wunsch das Ausschalten danach vor
- **Strom ist günstig**: Meldung aufs Handy, wenn tagsüber die billigsten Stunden anfangen und bis wann sie dauern
- **Auto günstig laden**: nachts in den billigsten Stunden, sonst mit Sonne. Die Vorlage erscheint, sobald die Wallbox
  verbunden ist
- Es fällt nichts aus: Fehlen die Preise, startet das Gerät so spät wie möglich im Zeitraum. War Home Assistant gerade
  aus, holt es den Start zwei Minuten nach dem Hochfahren nach

**Energie**
- Karte „Strompreis“: Mit einem Tipp wird aus der angezeigten günstigsten Zeit ein fertiger Ablauf

## 1.9.0
Stromkosten und Strompreis (Paket-Version bleibt 12 – keine Neuinstallation nötig)

**Energie**
- **Was der Strom kostet**: Der Verlauf zeigt auf Wunsch Euro statt Kilowattstunden. Für jeden Tag, jede Woche und jeden
  Monat steht da, was der Strom aus dem Netz gekostet hat, was Sonne und Batterie gespart haben und was es fürs
  Einspeisen gab. Das geht auch rückwirkend, soweit Home Assistant den Börsenpreis schon aufzeichnet
- **Strompreis heute und morgen**: neue Karte mit dem Preis von jetzt, der Kurve des Tages und der günstigsten Zeit für
  1, 2, 3 oder 5 Stunden am Stück. Die Preise für morgen kommen gegen 13 Uhr dazu
- Dafür einmal den **Stromtarif** eintragen, er gilt für alle im Haus: den Aufschlag aus dem Vertrag oder den
  Gesamtpreis, den die App deines Anbieters gerade zeigt. Ein fester Preis geht auch
- Ändert sich der Preis, trägst du ihn mit „Neuer Preis ab …“ ein. Davor gilt weiter der alte
- Lädt die Batterie aus dem Netz, zieht Jotunland das von ihrer Ersparnis ab

**Außerdem**
- Startseite: „Netz“ nennt den Preis je Kilowattstunde, solange Strom bezogen wird. Das Schild am Hausbild zeigt den
  ganzen Strompreis statt nur den der Börse
- Baukasten: Schwellen für den Börsenpreis lassen sich fein einstellen, zum Beispiel „unter 0,05 EUR/kWh“
- Neue Anleitung „Börsenpreis und Stromkosten“ unter Mehr → Anleitungen

**Behoben**
- Preise in EUR/kWh waren auf eine Stelle gerundet, aus 0,144 wurde 0,1
- Eine aufgeklappte Tabelle im Verlauf machte die ganze Seite auf dem Handy zu breit
- Fehlten für einen Tag die ersten feinen Messwerte, blieb der Anfang der Kurve leer. Jetzt springen Stundenwerte ein

## 1.8.0
Dimmen mit dem Taster (Paket-Version bleibt 12 – keine Neuinstallation nötig)

**Dimmen**
- **Taste halten macht heller oder dunkler, Loslassen stoppt**: neue Vorlage „Dimmen mit dem Taster“ unter
  Automationen → Neu. Geht auch mit mehreren Lampen und mit Bedingungen, in drei Geschwindigkeiten
- Taste einmal lange halten und loslassen: Der Baukasten erkennt beides und stellt die Richtung passend ein. „Heller“
  macht heller, eine einzelne Taste wechselt ab
- Viele kleine Funktaster melden das Loslassen nicht. Dann macht jeder Druck eine Stufe, auch schnell hintereinander
- **Gleich ausprobieren**: Knopf auf dem Handy gedrückt halten dimmt die echte Lampe, genau so wie später die Taste
- Nach dem Speichern bereitet der Baukasten auf Wunsch die passende zweite Taste vor: „Dunkler“ zu „Heller“, „Aus“ zu
  „Ein“, kurz drücken zu lange halten

**Außerdem**
- Tasten von Wandschaltern und größeren Fernbedienungen heißen jetzt auch deutsch: „Oben lange halten“, „Szene 3
  drücken“. Bisher stand da oft der englische Name aus dem Gerät
- Wer einen neuen Taster verbindet, bekommt Dimmen gleich vorgeschlagen
- Der Verlauf zeigt jeden Lauf eines eigenen Ablaufs nur noch einmal, mit Grund. Bisher stand er doppelt da, und nach
  jedem Speichern hieß es kurz „Nicht erreichbar“
- Letzte Läufe nennen bei Tastern die gedrückte Taste statt einer technischen Adresse
- „Rückgängig“ nach dem Entfernen eines Schritts stellt genau den Stand von vorher wieder her

## 1.7.0
Stromfluss und Hausbild laufen flüssig, Feiertage im Heizplan (Paket-Version 12 – nach dem Update einmal
Einrichtung → „Aktualisieren“, sonst fehlt die Auswahl der Feiertage)

**Flüssiger**
- **Stromfluss, Wetter und Hausbild sind neu gebaut**: eine Zeichenfläche statt vieler kleiner bewegter Teile. In
  Chrome und in der Android-App zeichnet ein eigener Thread, Tippen und Scrollen warten nicht mehr auf die Bewegung.
  In Safari und auf dem iPhone bremste das alte Hausbild die ganze Seite, das ist vorbei
- Die Bewegung richtet sich nach dem Gerät: Kommt es nicht mit, wird sie sparsamer. Außerhalb des Bilds und hinter
  offenen Blättern ruht sie
- Seiten und Blätter öffnen beim ersten Antippen spürbar schneller: Alles ist schon geladen, und eine eingebaute
  Wartezeit von 0,3 Sekunden ist weg
- Jede Meldung aus Home Assistant macht weniger Arbeit

**Der Strom fließt nicht?**
- Viele Handys bitten Apps um weniger Bewegung (Bedienungshilfen, Energiesparen). Jotunland sagt das jetzt direkt am
  Bild; ein Tipp auf „Bewegen“ lässt den Strom trotzdem fließen
- Neu unter Mehr → **Bewegung**: Automatisch, An oder Aus. Darunter steht, wie flüssig es auf diesem Gerät läuft
- Steht das Bild still, zeigen Pfeile, wohin der Strom fließt

**Heizplan**
- **Feiertage zählen wie Samstag und Sonntag**, sobald „Am Wochenende andere Zeiten“ eingeschaltet ist, fürs Haus und
  für Heizkörper mit eigenem Heizplan. Bundesweite Feiertage gelten gleich, mit deinem Bundesland auch die regionalen
  (Heizung → Heizprogramm → „Sa, So, Feiertage“). Abschalten geht mit „Keine“
- Home Assistant rechnet die Feiertage selbst aus, dafür braucht es kein Internet
- Der Verlauf nennt den Grund: „Komfort 21,0 °C – Heizzeit 08:00–23:00 (1. Weihnachtstag)“

**Behoben**
- Geräte, die während einer Unterbrechung in Home Assistant gelöscht wurden, blieben bis zum Neuladen stehen
- Springende Zahlen waren für einen Augenblick leer
- Nach einem Neustart hieß es „die Automationen laufen“, obwohl Home Assistant noch hochfuhr. Jetzt steht oben
  „Home Assistant startet noch“, bis alles da ist

## 1.6.0
Lebendes Hausbild, animierter Energiefluss, Zeitraffer und ein neuer Baukasten (Paket-Version bleibt 11 – keine
Neuinstallation nötig)

**Haus**
- **Das Hausbild zeigt, was wirklich los ist**: Sonne und Mond ziehen nach Uhrzeit, Wolken, Regen, Schnee und Wind
  kommen vom Wetter in Home Assistant. Nachts wird die ganze Karte dunkel, auch im hellen Design
- Batterie und Warmwasserspeicher stehen so hoch wie ihr Messwert. Beim Laden steigt Licht auf, beim Heizen Blasen
- Jedes Fenster gehört zu einem Raum: Es glüht, wenn dort geheizt wird, leuchtet bei Licht und klappt auf, wenn der
  Fensterkontakt offen meldet. Das Auto fährt herein, sobald es angesteckt ist; der Schornstein raucht, wenn der
  Kessel brennt
- **Zeitraffer** (Knopf „24 h“, am Rechner „Zeitraffer“): spielt die letzten 24 Stunden mit den echten Werten ab.
  Auf der Sonnenkurve darunter fährst du mit dem Finger an jede Stelle des Tages
- Himmel antippen öffnet das Wetter. Die Schilder am Haus gibt es erst ab 1280 Pixeln Breite (vorher 1080), weil sie
  auf Tablets übereinander standen. Darunter tippst du die Bauteile direkt an

**Energie**
- **Energiefluss mit Herkunft**: Der Strom wandert von der Quelle zum Ziel, schneller und dicker bei mehr Leistung.
  Der Ring ums Haus und die Zeile darunter sagen, wie viel gerade von Dach, Batterie und Netz kommt
- Zahlen laufen zum neuen Wert, statt zu springen

**Baukasten**
- **Vorlagen führen Schritt für Schritt** durch alles, was fehlt. Es stehen nur welche da, für die es Geräte im Haus gibt
- **Rückblick**: zeigt schon vor dem Speichern, wann der Ablauf in den letzten sieben Tagen gelaufen wäre. Eine
  Schwelle ziehst du direkt auf dem echten Verlauf
- Mehrere Geräte je Schritt, „Eines genügt“, „Warten, bis …“, „Höchstens alle …“, Kommen und Gehen, Platzhalter in
  Meldungen ([Gerät], [Wert], [Uhrzeit])
- **Letzte Läufe** mit Grund, wenn eine Bedingung den Ablauf aufgehalten hat. Schritte ausprobieren und am Griff
  verschieben
- Hinweise auf Denkfehler, bevor gespeichert wird; fehlt später ein Gerät, warnt die Liste
- Entwürfe überstehen das Neuladen, Löschen lässt sich zurücknehmen
- Die Zurück-Taste am Handy schließt Blätter Schritt für Schritt, statt die Seite zu verlassen

**Außerdem**
- Neues Gerät: Vorschläge führen direkt in den Baukasten, schon mit dem Gerät gefüllt
- Bewegung läuft auf der Grafikkarte und nur, solange sie zu sehen ist. Wer „Bewegung reduzieren“ eingestellt hat,
  sieht ein ruhiges Bild

## 1.5.0
Eigene Heizzeiten am Wochenende (Paket-Version 11 – nach dem Update einmal Einrichtung → „Aktualisieren“,
sonst fehlt der Schalter)

- **„Am Wochenende andere Zeiten“** im Heizprogramm: Samstag und Sonntag bekommen eigene Zeiten, umschalten mit
  „Mo – Fr“ und „Sa + So“. Aus, bis du es einschaltest; vorbelegt ist 08:00 bis 23:00 Uhr
- Dasselbe je Heizkörper mit eigenem Heizplan. Ohne diesen Schalter gelten seine Zeiten weiter an allen Tagen
- Eine Heizzeit gehört zu dem Tag, an dem sie beginnt: Geht sie am Freitag bis 1 Uhr, läuft sie auch am
  Samstagmorgen bis 1 Uhr zu Ende
- **Favoriten auf der Startseite**: Licht, Rollladen, Steckdose oder Messwert anheften und direkt schalten.
  Auswählen über „Favoriten wählen“ oder den Stern im Blatt eines Geräts, Reihenfolge änderbar. Gespeichert je
  Benutzer in Home Assistant, also auf Handy und Rechner gleich
- **Was als Nächstes kommt**: Heizung und Raumblatt sagen, wann der Heizplan wechselt und auf welche Temperatur
- **Boost beenden**: läuft er, zeigt die Startseite die Restzeit; Antippen stellt den Heizplan sofort wieder her
- Alle Lichter aus direkt auf der Startseite, mit „Rückgängig“; Schnellaktionen als Kacheln, weiter oben
- Stellschrauben in sinnvoller Reihenfolge statt alphabetisch
- Verlauf nach Mitternacht leer? Ein Knopf zeigt auch gestern
- Behoben: War das Add-on kurz weg, während die Oberfläche eine Seite nachlud (etwa bei einem Update), landete sie
  auf der Fehlerseite des Browsers. Jetzt wartet sie und macht von selbst weiter
- Nach einem Update zeigt eine noch offene Seite „Jotunland wurde aktualisiert“ mit „Neu laden“
- Das Add-on stoppt sofort statt auf offene Verbindungen zu warten – Updates und Neustarts gehen schneller
- Bessere Kontraste, größere Schrift im Energiefluss und an den Achsen, Gründe der Regelungen nicht mehr abgeschnitten

## 1.4.0
Taster und Fernbedienungen (Paket-Version bleibt 10 – keine Neuinstallation nötig)

- **„Taster oder Fernbedienung“** als Auslöser im Baukasten: Blatt öffnen, Taste drücken, fertig. Jotunland hört mit
  und erkennt Gerät und Druckart (kurz, doppelt, lange). Das klappt auch beim allerersten Druck – vorher kennt
  Zigbee2MQTT die Taste noch gar nicht. Bekannte Tasten stehen auch zur Auswahl
- **„Umschalten“** als neue Aktion für Lampen, Schalter und Ventilatoren. Am Taster ist sie vorgewählt
- Vorlage „Taster belegen“, auch gleich nach dem Koppeln eines neuen Tasters
- Taster an Zigbee2MQTT werden als „Taster“ erkannt und bekommen beim Einrichten einen passenden Namen
- Abläufe mit Taster, die im Editor von Home Assistant gebaut wurden, lassen sich jetzt im Baukasten ändern
- Behoben: Auf sehr schmalen Handys ragten lange Wörter aus der Auswahl

## 1.3.0
Eigener Heizplan je Heizkörper, neue Bedienung (Paket-Version 10 – nach dem Update einmal
Einrichtung → „Aktualisieren“, sonst fehlen die eigenen Heizpläne)

**Heizung**
- **Eigener Heizplan** im Raumblatt: „Wie das Haus“, „Eigene Werte“ (Komfort- und Absenktemperatur, eigene
  Zeiten) oder „Nur von Hand“. Ohne Auswahl bleibt alles, wie es war
- Gestellt wird nur noch, wo sich etwas ändert: Von Hand Verstelltes bleibt bis zum nächsten Wechsel dieses
  Heizkörpers. „Abwesend“ und „Boost“ richten sich nach den eigenen Werten
- Heizzeiten dürfen über Mitternacht gehen; zwei gleiche Zeiten heißen den ganzen Tag Komfort
- Wechselt der Heizplan, während ein Fenster offen ist, gilt nach dem Schließen der neue Sollwert

**Bedienung**
- Drehregler für die Solltemperatur und ein Tagesband, auf dem man die Heizzeiten zieht
- Seitlich über eine Kachel wischen dimmt Lampen und fährt Rollläden
- Hausbild auf dem Handy: Dach, Auto, Fenster und Speicher lassen sich antippen
- „Licht aus“ lässt sich rückgängig machen, mit der Helligkeit von vorher
- Zahlen rollen, Auswahl und Blätter gleiten. Wer im System „Bewegung reduzieren“ eingestellt hat, sieht das nicht
- Behoben: Die Esc-Taste schloss ein Blatt nicht, wenn das zuletzt bediente Feld gerade gesperrt war

## 1.2.0
Heizen nach dem Raumthermometer (Paket-Version bleibt 9 – keine Neuinstallation nötig)

- **„Nach Raumfühler heizen“** im Raumblatt, für Thermostate, die einen externen Fühler annehmen (z. B.
  SONOFF TRVZB an Zigbee2MQTT): Das Thermostat regelt nach dem Raumthermometer im selben Raum statt
  nach seinem Fühler direkt am Heizkörper. Aus, bis du es einschaltest
- Der Raumwert geht bei jeder Änderung und alle 30 Minuten an das Thermostat. Meldet der Raumfühler
  länger nichts, misst das Thermostat wieder selbst, und umgekehrt. Beides steht als Entscheidung im Verlauf
- Hinweis auf der Startseite, wenn der Raumfühler fehlt oder die Übertragung angehalten wurde
- Beim Anlernen eines Thermostats oder Raumthermometers wird die Verbindung gleich angeboten

## 1.1.0
Geräte anlernen und Automationen bauen (Paket-Version bleibt 9 – keine Neuinstallation nötig)

**Neues Gerät** (Geräte → „Neues Gerät“)
- Zigbee-Geräte direkt in Jotunland koppeln: zwei Minuten Countdown, gefundene Geräte erscheinen live
- Raum antippen (oder neu anlegen), der Name wird vorgeschlagen („Fenster Büro“); Name, Raum und
  saubere IDs landen in Zigbee2MQTT und Home Assistant. IDs, die schon in einer Automation, einem
  Skript oder einer Szene stehen, bleiben unverändert
- Danach: Gerät gleich testen, Funkqualität sehen und mit einem Tipp eine passende Automation anfangen
- Schon verbundene Geräte ohne richtigen Namen und Funde im Netzwerk stehen auf derselben Seite

**Neue Automation** (Automationen → „Neu“)
- Baukasten **Wenn → Nur wenn → Dann** mit Vorlagen: Sonnenstrom nutzen, Licht am Abend oder bei
  Bewegung, Fenster vergessen, Raum absenken, Erinnerung, beim Verlassen
- Gespeichert wird eine normale Home-Assistant-Automation – auch im HA-Editor zu bearbeiten. Umgekehrt
  öffnet der Baukasten HA-Automationen, die er vollständig versteht; andere verlinkt er nur
- Nach dem Speichern bereitet er auf Wunsch das Gegenstück vor (einschalten → wieder ausschalten)
- Jede Ausführung steht mit Grund als Entscheidung im Verlauf

**Verbessert**
- Zigbee-Steckdosen ohne Strommessung werden als Steckdose erkannt, Kontakte „door and window“ als Fenster

## 1.0.0
Oberfläche von Grund auf überarbeitet (Paket-Version bleibt 9 – keine Neuinstallation nötig)

**Handy**
- Feste Leiste unten mit Haus, Heizung, Energie, Geräte und Mehr; nichts läuft mehr über den Rand
  (geprüft bei 320, 393, 820 und 1440 Pixeln)
- Antippen öffnet ein Blatt von unten: Räume, Batterie, Wallbox, Warmwasser und jedes Gerät mit
  Bedienung und Verlauf (24 Stunden / 7 Tage)
- Regler verstellen sich beim Scrollen nicht mehr aus Versehen

**Neu**
- **Energieverlauf** nach Tag, Woche und Monat: erzeugt, verbraucht, eingespeist, bezogen, Autarkie,
  Ladestand – aus der Statistik von Home Assistant, auch als Tabelle
- **Hinweise** auf der Startseite: Rauch, Wasser, Kesselstörung, Thermostat offline, offene Fenster,
  leere Batterien
- **Raumblatt** mit Temperaturverlauf (gemessen und Soll) und allen Geräten des Raums
- Geräte: Farbtemperatur, Rollladenposition, „Lichter aus“ je Raum, Suche nach Name und Raum
- Das Haus zeigt Tag und Nacht, Wolken und beleuchtete Fenster
- Stellschrauben nach Thema sortiert; dunkle Darstellung neu abgestimmt

**Zuverlässiger**
- Nach Handy-Ruhezustand oder Neustart von Home Assistant verbindet sich die Seite selbst neu und
  sagt solange, dass die Werte nicht aktuell sind
- Eine geänderte Solltemperatur geht nicht mehr verloren, wenn man die Seite sofort verlässt
- Jeder Schaltbefehl zeigt „wird übernommen“ und meldet, wenn das Gerät nicht reagiert
- „Alles aus“ und „Automation jetzt ausführen“ fragen vorher nach
- Ein Fehler in einer Karte legt nicht mehr die ganze Seite lahm
- Tage mit Zeitumstellung (23/25 Stunden) werden richtig gerechnet

**Schneller**
- Ein neuer Messwert zeichnet nur noch die Stelle neu, die ihn zeigt
- Seiten werden bei Bedarf geladen, Dateien gepackt übertragen und dauerhaft gemerkt
- Verlauf und Logbuch holen nach dem ersten Laden nur noch das Neue

**Entwicklung:** `npm test` prüft Energiebilanz, Läufe, Hinweise und Zustandsspeicher

## 0.12.0
Funk und Rückmeldung der Thermostate (Paket-Version 9)
- **„keine Rückmeldung“ mit Grund:** bestätigt ein Gerät einen Befehl nicht, steht jetzt dabei,
  woran es wahrscheinlich liegt – „Funk schwach (21/255)“, „Gerät offline“ oder „Gerät hat den
  Befehl nicht bestätigt“. Die Funkqualität kommt vom Zigbee2MQTT-Sensor …_linkquality am selben
  Gerät (in Home Assistant oft deaktiviert – dann wird nichts geraten)
- **Schild „Funk schwach“** auf Thermostat-Karten, Gerätekacheln und den Raum-Schildern am Haus,
  wenn die Funkqualität unter 40/255 liegt
- **Heizung – nicht übernommene Sollwerte im Logbuch:** „Thermostate stellen“ wartet einmal bis zu
  60 s und meldet unter „Jotunland Heizung“ z. B. „Nicht übernommen: Thermostat Schlafzimmer
  (Ist-Soll 17 °C statt 16 °C)“. Haben alle übernommen, gibt es keinen Eintrag
- **Heizzeiten:** die Entscheidung steht jetzt vor dem Stellen im Logbuch (nicht erst nach der Wartezeit)

## 0.11.1
- **Falsche Wallbox erkannt:** der Schalter „AdGuard Home Abfrageprotokoll“ wurde als
  Wallbox-Schalter zugeordnet („epro“ steckt in „Abfrag**epro**tokoll“). Hersteller-Erkennung für
  Wallbox, Fröling und my-PV jetzt mit Wortgrenzen – nach dem Update im Assistenten „Aktualisieren“

## 0.11.0
Prüfung und Fehlerbehebung (Paket-Version 8)
- **AC THOR – Batterie-Vorrang wirkt:** unter dem Vorrang bekommt der Heizstab nur echte
  Einspeisung. Lädt die Batterie gerade mit dem Rest, fährt er schrittweise zurück (vorher
  nahm er der Batterie bis zu 2,7 kW weg)
- **AC THOR – sicher nach Neustart:** ohne Netz-/Batteriewerte wird kein alter Sollwert mehr
  geschrieben; beim Wechsel Hand → Automatik startet die Automatik bei 0 statt mit einem
  stundenalten Wert
- **AC THOR – Modbus:** 200 ms Abstand zwischen Anfragen, Ist-Leistung alle 15 s – behebt die
  Fehler „transaction id mismatch“
- **Paket ohne Platzhalter-Fehler:** Automationen für Wallbox und Pelletkessel werden nur
  eingespielt, wenn die Geräte zugeordnet sind (keine „unknown entity“-Meldungen mehr beim Start)
- **Wallbox:** PV-Überschuss pausiert auch, wenn der Überschuss schon beim Umschalten fehlt;
  „Ladevorgang beendet“ rechnet kW richtig um; Überschuss ohne doppelt abgezogene Batterie
- **Fenster-Blueprint:** stellt die Heizung nicht mehr auf „aus“ zurück, wenn mehrere Fenster
  offen waren, und vergisst den gespeicherten Zustand nach dem Wiederherstellen
- **Neu installieren:** nach einer geänderten Zuordnung bietet der Assistent das Einspielen an
- **Installation:** eigene Einstellungen (z. B. 1 Phase, Batterie-Vorrang 0 %) werden beim
  Aktualisieren nicht mehr auf Startwerte gesetzt; Fehler in Hausregeln werden angezeigt;
  benannte Pakete und absolute Pfade funktionieren; Dateien werden atomar geschrieben
- **Oberfläche:** verbindet sich nach einem HA-Neustart selbst neu (kein Anmeldeformular im
  Add-on), Regler bei nicht verfügbaren Geräten gesperrt statt „NaN“, Solltemperaturen ohne
  Rundungsfehler bestätigt, „Heute“ wechselt um Mitternacht, Verlauf zeigt immer den
  gewählten Zeitraum

## 0.10.2
- **Schilder bleiben angeschlossen:** wird ein Schild von PV, Netz, Batterie, Warmwasser oder
  Wallbox verschoben, läuft eine Leitung vom Bauteil bis zum Schild – beim Ziehen sofort, mit
  denselben Energiepunkten wie am Bauteil. „Zurücksetzen“ nimmt sie wieder weg

## 0.10.1
- **Haus auf dem Handy:** das Bild lässt sich seitlich wischen, die Schilder bleiben darauf,
  und die Ansicht beginnt mittig auf dem Haus. Aufgeklappte Schilder bleiben im sichtbaren
  Ausschnitt, der Überschuss passt immer auf den Bildschirm
- **Ruhiger:** Einrichtungs- und Demo-Hinweis sind schlichte Flächen, nur noch das Haus und
  der Überschuss leuchten. Die Sonne steht still, die Punkte zeigen den Energiefluss. Die
  Leiste unten ist einfarbig statt Glas – flüssiger auf älteren Handys
- **Lesbarer:** Entscheidungen der Regelungen werden nicht mehr abgeschnitten, auch nicht
  ohne Maus. Solltemperaturen immer als „23,0 °C“. Ganze Schriftgrößen, Leiste unten ab 11 px,
  keine enge Laufweite mehr bei kleiner Schrift
- **Daumen:** Bedienelemente auf dem Handy mindestens 44 pt hoch
- **Eine Bezeichnung:** die Startseite heißt überall „Haus“ (vorher auch „Übersicht“ und „Start“)

## 0.10.0
- **Tag als Standard:** die helle Ansicht gilt jetzt immer; Nacht oder „wie das Gerät“
  unter Einrichtung → Darstellung
- **Energie in Bewegung:** auf dem Haus wandern Punkte durch die Leitungen – PV vom Dach,
  Netz (Bezug/Einspeisung), Batterie (Laden/Entladen), Heizstab und Wallbox, schneller bei
  mehr Leistung. Die Sonne dreht sich, solange PV erzeugt; oben links steht der Überschuss
  und wohin er geht
- **Ziehen auch auf Tablets:** die Schilder stehen bis 520 px Breite auf dem Haus und lassen
  sich verschieben (vorher erst ab 760 px)
- **Anleitungen** unter Einrichtung: Zigbee2MQTT öffnen und anlernen, Sonoff-Thermostat,
  Enphase, Wallbox per OCPP, AC THOR, Fröling – kurz zusammengefasst mit Links zum Original

## 0.9.0
- **Neue Startseite „Haus“:** das ganze Haus als 2,5D-Abbildung mit PV, Netz, Batterie,
  Warmwasser, Wallbox und Räumen. Bauteile färben sich, solange sie arbeiten; das Netzkabel
  läuft bei Bezug und Einspeisung. Nur echte Werte aus Home Assistant
- **Regler in Schildern:** Tippen klappt die Stellschrauben auf – AC-THOR-Modus und
  Handleistung, Solltemperatur der Räume, Wallbox-Lademodus, Sommerbetrieb …
- **Bearbeiten:** Schilder verschieben, entfernen und Werte aus der Ablage auf das Haus
  ziehen (Verbrauch, Außen, Strompreis, Raumfühler, Komforttemperatur …). Die Anordnung
  wird pro Benutzer in Home Assistant gespeichert
- **Neues Design:** warme Papiertöne bei Tag, dunkles Grün bei Nacht, Pastellflächen je
  Energieart, runde Schrift (Nunito, Hanken Grotesk, Sarina – im Add-on enthalten)

## 0.8.0
- **Statuszeilen:** Wallbox, Heizung und Warmwasser zeigen die letzte Entscheidung ihrer
  Regelung mit Grund, z. B. „Absenkung 18,0 °C – außerhalb der Heizzeit 06:00–22:00“.
  Live über das Logbuch, Tippen öffnet den Verlauf
- Wallbox- und Heizregeln schreiben ihre Entscheidungen ins Logbuch, auch übersprungene
  Thermostate mit Grund (Paket-Version 7 – im Assistenten „Aktualisieren“)
- **Rückmeldung beim Tippen:** „wird gesendet …“, bis das Gerät den Wert selbst meldet –
  Thermostat 15 s, Schalter/Licht 10 s, Wallbox bis sie lädt (60 s), AC THOR bis der
  Heizstab ±10 % der Handleistung aufnimmt. Sonst „keine Rückmeldung“ und die Anzeige
  springt auf den echten Wert zurück
- **Sperren am Bedienelement:** „gesperrt: Speicher voll“ an der Handleistung,
  „gesperrt: Fenster offen“ / „Sommerbetrieb“ am ausgeschalteten Thermostat

## 0.7.0
- Neues Design: Flächen in Ebenen, feine Ränder, weichere Schatten, getönte Karten je Gerät,
  größere Zahlen; Auswahlen als Segment-Schalter, schwebende Leiste unten auf dem Handy,
  Fokusrahmen für Tastatur, ruhiger bei „Bewegung reduzieren“; hell und dunkel
- Start: Leiste **Jetzt** (Solar, Haus, Batterie, Netz, Wallbox, Warmwasser) zum Wischen,
  Räume als Kacheln, kompakter Kopf

## 0.6.1
- Oberfläche flüssiger: die Geräteerkennung läuft nicht mehr bei jedem Messwert neu, sondern
  nur, wenn Entitäten oder Geräte dazukommen oder wegfallen; neu gezeichnet wird höchstens
  5× pro Sekunde. Eine Zuordnung wechselt nicht mehr, nur weil ein Sensor kurz „nicht
  verfügbar“ ist
- Meldungen (Kessel-Störung, Pelletvorrat, Laden fertig …) gehen an **jedes** Handy mit der
  Home-Assistant-App statt nur an eines (Paket-Version 6)

## 0.6.0
- Hausregeln im Repo: jede `*.yaml` in `jotunland/haus/` (z. B. die AC-THOR-Regelung) wird
  beim Installieren/Aktualisieren mit nach `/config/packages/` gespielt – mit Sicherung,
  Validierung, Konfigurationsprüfung und automatischem Zurücksetzen
- Geheimes (IP-Adressen, Passwörter) per `!secret`: der Assistent zeigt fehlende Werte und
  trägt sie in `/config/secrets.yaml` ein (vorhandene Werte werden nie überschrieben)
- Verständliche Meldung, wenn Home Assistant bei der Installation nicht erreichbar ist

## 0.5.1
- AC-THOR-Karte: Bei „Speicher voll“ stehen Messwert und Temperaturgrenze im Hinweis,
  dazu, wie die Sperre wieder freigegeben wird – und eine Warnung, falls die Sperre
  hängt (Messwert deutlich unter der Grenze)

## 0.5.0
- Neue Seite **Verlauf**: wann AC THOR und Wallbox gelaufen sind (Zeitstrahl je Tag,
  Dauer, kWh, Ø/max Leistung) und ein Ereignisprotokoll aus dem Logbuch – Automationen,
  Entscheidungen der Regelungen („Jotunland …“), Schaltvorgänge und Eingriffe von Hand,
  jeweils mit Auslöser; wiederkehrende Einträge zusammengefasst
- AC-THOR-Karte zeigt alle AC-THOR-Stellschrauben (auch Modus/Handleistung der eigenen
  Regelung), die heutigen Läufe und erklärt, warum nicht geheizt wird („Speicher voll“,
  Handbetrieb ohne Leistungsaufnahme)
- Fehlgeschlagene Befehle werden sichtbar gemeldet (mit Grund von Home Assistant);
  Schieberegler springen dann auf den echten Wert zurück

## 0.4.0
- Hausbatterie: eigener Knoten im Energiefluss (Laden/Entladen, Ladestand) und
  Batterie-Karte unter Energie; Hausverbrauch und Autarkie berücksichtigen die Batterie
- PV-Überschussladen berücksichtigt Batterie und Warmwasser: Reihenfolge
  Haus → Batterie (bis „Batterie-Vorrang“) → Auto → Warmwasser; für PV-Laden wird nie
  Netzstrom gekauft oder die Batterie entladen (Paket-Version 5, neue Platzhalter für
  Netz, Batterie und Warmwasserleistung)
- Erkennung: Stichwörter werden nur noch in Name/ID gesucht, nicht in der Modellbezeichnung
  (Enphase-Modelle heißen „…net-consumption CT“ und wurden dadurch alle ausgeschlossen);
  deutsche Envoy-Namen („Nettostromverbrauch“) werden erkannt, OCPP-Wallboxen ebenso

## 0.3.0
- go-e Charger: Gesamtleistung (nrg_11) wird sicher erkannt, Ladefreigabe
  funktioniert auch mit Rohwerten (frc 1/2)
- Nach der Installation prüft das Add-on das Systemprotokoll und zeigt
  Ladefehler des Pakets im Assistenten an
- Werkzeuge für die Arbeit im Heimnetz (tools/): Geräte finden, Signale
  beobachten, Automationen prüfen, einspielen und nachverfolgen

## 0.2.0
- Jotunland als Home-Assistant-Add-on (Ingress, automatische Anmeldung)
- Einrichtungs-Assistent: Geräte benennen, Automationen installieren,
  Startwerte, PV-Laden – jeweils mit einem Klick
- Installation mit Sicherung, Konfigurationsprüfung und automatischem Zurücksetzen
- Fenster-Automationen werden pro Raum automatisch erzeugt
- Thermostate werden einzeln und fehlertolerant gestellt; Sommerbetrieb merkt
  sich den vorherigen Zustand
- Meldungen gehen immer an Home Assistant, aufs Handy sobald die App verbunden ist

## 0.1.0
- Erste Version: Übersicht, Heizung, Energie, Geräte, Automationen, Einrichtung
