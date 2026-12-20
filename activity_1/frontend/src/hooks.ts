import { useCallback, useEffect, useRef, useState } from "react";

type Patch<T> = Partial<T> | ((state: T) => Partial<T>);

/**
 * One state object for the whole screen.
 * `update` merges a patch and re-renders; `get` reads the newest state, even inside
 * an async save that started several renders ago.
 */
export function useStore<T extends object>(initial: T) {
  const [state, setState] = useState(initial);
  const latest = useRef(state);
  const update = useCallback((patch: Patch<T>) => {
    const next = { ...latest.current, ...(typeof patch === "function" ? patch(latest.current) : patch) };
    latest.current = next;
    setState(next);
  }, []);
  const get = useCallback(() => latest.current, []);
  return [state, update, get] as const;
}

/** True while the media query matches, kept up to date as the window changes. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const onChange = () => setMatches(list.matches);
    list.addEventListener("change", onChange);
    onChange();
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/**
 * Run work (focus, scrolling) once React has put the next render on the page.
 * `after` queues the work and asks for that render.
 */
export function useAfterRender(rerender: () => void) {
  const queue = useRef<(() => void)[]>([]);
  useEffect(() => {
    for (const work of queue.current.splice(0)) work();
  });
  return useCallback((work: () => void) => {
    queue.current.push(work);
    rerender();
  }, [rerender]);
}
