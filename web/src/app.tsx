import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { createApi, type Api, type Perm, type User } from './api';

interface Session {
  api: Api;
  user: User | null;
  setUser: (u: User | null) => void;
  can: (perm: Perm) => boolean;
  signOut: () => Promise<void>;
  reconnect: () => void;
}

const SessionCtx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const expired = useRef(() => setUser(null));
  const [api, setApi] = useState<Api>(() => createApi(() => expired.current()));

  const value = useMemo<Session>(() => ({
    api,
    user,
    setUser,
    can: (perm) => Boolean(user?.perms.includes(perm)),
    signOut: async () => {
      await api.logout();
      setUser(null);
    },
    reconnect: () => setApi(createApi(() => expired.current())),
  }), [api, user]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('SessionProvider missing');
  return s;
}

// ---------------------------------------------------------------------------
// toasts
// ---------------------------------------------------------------------------
type Toast = { id: number; text: string; tone: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
