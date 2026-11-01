import { useCallback, useEffect, useRef, useState } from 'react';

/** Loads data, exposes {data, error, loading, reload, setData}. Ignores stale responses. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const ticket = useRef(0);

  const reload = useCallback(() => {
    const my = ++ticket.current;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => { if (my === ticket.current) setData(d); })
      .catch((e: Error) => { if (my === ticket.current) setError(e.message); })
      .finally(() => { if (my === ticket.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}
