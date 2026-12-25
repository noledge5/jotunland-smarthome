# Jotunland

Moderne Oberfläche für dein Zuhause: Energiefluss (Enphase-PV, Wallbox,
AC THOR), Heizung (Thermostate, Fröling-Pelletkessel), alle Zigbee-Geräte,
Automationen – am Handy und am PC.

## Erste Schritte

1. **Starten** und **Jotunland** in der Seitenleiste öffnen (der Eintrag wird
   beim ersten Start automatisch angelegt).
2. Unter **Einrichtung → Assistent** die offenen Punkte antippen:
   - **Geräte erkannt** – Jotunland findet Enphase, Wallbox, AC THOR und Fröling
     selbst. Falls etwas fehlt: unter *Zuordnung* auswählen.
   - **Geräte verständlich benennen** – aus „0x00158d…“ oder „TS0601“ wird
     z. B. „Thermostat Wohnzimmer“, fehlende Räume werden ergänzt.
   - **Automationen installieren** – ein Klick. Jotunland
     - legt eine Sicherung unter `/config/jotunland_backup/` an,
     - aktiviert `packages` in der `configuration.yaml` (falls nötig),
     - speichert `packages/jotunland.yaml` und den Fenster-Blueprint,
     - lässt Home Assistant die Konfiguration prüfen – bei einem Fehler wird
       alles automatisch zurückgesetzt,
     - startet Home Assistant neu und setzt danach sinnvolle Startwerte.
   - **PV-Überschussladen einschalten** – ein Klick.

Mehr ist nicht zu tun.

## Haus und Zeitraffer

Das Hausbild zeigt nur, was Home Assistant wirklich meldet: Himmel und Wetter, Füllstand von Batterie und
Warmwasserspeicher, das Auto an der Wallbox, Rauch bei brennendem Kessel. Jedes Fenster steht für einen Raum: orange
heißt „heizt“, gelb „Licht an“, aufgeklappt „Fenster offen“. Hat ein Gerät in Home Assistant keinen Raum, entscheidet
sein Name („Fenster Schlafzimmer“). Ein Bauteil antippen öffnet seine Bedienung.

„24 h“ (am Rechner „Zeitraffer“) spielt die letzten 24 Stunden ab. Mit dem Finger auf der Kurve springst du an eine
Stelle des Tages, das × führt zurück zu jetzt. Die Werte kommen aus dem Verlauf von Home Assistant.

## Stromkosten

**Energie → Strompreis** zeigt, was die Kilowattstunde gerade kostet, wie es heute und morgen weitergeht und wann es am
günstigsten ist. **Energie → Verlauf → Kosten** rechnet aus, was der Strom gekostet hat und was Sonne und Batterie
gespart haben.

- **Stromtarif eintragen** (einmal, gilt für alle im Haus): beim dynamischen Tarif den Aufschlag aus dem Vertrag oder den
  Gesamtpreis, den die App des Anbieters gerade zeigt, sonst den festen Preis. Den Börsenpreis liefert die Integration
  **Nord Pool**, Schritt für Schritt unter Mehr → Anleitungen.
- **Neuer Preis ab …** trägt eine Preisänderung mit Datum ein. Für die Zeit davor gilt weiter der alte Preis.
- **Gespart** ist, was Sonne und Batterie ins Haus geliefert haben, zum Strompreis der jeweiligen Zeit. Was das Laden der
  Batterie aus dem Netz gekostet hat, ist abgezogen, sobald sie den Strom wieder abgibt. Warmwasser zählt nicht mit, denn
  ohne Überschuss heizt der Kessel.
- Gerechnet wird mit den Leistungswerten der Anlage, nicht mit dem Stromzähler, und ohne Grundpreis. Es gilt die Rechnung
  des Anbieters.

## Sonnenvorhersage

**Energie → Sonnenvorhersage** zeigt, wie viel Strom heute und morgen vom Dach kommt und wann davon etwas übrig bleibt.
„Übrig“ heißt: Das Haus braucht es nicht, und die Batterie ist schon voll.

- Sie braucht PV-Leistung, Netzleistung und eine Wettervorhersage mit Stundenwerten. Die bringt Home Assistant mit
  (**Met.no**), eine Anmeldung ist nicht nötig. Danach einmal Einrichtung → „Aktualisieren“.
- Jotunland lernt aus den letzten drei Wochen, was die Anlage je Uhrzeit bei Sonne und bei Wolken liefert, und aus den
  letzten zwei Wochen, was das Haus braucht. Ausrichtung und Größe der Module musst du nicht eintragen. Eine neue Anlage
  braucht ein paar Tage.
- Alle drei Stunden rechnet Home Assistant neu. **Wie gut war die Vorhersage?** vergleicht die letzten Tage mit dem, was
  wirklich kam.
- Es ist eine Vorhersage: Schnee auf den Modulen oder Nebel, den der Wetterbericht nicht kennt, sieht sie nicht kommen.

## Eigene Abläufe

