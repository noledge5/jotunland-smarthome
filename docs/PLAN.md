# Jotunland – offene Punkte und Plan

Stand: 24.12.2026 · Add-on 1.10.0 · Paket-Version 13

## Stand heute

- **Quelle der Wahrheit:** GitHub `main` (noledge5/jotunland-smarthome). Home Assistant installiert das Add-on
  von dort. Ablauf: Branch → PR → merge → in HA Add-on aktualisieren → Jotunland → Einrichtung → Assistent →
  „Aktualisieren“ (spielt Paket und Hausregeln ein, HA startet neu).
- **Hardware:** HA OS auf Raspberry Pi 5 (Daten auf SD-Karte). Synology DS124 (1 GB RAM) ist für HA ungeeignet –
  Entscheidung: auf dem Pi bleiben.
- **Zigbee:** Zigbee2MQTT + Mosquitto. Stick Sonoff ZBDongle-P (CC2652P) im USB-2-Port, Firmware
  Z-Stack 20250321 (geflasht am 21.11.2026), Kanal 11, Port fest über
  `/dev/serial/by-id/usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_…`. Noch **keine Router/Repeater** im Netz.
  Sicherung: `/config/zigbee2mqtt_backup_20261121-202100/`.
- **Geräte:** Thermostat Schlafzimmer + Kinderzimmer W (SONOFF TRVZB), Fenster Schlafzimmer (SNZB-04P),
  Temperatur Büro (SNZB-02D), Temperatur Wohnzimmer (Tuya). „Fenster offen → Heizung aus“ ist für das
  Schlafzimmer aktiv.
- **Funk (Linkquality, 0–255):** Schlafzimmer 43–51, Kinderzimmer 40–57 – schwach, aber nutzbar.

## Offen – braucht Hardware oder den Hausherrn

1. **Zigbee-Repeater kaufen** (Zigbee-Steckdose mit Netzteil, z. B. Sonoff S26R2ZB, IKEA Tretakt, ~10–15 €),
   zwischen Stick und Schlafzimmer einstecken. Größter Gewinn für die Funkqualität. Anlernen als erster
   echter Fall für „Neues Gerät“ (Geräte → „Neues Gerät“).
2. **Thermostat-Firmware 1.4.4** (beide TRVZB, Update in Zigbee2MQTT angeboten). Erst **nach** dem Repeater –
   ein OTA-Update dauert 30–60 min je Gerät und bricht bei schwachem Funk eher ab.
3. **Fröling Connect** neu anmelden (HA → Einstellungen → Geräte & Dienste → Fröling Connect: „Wrong username
   or password“). Danach im Assistenten „Aktualisieren“ – dann kommen Kessel-Meldungen dazu.
4. **SD-Karte → NVMe-SSD** am Pi 5 (M.2-HAT + kleine SSD, ~30–40 €). HA-Backups automatisch auf die Synology
   (HA → Einstellungen → System → Speicher → Netzwerkspeicher).
5. **Wallbox** (eProWallbox, OCPP): Wallbox auf `ws://<HA-IP>:9000/<Name>` einstellen, danach Zuordnung im
   Assistenten. Bis dahin installiert Jotunland keine Wallbox-Automationen.

## Erledigt mit 1.1.0: Geräte anlernen und Automationen bauen

Entscheidungen dazu:

- Umbenannt wird in Zigbee2MQTT mit `homeassistant_rename: false`; die IDs setzt Jotunland selbst über die
  Entity-Registry. So bleiben IDs stehen, die schon in einer Automation, einem Skript oder einer Szene vorkommen.
- „Fenster offen → Heizung aus“ bleibt beim Paket/Assistenten (sonst gäbe es sie doppelt); Baukasten und
  Anlernen verlinken dorthin.
- Geräte aus dem Netzwerk werden gelistet, die Anmeldung läuft in Home Assistant.
- ID-Präfix eigener Automationen: `jotunland_eigen_`. Batterie/Envoy bietet der Baukasten nicht als Aktion an
  (gehört Heartbeat).

