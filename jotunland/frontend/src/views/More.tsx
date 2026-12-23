import { useState } from "react";
import { BookOpen, ChevronRight, CirclePlus, History, Settings, Workflow } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { MotionPicker } from "../components/Motion";
import { Card, Segments } from "../components/ui";
import { readTheme, setTheme, type Theme } from "../theme";

const LINKS = [
  { href: "#/verlauf", icon: History, title: "Verlauf", text: "Läufe, Ereignisse und Entscheidungen" },
  { href: "#/automationen", icon: Workflow, title: "Automationen", text: "Abläufe, Stellschrauben, Skripte" },
  { href: "#/geraete/neu", icon: CirclePlus, title: "Neues Gerät", text: "Koppeln, benennen, einem Raum zuordnen" },
  { href: "#/einrichtung", icon: Settings, title: "Einrichtung", text: "Assistent, Zuordnung, Verbindung" },
  { href: "#/einrichtung/anleitungen", icon: BookOpen, title: "Anleitungen", text: "Zu den Geräten in diesem Haus" },
];

export function ThemePicker() {
  const [theme, set] = useState<Theme>(readTheme);
  return (
    <Segments
      label="Darstellung"
      value={theme}
      onChange={(t) => (setTheme(t as Theme), set(t as Theme))}
      options={[{ value: "tag", label: "Hell" }, { value: "nacht", label: "Dunkel" }, { value: "auto", label: "Automatisch" }]}
    />
  );
}

export function More() {
  const { isDemo, status } = useHass();
  return (
    <div className="view narrow">
      <header className="view-head"><h1>Mehr</h1></header>
      <nav className="card list-card" aria-label="Weitere Bereiche">
        {LINKS.map((l) => (
          <a key={l.href} className="more-link" href={l.href}>
            <span className="icon-disc"><l.icon size={18} /></span>
            <span><b>{l.title}</b><small>{l.text}</small></span>
            <ChevronRight size={18} />
          </a>
        ))}
      </nav>
      <Card title="Darstellung"><ThemePicker /></Card>
      <Card title="Bewegung"><MotionPicker /></Card>
      <p className="hint center">{isDemo ? "Demo mit simulierten Daten" : status === "connected" ? "Mit Home Assistant verbunden" : "Verbindung wird aufgebaut …"}</p>
    </div>
  );
}
