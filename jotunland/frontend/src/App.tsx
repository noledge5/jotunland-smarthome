import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { Flame, History, House, Lightbulb, LoaderCircle, Menu, Settings, Workflow, X, Zap, type LucideIcon } from "lucide-react";
import { dismissToast, HassProvider, useHass, useToasts } from "./ha/HassContext";
import { reloadAll, servedViaIngress } from "./ha/connection";
import { load, serverVersion } from "./load";
import { AskHost, Guard, Skeleton } from "./components/ui";
import { sheetStore } from "./components/sheets";
import { Overview } from "./views/Overview";

// Die Startseite ist sofort da, alles andere wird nachgeladen (und im Leerlauf schon vorgeholt)
const loadHeating = () => load(() => import("./views/Heating"));
const loadEnergy = () => load(() => import("./views/Energy"));
const loadDevices = () => load(() => import("./views/Devices"));
const loadSheets = () => load(() => import("./components/EntitySheet"));
const Heating = lazy(() => loadHeating().then((m) => ({ default: m.Heating })));
const Energy = lazy(() => loadEnergy().then((m) => ({ default: m.Energy })));
const Devices = lazy(() => loadDevices().then((m) => ({ default: m.Devices })));
const Automations = lazy(() => load(() => import("./views/Automations")).then((m) => ({ default: m.Automations })));
const Setup = lazy(() => load(() => import("./views/Setup")).then((m) => ({ default: m.Setup })));
const HistoryView = lazy(() => load(() => import("./views/History")).then((m) => ({ default: m.History })));
const More = lazy(() => load(() => import("./views/More")).then((m) => ({ default: m.More })));
const Connect = lazy(() => load(() => import("./views/Connect")).then((m) => ({ default: m.Connect })));
const SheetHost = lazy(loadSheets);

interface Route {
  path: string;
  label: string;
  icon: LucideIcon;
  view: ComponentType<{ sub: string[] }>;
  /** steht auf dem Handy unter „Mehr“ */
  more?: boolean;
}
const ROUTES: Route[] = [
  { path: "", label: "Haus", icon: House, view: Overview },
  { path: "heizung", label: "Heizung", icon: Flame, view: Heating },
  { path: "energie", label: "Energie", icon: Zap, view: Energy },
  { path: "geraete", label: "Geräte", icon: Lightbulb, view: Devices },
  { path: "verlauf", label: "Verlauf", icon: History, view: HistoryView, more: true },
  { path: "automationen", label: "Automationen", icon: Workflow, view: Automations, more: true },
  { path: "einrichtung", label: "Einrichtung", icon: Settings, view: Setup, more: true },
];
const MORE: Route = { path: "mehr", label: "Mehr", icon: Menu, view: More };

const readRoute = () => window.location.hash.replace(/^#\/?/, "").split("/");
/** Scrollposition je Seite: zurück zur Liste heißt zurück an dieselbe Stelle */
const scrollAt = new Map<string, number>();

function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    let current = readRoute()[0];
    const remember = () => scrollAt.set(current, window.scrollY);
    const on = () => {
      const next = readRoute();
      const same = next[0] === current;
      current = next[0];
      setRoute(next);
      if (!same) requestAnimationFrame(() => window.scrollTo(0, scrollAt.get(current) ?? 0));
    };
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("scroll", remember);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  return route;
}

function Toasts() {
  const toasts = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-tone={t.tone}>
          <span>{t.text}</span>
          {t.action && <button type="button" className="toast-action" onClick={() => { dismissToast(t.id); t.action!.run(); }}>{t.action.label}</button>}
          <button type="button" className="icon-btn" aria-label="Meldung schließen" onClick={() => dismissToast(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}

/** Kurze Abbrüche (Handy entsperrt) heilen in unter einer Sekunde – erst danach etwas anzeigen */
function useLate(active: boolean, ms: number) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!active) return setLate(false);
    const t = window.setTimeout(() => setLate(true), ms);
    return () => window.clearTimeout(t);
  }, [active, ms]);
  return late;
}

function Loading({ error, onEdit }: { error?: string; onEdit?: () => void }) {
  const late = useLate(true, 4000);
  return (
    <div className="view" aria-busy="true">
      <Skeleton h={44} className="skeleton-title" />
      {(late || error) && (
        <div className="notice" role="status">
          <LoaderCircle size={18} className="spin" />
          <span>{error ? `${error}. Neuer Versuch läuft.` : "Home Assistant antwortet noch nicht. Startet es gerade neu, dauert das ein bis zwei Minuten."}</span>
          {error && onEdit && <button type="button" className="btn small" onClick={onEdit}>Verbindung ändern</button>}
        </div>
      )}
      <Skeleton h={320} />
      <div className="metrics">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={104} />)}</div>
    </div>
  );
}

