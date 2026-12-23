/* ------------------------------------------------------------------------- *
 * Zurück-Taste, Wischgeste und Browser-Zurück schließen das oberste Blatt
 * statt die Seite dahinter zu verlassen. Alle offenen Blätter teilen sich
 * einen Eintrag im Verlauf, weil sie oft direkt aufeinander folgen.
 * ------------------------------------------------------------------------- */

const MARK = "jotunlandBlatt";
/** Steht der Verlauf gerade auf dem Eintrag der Blätter? */
const marked = () => !!(window.history.state as Record<string, unknown> | null)?.[MARK];

/** true = das Blatt bleibt offen (es ging nur einen Schritt darin zurück) */
type Handler = () => boolean | void;
const open: Handler[] = [];
/** history.back() ist unterwegs, popstate steht noch aus */
let leaving = false;
let timer: number | undefined;
let page = "";

function arm() {
  window.clearTimeout(timer);
  if (leaving || marked()) return;
  page = window.location.href;
  window.history.pushState({ ...(window.history.state as object | null), [MARK]: true }, "");
}

function onPop() {
  if (leaving) {
    leaving = false;
    // Dazwischen kam ein Seitenwechsel: den hat unser Zurück gerade aufgehoben
    if (marked()) window.history.forward();
    else if (open.length) arm();
    return;
  }
  if (marked()) {
    // Übrig gebliebener Eintrag eines Blatts, aus dem heraus die Seite gewechselt wurde: überspringen
    if (!open.length) window.history.back();
    return;
  }
  // Ein Link hat die Seite gewechselt – das ist kein Zurück
  if (!open.length || window.location.href !== page) return;
  const stays = open[open.length - 1]();
  if (stays || open.length > 1) arm();
}

/** Meldet ein offenes Blatt an; das Ergebnis meldet es wieder ab */
export function onBackButton(handler: Handler): () => void {
  if (!listening) {
    listening = true;
    // Mit offenem Blatt neu geladen: der Eintrag gehört zu nichts mehr
    if (marked()) window.history.replaceState(null, "");
    window.addEventListener("popstate", onPop);
  }
  open.push(handler);
  arm();
  return () => {
    open.splice(open.indexOf(handler), 1);
    if (open.length) return;
    // Kurz warten: oft folgt sofort das nächste Blatt oder ein Seitenwechsel
    timer = window.setTimeout(() => {
      if (open.length || !marked()) return;
      leaving = true;
      window.history.back();
    }, 60);
  };
}
let listening = false;
