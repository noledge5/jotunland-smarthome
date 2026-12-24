import { useCallback, useEffect } from "react";
import { errorText, useHass } from "./ha/HassContext";
import { createStore } from "./ha/store";

/**
 * Eine Einstellung, die Home Assistant beim Benutzer aufhebt – auf Handy und Rechner gleich. Der Browser merkt sie
 * sich nur, damit sie beim Öffnen sofort dasteht.
 */
export function createUserData<T>({ key, local, parse, what }: { key: string; local: string; /** macht aus allem etwas Gültiges, auch aus null */ parse: (x: unknown) => T; /** z. B. „Favoriten“, für die Fehlermeldung */ what: string }) {
  const cached = (): T => {
    try {
      return parse(JSON.parse(localStorage.getItem(local) ?? "null"));
    } catch {
      return parse(null);
    }
  };
  /** loaded: Home Assistant hat geantwortet – vorher weiß man nur, was der Browser noch wusste */
  const data = createStore<{ value: T; loaded: boolean }>({ value: cached(), loaded: false });
  const show = (value: T, loaded = data.get().loaded) => {
    const old = data.get();
    const same = JSON.stringify(old.value) === JSON.stringify(value);
    if (!same || loaded !== old.loaded) data.set({ value: same ? old.value : value, loaded });
  };
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  return function useUserData() {
    const { ws, status, isDemo, notify } = useHass();
    const { value, loaded } = data.use();

    const keep = useCallback(
      (next: T) => {
        show(next, true);
        if (isDemo) return;
        try {
          localStorage.setItem(local, JSON.stringify(next));
        } catch {
          /* steht dann erst nach dem Verbinden da */
        }
      },
      [isDemo],
    );
    const read = useCallback(() => ws<{ value: unknown }>({ type: "frontend/get_user_data", key }).then((r) => parse(r?.value)), [ws]);

    useEffect(() => {
      if (status !== "connected") return;
      read().then((v) => !waiting && keep(v), () => show(data.get().value, true));
    }, [status, read, keep]);

    /** Sofort zeigen, dann auf den Stand in Home Assistant anwenden – vielleicht wurde er auf einem anderen Gerät geändert.
     *  false: nicht gespeichert (schon gemeldet), es gilt wieder der alte Stand */
    const change = useCallback(
      (edit: (value: T) => T): Promise<boolean> => {
        show(edit(data.get().value));
        waiting++;
        const done = queue.then(async () => {
          let next: T, ok = true;
          try {
            next = edit(await read());
            await ws({ type: "frontend/set_user_data", key, value: next });
          } catch (e) {
            next = cached();
            ok = false;
            notify(`${what} nicht gespeichert: ${errorText(e)}`, "bad");
          }
          if (!--waiting) keep(next);
          return ok;
        });
        queue = done;
        return done;
      },
      [ws, read, keep, notify],
    );
    return { value, loaded, change };
  };
}