## Offen am Baukasten

1. **Mit echter Hardware prüfen:** getestet mit Home Assistant 2026.2 und einem nachgebauten Zigbee2MQTT.
   Erster echter Fall ist die Repeater-Steckdose. Auch Dimmen lief bisher nur mit dem nachgebauten Taster; ZHA, Hue,
   Shelly und Lutron sind nur anhand ihrer Tastennamen geprüft. Im Haus hängt noch kein Taster.

## Erledigt mit 1.2.0: Raumfühler für TRVZB

- Raumblatt → „Nach Raumfühler heizen“, je Raum von Hand einzuschalten. Braucht Thermostat **und** Thermometer im
  selben Raum – heute hat das noch keiner: Thermostate in Schlafzimmer und Kinderzimmer W, Thermometer in Büro und
  Wohnzimmer.
- Zwei Rückfälle: Jotunland stellt nach 3 h ohne Lebenszeichen (oder 10 min „nicht erreichbar“) auf den eingebauten
  Fühler zurück. Fällt Home Assistant selbst aus, soll das TRVZB das laut Berichten anderer Nutzer nach etwa 2 h von
  allein tun.
- Am echten Gerät prüfen: Schaltet es um (evtl. erst mit neuer Firmware)? Ist die Temperaturkorrektur
  (`local_temperature_calibration`) auf 0?

## Erledigt mit 1.3.0: Heizplan je Heizkörper, neue Bedienung

- Die Helfer je Heizkörper legt die Oberfläche an, das Paket liest sie über den Namen der climate-Entität.
  Deshalb ändert „Neues Gerät“ die ID eines Thermostats mit eigenem Heizplan nicht. Wird sie in Home Assistant
  von Hand geändert, gilt wieder der Plan fürs Haus.
- Geplant wird mit einem Zeitfenster pro Tag.

## Erledigt mit 1.4.0: Taster und Fernbedienungen

- Auslöser sind die Geräte-Auslöser von Home Assistant, nicht die Entitäten: Zigbee2MQTT 2 legt für Taster ohne
  Zusatzeinstellung keine an. Auch ZHA, Hue und Shelly nutzen diese Form; geprüft ist nur Zigbee2MQTT (nachgebaut).
- Im Haus gibt es laut Geräteliste noch keinen Taster.

## Erledigt mit 1.5.0: Heizzeiten am Wochenende

- Zwei Gruppen, Mo – Fr und Sa + So. Seit 1.7.0 zählen Feiertage zur zweiten.
- Eine Heizzeit gehört zu dem Tag, an dem sie beginnt. Dieselbe Regel steht dreimal: im Paket für den Heizplan und
  für `binary_sensor.jotunland_heizzeit`, in der Oberfläche (`heatingAt` in `roomPlan.ts`) für „was als Nächstes kommt“ und die Demo.
- Boost beenden heißt: Skript anhalten **und** `jotunland_heizzeiten` auslösen, sonst bleibt es bis zum nächsten
  Wechsel zu warm. Favoriten liegen je HA-Benutzer in den Benutzerdaten (`jotunland_favoriten`).

## Erledigt mit 1.6.0: Lebendes Hausbild, Zeitraffer, neuer Baukasten

- Das Bild behauptet nichts, was niemand gemessen hat: Wallbox und Kessel sind im Haus noch nicht verbunden, das Auto
  steht deshalb ohne Kabel da und der Schornstein raucht nicht. Beides lebt von selbst auf, sobald die Zuordnung steht.
- Einzige Ausnahme: Kennt Home Assistant keine Leuchten, brennt im Dunkeln (6 bis 23 Uhr) Licht in zwei Fenstern, die
  zu keinem Raum gehören – wenn jemand zu Hause ist.
- Der Zeitraffer braucht den Recorder. Thermostate und Wetter holt er mit Attributen, das sind die größten Antworten.
- `scrollIntoView` gibt in neuen Browsern ein Promise zurück. In einem `useEffect` ohne geschweifte Klammern hält React
  es für das Aufräumen und stürzt beim Schließen ab → immer `void` davor.
