# Jotunland – Begriffe

**Regelung** – eine Automatik, die ein Gerät laufend nach Regeln steuert (z. B. AC-THOR-Regelung, PV-Überschussladen, Heizzeiten).

**Hausregel** – eine Regelung, die nur für dieses Haus gilt. Gegenstück: die allgemeine Vorlage, die für jedes Haus passt.

**Ablauf** – eine Automation, die der Mensch im Baukasten selbst gebaut hat: Wenn (Auslöser) → Nur wenn (Bedingungen) → Dann (Schritte). Eine Regelung bringt Jotunland mit, ein Ablauf gehört dem Menschen.

**Rückblick** – wann ein Ablauf in den letzten sieben Tagen gelaufen wäre, gerechnet aus den echten Werten. Schaltet nichts.

**Dimmen** – ein Taster ändert die Helligkeit: stufenlos, solange man ihn hält, oder um eine Stufe je Druck. Stufenlos geht nur, wenn der Taster auch das Loslassen meldet.

**Zeitraffer** – die letzten 24 Stunden im Hausbild, abgespielt oder von Hand durchfahren. Zeigt nur, was wirklich aufgezeichnet wurde.

**Bewegung** – was sich im Bild von selbst bewegt: Stromfluss, Himmel, Wetter, Übergänge. „Automatisch“ richtet sich nach dem Gerät. Steht sie still, muss das Bild trotzdem alles sagen: Pfeile zeigen dann, wohin der Strom fließt.

**Stellschraube** – ein Wert, mit dem der Mensch eine Regelung beeinflusst (Modus, Handleistung, Temperaturgrenze, Batterie-Vorrang). Eine Stellschraube ist nicht das Gerät selbst.

**Entscheidung** – was eine Regelung gerade tut und warum, in einem kurzen Satz (z. B. „Speicher voll (Messwert 60 °C) → 0 W“). Jede Regelung meldet ihre Entscheidungen.

**Statuszeile** – die jüngste Entscheidung einer Regelung, sichtbar auf der Karte des Geräts.

**Rückmeldung** – das Gerät selbst zeigt, dass es einen Befehl umsetzt (die Leistung steigt, das Laden beginnt, der Sollwert steht im Thermostat). Dass eine Stellschraube gespeichert ist, ist noch keine Rückmeldung.

**Heizplan** – was für einen Heizkörper gilt: Komforttemperatur in der Heizzeit, sonst Absenktemperatur. Arten: „Wie das Haus“, „Eigene Werte“, „Nur von Hand“. Samstag, Sonntag und Feiertage können eigene Heizzeiten haben.

**Feiertag** – ein gesetzlicher Feiertag im gewählten Bundesland, ohne Auswahl ein bundesweiter. Zählt im Heizplan wie Samstag und Sonntag, sobald das Wochenende eigene Heizzeiten hat. Heiligabend und Silvester sind keine.

**Raumfühler** – ein Thermometer im Raum, nach dem ein Heizkörperthermostat regelt, statt nach seinem eingebauten Fühler am Heizkörper.

**Börsenpreis** – was die Kilowattstunde an der Strombörse kostet, alle 15 Minuten neu, ohne Steuern und Netzentgelt.

**Strompreis** – was die Kilowattstunde wirklich kostet, mit Mehrwertsteuer: Börsenpreis plus Aufschlag oder der feste Preis aus dem Vertrag. Der Grundpreis gehört nicht dazu.

**Aufschlag** – was zum Börsenpreis dazukommt: Netzentgelt, Abgaben und Anbieter, zusammen und mit Mehrwertsteuer.

**Stromtarif** – woraus sich der Strompreis ergibt (Aufschlag oder fester Preis, dazu die Vergütung) und ab wann er gilt. Einer für alle im Haus.

**Vergütung** – was es für eingespeisten Strom gibt.

**Günstigste Zeit** – die Stunden am Stück mit dem niedrigsten Preis in einem Zeitraum, zum Beispiel zwei Stunden zwischen 20 und 6 Uhr. Es zählt der Börsenpreis und, wenn gewünscht, der eigene Strom. Karte, Baukasten und Home Assistant rechnen nach derselben Regel. Fehlen die Preise, sind es die letzten Stunden des Zeitraums.

**Sonnenvorhersage** – wie viel Strom die Anlage heute und morgen voraussichtlich liefert, gerechnet aus dem Wetterbericht und dem, was sie zuletzt geliefert hat.

**Übrig** – Sonnenstrom, den weder das Haus noch die Batterie braucht. Was Auto und Warmwasser davon nehmen, zählt nicht als Verbrauch des Hauses.

**Eigener Strom** – Sonnenstrom, der übrig ist und ein Gerät versorgt, statt eingespeist zu werden. Er kostet, was man fürs Einspeisen bekommen hätte: die Vergütung.

**Gespart** – was Sonne und Batterie ins Haus geliefert haben, zum Strompreis der jeweiligen Zeit. Was das Laden der Batterie aus dem Netz gekostet hat, ist abgezogen. Warmwasser zählt nicht mit: Ohne Überschuss heizt der Kessel.

**Anlernen** – ein neues Gerät ins Haus aufnehmen (Zigbee koppeln oder ein entdecktes Gerät einrichten). Nur beim Anlernen bekommt ein Gerät seinen sauberen Namen samt ID; danach ändert ein Umbenennen nur noch den Namen, weil Regelungen und Auswertungen sich auf die ID beziehen.

**Meldung** – eine Nachricht von Jotunland an die Menschen im Haus: immer in Home Assistant und auf jedes Handy mit der Home-Assistant-App, nie nur auf eines.

**Klingeln** – jemand drückt die Türklingel. Ein Klingeln erzeugt immer eine Meldung mit Bild, auch in der Ruhezeit.

**Gong** – der Klingelton im Haus (bei Eufy die HomeBase). Nicht dasselbe wie die Meldung aufs Handy.

**Ruhezeit** – Zeiten, in denen der Gong stumm bleibt. Die Meldung kommt trotzdem.

**Sperre** – eine Entscheidung, die das Gerät absichtlich nicht folgen lässt (z. B. „Speicher voll“, „Auto voll“). Eine Sperre ist keine fehlende Rückmeldung.
