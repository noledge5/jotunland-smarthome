import { useState } from "react";
import { Zap } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { headline, useEnergy } from "../energy";
import { Card, Empty, Guard } from "../components/ui";
import { EnergyFlow } from "../components/EnergyFlow";
import { EnergyHistory } from "../components/EnergyHistory";
import { part } from "../components/part";
import { PriceCard } from "../components/Price";
import { SunCard } from "../components/Sun";
import { AcThorCard, BatteryCard, WallboxCard } from "../components/systems";
import { useHasPrice } from "../price";
import { useRest } from "../scroll";
import { useSunStatus } from "../sun";

const TariffSheet = part(() => import("../components/TariffSheet").then((m) => m.TariffSheet));

export function Energy() {
  const { mapping } = useHass();
  const h = headline(useEnergy());
  const [tariff, setTariff] = useState(false);
  const openTariff = () => setTariff(true);
  const rest = useRest("energie");
  const price = useHasPrice() && <Guard name="Strompreis"><PriceCard onTariff={openTariff} /></Guard>;
  // Auf breiten Bildschirmen stehen zwei Spalten nebeneinander: Die Batterie füllt die kürzere, auf dem Handy kommt sie zuletzt
  const battery = <Guard name="Batterie"><BatteryCard /></Guard>, left = !!useSunStatus() || !price;
  return (
    <div className="view">
      <header className="view-head">
        <div>
          <h1>Energie</h1>
          {h && <p className="sub">{h.label} {h.value} · {h.sub}</p>}
        </div>
      </header>
      {mapping["energy.pv_power"] || mapping["energy.grid"] ? (
        <div className="energy-top">
          <div>
            <Guard name="Energiefluss"><Card title="Jetzt" icon={Zap} tone="sun"><EnergyFlow /></Card></Guard>
            {price}
            {rest && left && battery}
          </div>
          <div>
            <Guard name="Der Verlauf"><EnergyHistory onTariff={openTariff} /></Guard>
            {rest && <Guard name="Sonnenvorhersage"><SunCard /></Guard>}
            {rest && !left && battery}
          </div>
        </div>
      ) : (
        <>
          <Empty icon={Zap}>Die PV-Anlage ist noch nicht verbunden – <a href="#/einrichtung/anleitungen/envoy">so geht’s</a>.</Empty>
          {price}
        </>
      )}
      {rest && (
        <div className="cards two">
          <Guard name="Wallbox"><WallboxCard /></Guard>
          <Guard name="Warmwasser"><AcThorCard /></Guard>
        </div>
      )}
      {tariff && <TariffSheet onClose={() => setTariff(false)} />}
    </div>
  );
}