- Der Rückblick rechnet in der Oberfläche nach, was Home Assistant tun würde. Kommt im Baukasten ein Auslöser oder eine
  Bedingung dazu, muss `simulate.ts` sie auch kennen.

## Erledigt mit 1.7.0: Flüssige Bewegung, Feiertage

- **Warum es ruckelte:** 1.6.0 bewegte jeden Punkt, jede Wolke und jeden Tropfen als eigene HTML-Ebene mit Maske. In WebKit
  (Safari) halbierte das die Bildrate der ganzen Seite. Jetzt malen Zeichenflächen (`src/stage/`), in Chromium in einem
  eigenen Thread. WebKitGTK stürzte mit Thread ab, deshalb malt dort und überall sonst dieselbe Maschine auf der Seite.
- **Warum der Strom stand:** Bittet das Gerät um weniger Bewegung, blieb das Bild wortlos stehen. Jetzt steht es da, und
  die Einstellung „Bewegung“ geht vor. Ob das auf dem Handy des Hausherrn der Grund war, ist nicht bestätigt.
- Neue Bewegung immer auch in WebKit messen, nicht nur in Chromium: Dort ist sie um ein Vielfaches teurer.
- Beschriftungen in SVG nie vergrößern oder verkleinern: Der Browser setzt den Text bei jedem Bild neu. Das Öffnen der
  Energieseite kostete dadurch sechsmal so viel Layout wie nötig.
- `React.lazy` mit `Suspense` lässt den Platzhalter mindestens 0,3 s stehen, auch wenn alles da ist → `components/part`.
- **Feiertage** rechnet `sensor.jotunland_feiertage` im Paket aus (Ostern nach Oudin, bis 2099 gegen die Bibliothek
  `holidays` geprüft, alle Bundesländer). Die Oberfläche liest die fertige Liste; nur die Demo rechnet selbst, mit der
  Tabelle aus dem Paket.
- Zustände liest die Oberfläche über einen eigenen Empfänger (`src/ha/entities.ts`): Die Bibliothek kopierte bei jeder
  Meldung alle Entitäten.

## Erledigt mit 1.8.0: Dimmen mit dem Taster

- Halten und Loslassen sind zwei Auslöser **desselben** Ablaufs (`id: halten`, `id: loslassen`) mit `mode: restart`: Das
  Loslassen startet ihn neu und bricht so das Dimmen ab. Ein „Warten auf Loslassen“ zwischen den Schritten verpasste
  jedes Loslassen, das kommt, während gerade ein Befehl unterwegs ist.
- Home Assistant gibt alle 0,4 s die nächste Helligkeit vor. Das geht mit jeder dimmbaren Lampe und mit mehreren
  zugleich. Geht das Loslassen im Funk verloren, ist bei ganz hell oder ganz dunkel trotzdem Schluss.
- „Dunkler“ schaltet nie aus (1 % bleibt) und macht ausgeschaltete Lampen nicht an.
- „Nur wenn“ gilt fürs Halten, das Loslassen kommt immer durch. Loslassen ohne laufendes Dimmen zählt nicht, ebenso
  Halten, das ein Taster (Hue) jede Sekunde neu meldet: `this.attributes.current` in der ersten Bedingung.
- Home Assistant hebt fünf Läufe je Ablauf auf, und jedes Halten macht zwei daraus. „Letzte Läufe“ zeigt beim Dimmen
  deshalb nur die letzten zwei oder drei.
- Beim Loslassen müssen die Nummern stimmen (`1_hold` → `1_release`). Ein falsches Paar wäre schlimmer als keins: Das
  Licht liefe weiter. Durchgesehen mit den Tastenlisten aus `zigbee-herdsman-converters` 26.146.0 (572 Geräte lesbar):
  332 kennen ein Halten, 253 davon ein Loslassen dazu.