**Automationen → Neu**: eine Vorlage antippen oder leer anfangen. Ein Ablauf besteht aus *Wenn* (Auslöser),
*Nur wenn* (Bedingungen) und *Dann* (Schritte der Reihe nach).

- Der **Rückblick** rechnet mit den echten Werten der letzten sieben Tage aus, wann der Ablauf gelaufen wäre.
- „Jetzt ausprobieren“ schaltet das Gerät wirklich, „Testmeldung schicken“ geht an alle Handys.
- **Dimmen mit dem Taster:** Taste halten macht heller oder dunkler, Loslassen stoppt. Beim Einrichten die Taste
  einmal lange halten und loslassen. Meldet der Taster das Loslassen nicht, macht jeder Druck eine Stufe – das liegt am
  Gerät. Stufenlos geht es laut Zigbee2MQTT zum Beispiel mit IKEA Rodret und Styrbar, dem Hue-Dimmschalter und dem
  Aqara-Taster WXKG11LM. Die SONOFF-Taster SNZB-01 und SNZB-01P können nur Stufen.
- **Zur günstigsten Zeit:** Der Ablauf sucht selbst die billigsten Stunden am Stück und startet, wenn sie anfangen. Du
  sagst nur, wie lange das Gerät läuft und ob es in einem Zeitraum fertig sein soll, etwa zwischen 20 und 6 Uhr.
  - Braucht die Integration **Nord Pool** und einmal Einrichtung → „Aktualisieren“, damit Home Assistant die Preise kennt.
  - Das Gerät muss loslaufen, sobald es Strom bekommt: Spülmaschine einräumen, Programm starten, Steckdose aus. Nach dem
    Speichern bereitet der Baukasten auf Wunsch auch das Ausschalten danach vor.
  - Fehlen die Preise, startet er so spät wie möglich im Zeitraum, damit nichts ausfällt. War Home Assistant gerade aus,
    holt er den Start zwei Minuten nach dem Hochfahren nach.
  - **Eigenen Strom einrechnen:** Ist laut Sonnenvorhersage Strom übrig, kostet er nur, was du sonst fürs Einspeisen
    bekämst. Sag dazu, wie viel das Gerät im Mittel braucht. Reicht die Sonne nur für einen Teil, zählt der Rest zum
    Preis aus dem Netz.
  - Die Zeit steht fest, sobald der Zeitraum beginnt. Kommt die Sonne dann doch nicht, läuft das Gerät mit Netzstrom.
  - Kommt die Sonne überraschend früher, muss er nicht warten: zusätzlich „PV-Überschuss“ als Auslöser wählen, es genügt
    eines.
- Unter **Letzte Läufe** steht, wann er lief und woran es lag, wenn nicht.
- Abläufe aus dem Editor von Home Assistant öffnet der Baukasten nur, wenn er sie vollständig darstellen kann.

## Was die Automationen tun

- **PV-Überschussladen:** Ladestrom folgt jede Minute dem Solarüberschuss, Pause
  nach 5 Minuten ohne genug Sonne. *Min + PV* lädt immer mit Mindeststrom.
- **Sofort laden:** volle Leistung; nach dem Ladeende Meldung und zurück auf
  PV-Überschuss.
- **Heizzeiten & Abwesenheit:** Komfort- oder Absenktemperatur für alle
  Heizkörper, die gerade heizen. Eigene Temperaturen und Zeiten je Heizkörper:
  Heizung → Raum antippen → Heizplan. Samstag und Sonntag
  können andere Zeiten haben: „Am Wochenende andere Zeiten“. Feiertage zählen
  dann dazu – bundesweite, mit deinem Bundesland auch die regionalen, oder keine.
- **Favoriten**: Haus → „Favoriten wählen“, oder den Stern im Blatt eines Geräts antippen. Gilt je Benutzer
  auf allen Geräten.
- **Fenster offen → Heizung aus:** pro Raum mit Fensterkontakt automatisch
  angelegt, danach wird der vorige Zustand wiederhergestellt.
- **Sommerbetrieb:** Heizkörper aus, Warmwasser macht der AC THOR; im Herbst
  kommt alles zurück wie vorher.
- **Warmwasser-Nachheizung, Kesselstörung, Pelletvorrat:** Meldungen in Home
  Assistant und – wenn die Home-Assistant-App verbunden ist – aufs Handy.

Alle Werte (Temperaturen, Zeiten, Ladestrom, Phasen …) stellst du in Jotunland
unter **Automationen → Stellschrauben** ein.

## Zugriff von unterwegs

Jotunland läuft über den Ingress von Home Assistant. Überall, wo du Home
Assistant erreichst (Home Assistant Cloud / Nabu Casa, VPN, Home-Assistant-App),
ist auch Jotunland da – mit deiner normalen Anmeldung.

## Rückgängig machen

- Paket entfernen: `packages/jotunland.yaml` löschen und neu starten.
- Jede Änderung an der `configuration.yaml` liegt als Sicherung in
  `/config/jotunland_backup/<Datum>/`.
- Umbenennungen von Geräten sind normale Home-Assistant-Namen und lassen sich
  unter *Einstellungen → Geräte* ändern.
