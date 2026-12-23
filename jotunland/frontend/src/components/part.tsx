import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { load } from "../load";
import { Skeleton } from "./ui";

/** Platzhalter einer ganzen Seite */
export const PAGE = <div className="view"><Skeleton h={44} className="skeleton-title" /><Skeleton h={260} /></div>;

/**
 * Teil der Oberfläche, der erst bei Bedarf geladen wird; `fetch` holt ihn vor. Bewusst ohne React.lazy und Suspense:
 * Deren Platzhalter bleibt mindestens 300 ms stehen, auch wenn der Teil längst da ist – jeder erste Besuch wirkte zäh.
 */
export function part<P extends object>(get: () => Promise<ComponentType<P>>, placeholder: ReactNode = null) {
  let loaded: ComponentType<P> | undefined, asked: Promise<void> | undefined;
  const fetch = () =>
    (asked ??= load(get).then((c) => void (loaded = c), (err) => {
      asked = undefined; // „Nochmal versuchen“ darf es noch einmal probieren
      throw err;
    }));
  function Part(props: P) {
    const [{ View, error }, set] = useState<{ View?: ComponentType<P>; error?: unknown }>({ View: loaded });
    useEffect(() => {
      if (!View) void fetch().then(() => set({ View: loaded }), (err: unknown) => set({ error: err }));
    }, [View]);
    if (error) throw error;
    return View ? <View {...props} /> : placeholder;
  }
  return Object.assign(Part, { fetch });
}