- Zigbee2MQTT kennt eine Taste erst nach dem ersten Mal. Deshalb liest der Baukasten die Tasten beim Speichern noch
  einmal; bis dahin kann ein allgemeineres Loslassen das richtige vertreten.
- In Stufen läuft der Ablauf mit `mode: queued`: Mit `single` ginge ein Druck verloren, der kommt, während der vorige
  Befehl noch unterwegs ist (Drehregler, langsame Brücken).

## Erledigt mit 1.9.0: Stromkosten

- **Am Haus noch prüfen:** Die Preise kamen beim Testen von einem nachgebauten Nord-Pool-Server, die Integration selbst
  (Home Assistant 2026.2) war echt. Einmal eine Woche mit der Rechnung oder der App des Anbieters vergleichen.
- Kosten sind Leistungsmittel mal Preis, je Abschnitt: ein Tag in 5-Minuten-Schritten, Woche und Monat in Stundenmitteln.
  Derselbe Tag kann dort deshalb um ein paar Cent anders aussehen.
- Netzstrom in der Batterie zählt erst beim Entladen, sonst stünde nach jedem günstigen Laden morgens ein Verlust da. Was
  davon noch drinsteckt, verfolgt `costsOf` über den Ladestand und fängt dafür zwei Tage früher an.
- Der Stromtarif liegt in den Benutzerdaten von Home Assistant (`jotunland_stromtarif`). Das Add-on meldet sich immer mit
  demselben Benutzer an, deshalb gilt er für alle im Haus. Mit eigenem Token (`npm run dev`) ist es ein anderer.
- Antwortet Nord Pool nicht, sagt Home Assistant das erst nach gut 20 Sekunden. Nach 2,5 Sekunden zeigt die Karte deshalb,
  was die Statistik vom Tag schon weiß. Veröffentlichte Preise merkt sich der Browser (`jotunland.preise`).
- Handyseiten auf Überbreite immer gegen `visualViewport.width` prüfen: `innerWidth` wächst mit, wenn etwas zu breit ist.

## Erledigt mit 1.10.0: Zur günstigsten Zeit

- **Am Haus noch prüfen:** Die Preise kamen beim Testen von einem nachgebauten Nord-Pool-Server, Home Assistant 2026.2 war
  echt. Die Vorlage „Auto günstig laden“ wartet auf die Wallbox.
- Die Preise von gestern bis morgen hält `sensor.jotunland_strompreise` im Paket vor, denn eine Vorlage darf keine Aktion
  aufrufen. Er fragt Nord Pool nur, bis ein Tag da ist, und übersteht Neustart und Ausfall.
- Gerechnet wird zweimal, in der Vorlage des Auslösers und in `cheap.ts` für Vorschau und Rückblick. Verglichen wurden
  400 Zufallsfälle, 14 davon stehen fest in `guenstig.test.ts`, auch die Tage mit 23 und 25 Stunden.
- Warum kein Warten im Lauf („erst um 1 Uhr weitermachen“): Ein Neustart beendet jeden laufenden Ablauf. So prüft Home
  Assistant jede Minute neu und merkt sich nichts, außer wann der Ablauf zuletzt lief.
- Vor den eigenen Bedingungen steht deshalb eine, die doppelte Starts verhindert. Darin steckt der Zeitpunkt des
  Speicherns: Ohne ihn holte ein frischer Ablauf nach einem Neustart ein Ende nach, das es für ihn nie gab. Nur nach
  einem Stromausfall kann er trotzdem doppelt starten: Home Assistant sichert den letzten Lauf alle 15 Minuten.
- Ein Auslöser springt nur an, wenn die Vorlage von falsch auf wahr wechselt. Deshalb ist eine Minute vor dem nächsten
  Zeitraum Ruhe. Ohne sie ging das Nachholen nach einem Neustart in den nächsten Start über, und der fiel aus: in der
  Simulation bei 75 von 1.500 zufälligen Neustarts, seitdem bei keinem.
