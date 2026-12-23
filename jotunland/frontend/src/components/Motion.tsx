import { Wind, X } from "lucide-react";
import { useMedia } from "../media";
import { motionStore, setMotion, type Motion } from "../theme";
import { reportStore } from "./Stage";
import { Segments } from "./ui";

const useCalm = () => useMedia("(prefers-reduced-motion: reduce)");

export function MotionPicker() {
  const motion = motionStore.use(), calm = useCalm(), run = reportStore.use();
  return (
    <>
      <Segments
        label="Bewegung"
        value={motion}
        onChange={(m) => setMotion(m as Motion)}
        options={[{ value: "auto", label: "Automatisch" }, { value: "an", label: "An" }, { value: "aus", label: "Aus" }]}
      />
      <p className="hint">
        {motion === "aus" ? "Stromfluss, Wetter und Übergänge stehen still. Pfeile zeigen, wohin der Strom fließt."
          : motion === "auto" && calm ? "Dein Gerät bittet um weniger Bewegung, deshalb steht das Bild still. Mit „An“ bewegt es sich trotzdem."
          : !run ? "„Automatisch“ richtet sich nach deinem Gerät."
          : run.level === 2 ? `Läuft hier flüssig, zuletzt kamen ${Math.round(run.share * 100)} % der Bilder pünktlich.`
          : `Dein Gerät kommt nicht ganz mit, deshalb bewegt sich das Hausbild sparsamer (zuletzt kamen ${Math.round(run.share * 100)} % der Bilder pünktlich).`}
      </p>
    </>
  );
}

/** Handys können Apps um weniger Bewegung bitten. Ohne Hinweis hielte man das stehende Bild für kaputt. */
export function MotionHint() {
  const motion = motionStore.use(), calm = useCalm();
  if (motion !== "auto" || !calm) return null;
  return (
    <p className="gesture">
      <Wind size={16} /> <span>Dein Gerät bittet um weniger Bewegung, deshalb steht der Stromfluss still.</span>
      <button type="button" className="btn small" onClick={() => setMotion("an")}>Bewegen</button>
      <button type="button" className="icon-btn" aria-label="Hinweis ausblenden" onClick={() => setMotion("aus")}><X size={14} /></button>
    </p>
  );
}
