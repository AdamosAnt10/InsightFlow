import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { errorText } from './format';

interface State<T> { data: T | null; error: string | null; loading: boolean }

/** Κρατά τα προηγούμενα δεδομένα όσο φορτώνουν τα νέα και ακυρώνει παλιά αιτήματα. */
export function useQuery<T>(fn: (signal: AbortSignal) => Promise<T>, deps: DependencyList, enabled = true) {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: enabled });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) { setState({ data: null, error: null, loading: false }); return; }
    const c = new AbortController();
    setState((s) => ({ ...s, error: null, loading: true }));
    fn(c.signal).then(
      (data) => { if (!c.signal.aborted) setState({ data, error: null, loading: false }); },
      (e) => { if (!c.signal.aborted) setState({ data: null, error: errorText(e), loading: false }); },
    );
    return () => c.abort();
    // Ο καλών δηλώνει τα deps, όπως στο useEffect.
  }, [...deps, enabled, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