function Sheets() {
  // erst laden, wenn das erste Blatt aufgeht
  return sheetStore.use() ? <Suspense fallback={null}><SheetHost /></Suspense> : null;
}

function Shell() {
  const { status, error, isDemo, config, addon, settings, ready, running, applySettings } = useHass();
  const [page, ...sub] = useRoute();
  // Als Add-on (Ingress) verbindet der Server – Adresse/Token einzugeben ergibt dort keinen Sinn
  const viaAddon = !!addon || servedViaIngress();
  const [editConn, setEditConn] = useState(false);
  useEffect(() => setEditConn(false), [settings]);
  const lost = useLate(status === "reconnecting", 1500);
  // Nach einem Abbruch kann ein Update dahinterstecken: die offene Seite läuft dann noch mit der alten Version
  const [outdated, setOutdated] = useState(false);
  const wasLost = useRef(false);
  useEffect(() => {
    if (status === "reconnecting") wasLost.current = true;
    if (status !== "connected" || !wasLost.current) return;
    wasLost.current = false;
    void serverVersion().then((v) => v !== "weg" && setOutdated(v === "neu"));
  }, [status]);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => void Promise.allSettled([loadHeating(), loadEnergy(), loadDevices(), loadSheets()]), 1200);
    return () => window.clearTimeout(t);
  }, [ready]);

  if (!viaAddon && (status === "setup" || status === "error" || editConn)) return <Suspense fallback={null}><Connect /></Suspense>;
  if (viaAddon && status === "error")
    return (
      <div className="connect">
        <div className="connect-card">
          <div className="brand">{config.title}</div>
          <p>{error ?? "Verbindung zu Home Assistant verloren"}</p>
          <button type="button" className="btn primary" onClick={reloadAll}>Neu laden</button>
        </div>
      </div>
    );

  const current = [...ROUTES, MORE].find((r) => r.path === page) ?? ROUTES[0];
  const View = current.view;
  const link = (r: Route, cls: string, active = r === current) => (
    <a key={r.path} href={`#/${r.path}`} className={`${cls} ${active ? "active" : ""}`} aria-current={active ? "page" : undefined}>
      <r.icon size={22} />
      <span>{r.label}</span>
    </a>
  );

  return (
    <div className="shell">
      <nav className="nav" aria-label="Hauptnavigation">
        <div className="brand">{config.title}</div>
        {ROUTES.map((r) => link(r, r.more ? "side" : ""))}
        {link(MORE, "tab", current === MORE || !!current.more)}
        <div className={`conn conn-${status}`}><span className="dot" />{isDemo ? "Demo" : status === "connected" ? "Verbunden" : status === "reconnecting" ? "Verbinde neu …" : "Verbinde …"}</div>
      </nav>
      <main className="main">
        {isDemo && (
          <div className="notice">
            <span>Demo mit simulierten Daten</span>
            <button type="button" className="btn small" onClick={() => applySettings(null)}>Beenden</button>
          </div>
        )}
        {lost && ready && (
          <div className="notice warn" role="status"><LoaderCircle size={18} className="spin" /><span>Verbindung unterbrochen – die Werte sind nicht aktuell. Verbinde neu …</span></div>
        )}
        {running === false && ready && (
          <div className="notice" role="status"><LoaderCircle size={18} className="spin" /><span>Home Assistant startet noch. Solange fehlen Regelungen und manche Werte.</span></div>
        )}
        {outdated && (
          <div className="notice" role="status">
            <span>Jotunland wurde aktualisiert.</span>
            <button type="button" className="btn small" onClick={() => window.location.reload()}>Neu laden</button>
          </div>
        )}
        {ready ? (
          <Guard key={current.path} name={current.label}>
            <Suspense fallback={<div className="view"><Skeleton h={44} className="skeleton-title" /><Skeleton h={260} /></div>}>
              <View sub={sub} />
            </Suspense>
          </Guard>
        ) : (
          <Loading error={error} onEdit={viaAddon ? undefined : () => setEditConn(true)} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <HassProvider>
      <Shell />
      <Sheets />
      <AskHost />
      <Toasts />
    </HassProvider>
  );
}
