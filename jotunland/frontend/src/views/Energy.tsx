import { Zap } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { headline, useEnergy } from "../energy";
import { Card, Empty, Guard } from "../components/ui";
import { EnergyFlow } from "../components/EnergyFlow";
import { EnergyHistory } from "../components/EnergyHistory";
import { AcThorCard, BatteryCard, WallboxCard } from "../components/systems";

export function Energy() {
  const { mapping } = useHass();
  const h = headline(useEnergy());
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
          <div className="energy-side">
            <Guard name="Energiefluss"><Card title="Jetzt" icon={Zap} tone="sun"><EnergyFlow /></Card></Guard>
            <Guard name="Batterie"><BatteryCard /></Guard>
          </div>
          <Guard name="Der Verlauf"><EnergyHistory /></Guard>
        </div>
      ) : (
        <Empty icon={Zap}>Die PV-Anlage ist noch nicht verbunden – <a href="#/einrichtung/anleitungen/envoy">so geht’s</a>.</Empty>
      )}
      <div className="cards two">
        <Guard name="Wallbox"><WallboxCard /></Guard>
        <Guard name="Warmwasser"><AcThorCard /></Guard>
      </div>
    </div>
  );
}