- Unter 0,1 ct Unterschied wartet er nicht länger. „Egal wann“ meint den Kalendertag, damit Karte und Ablauf dasselbe sagen.
- „Auto günstig laden“ stellt nur von „PV-Überschuss“ auf „Sofort“ um. Wer „Aus“ gewählt hat, behält das.

## Erledigt mit 1.11.0: Sonne in der günstigsten Zeit

- **Am Haus noch prüfen:** Wie gut die Vorhersage an der echten Anlage ist, zeigt erst „Wie gut war die Vorhersage?“ nach
  ein paar Tagen. Getestet wurde mit nachgebauter Anlage; Home Assistant 2026.2 und seine Langzeitwerte waren echt.
- Die Vorhersage entsteht im Paket (`sensor.jotunland_sonne`), ohne weiteren Dienst: klarer Himmel nach Haurwitz, mal dem,
  was die Anlage je Uhrzeit daraus macht (die drei besten Tage aus drei Wochen), mal dem, was bei dieser Bewölkung ankommt.
  Anfangs gilt dafür die Formel von Kasten und Czeplak, mit der Zeit zählen die eigenen Werte. Schatten, Ausrichtung und
  Größe stecken damit schon drin.
- „Übrig“ ist die Erwartung ohne das Haus (mittlerer Tag aus zwei Wochen) und ohne die Batterie (so viel, wie sie an ihrem
  besten Tag aus Sonne geladen hat). Lädt Heartbeat sie nachts schon aus dem Netz, bleibt mittags mehr übrig als
  vorhergesagt: Der Fehler geht in die vorsichtige Richtung.
- Eigener Strom kostet die Vergütung. Im Ablauf steht er als Börsenpreis (Vergütung ohne Aufschlag), damit alles in einer
  Einheit bleibt. Gerechnet wird gemischt: Anteil Sonne = übrig / (übrig + Verbrauch). Auch eine Stunde, in der es gerade
  so reicht, zählt damit nur zur Hälfte als Sonne, denn die Vorhersage ist nie genau.
- Für einen Zeitraum gilt die Fassung, die an seinem Anfang da war. Deshalb hebt der Sensor alle Fassungen der letzten 26
  Stunden und eine davor auf. Mit der jeweils neuesten wanderte der Start im Lauf des Tages, und ein Ende konnte auf eine
  Zeit fallen, die schon vorbei ist.
- Durchgespielt mit dem Wetter eines Jahres aus zwei Städten (nicht mit der eigenen Anlage): Sagt die Vorhersage „Sonne“,
  reichte sie an 77 bis 82 % der Tage wirklich, im Winter an 60 bis 65 %. Zwei Stunden mit 1 kW kosteten damit rund 1 ct
  je kWh weniger als nach dem Preis allein.
- Gelernt wird aus `recorder.get_statistics`. Eigene Leistungssensoren brauchen dafür `state_class: measurement`.
- Verworfen: laufend neu planen (Start wandert), feste Tarife (ohne Preiskurve reicht der Auslöser „PV-Überschuss“), ein
  Vorhersagedienst im Internet (Anmeldung, Standort nach draußen).
- **Idee danach:** Dauer und Verbrauch aus dem letzten Lauf der Messsteckdose übernehmen statt danach zu fragen. Auch das
  Warmwasser könnte die Vorhersage nutzen.

## Merkzettel

- Echte Geräte nur nach Rückfrage schalten (CLAUDE.md). Lesen ist immer in Ordnung.
- Ist der AC THOR beim Start von Home Assistant nicht erreichbar, wartet Home Assistant gut 5 Minuten auf Modbus. So
  lange laufen weder Heizplan noch Automationen; Jotunland zeigt „startet noch“ (nachgestellt mit 2026.2).
- AC-THOR-Abschaltung bleibt bei 75 °C Messwert (real ~80 °C im Puffer ist hier normal).
- `input_number.ac_thor_max_temp_messwert`, Wallbox-Phasen und Batterie-Vorrang werden beim Aktualisieren
  nicht mehr überschrieben (seit 0.11.0).
