import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler, token } from '../services/client';
import { ApiError } from '../services/error';
import type { Session, User } from '../services/types';
import { t } from './i18n';
import { errorText } from './format';

interface Auth {
  user: User | null;
  ready: boolean;
  notice: string | null;
  signIn: (s: Session) => void;
  signOut: () => void;
  updateUser: (u: User) => void;
}
const Ctx = createContext<Auth | null>(null);
export const useAuth = () => useContext(Ctx)!;

const EXPIRED = t('Your session has expired. Sign in again.', 'Η σύνδεσή σου έληξε. Συνδέσου ξανά.');

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!token.get());
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      token.clear();
      setUser(null);
      setNotice(EXPIRED);
    });
    if (!token.get()) return;
    const c = new AbortController();
    api.me(c.signal).then(
      (u) => { if (!c.signal.aborted) { setUser(u); setReady(true); } },
      (e) => {
        if (c.signal.aborted) return;
        if (!(e instanceof ApiError && e.status === 401)) setNotice(errorText(e));
        setReady(true);
      },
    );
    return () => c.abort();
  }, []);

  // Κλείνει την οθόνη μόλις λήξει η σύνδεση, ακόμα κι αν δεν γίνεται κανένα αίτημα. Ο server την απορρίπτει ούτως ή άλλως.
  useEffect(() => {
    if (!user) return;
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      const left = token.left();
      if (left === null) return;
      if (left > 0) { timer = window.setTimeout(check, left); return; }
      token.clear(); setUser(null); setNotice(EXPIRED);
    };
    check();
    // Σε αναστολή του υπολογιστή ο χρονοδιακόπτης σταματά, γι' αυτό ελέγχουμε ξανά στην επιστροφή.
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [user]);

  const value = useMemo<Auth>(() => ({
    user, ready, notice,
    signIn: (s) => { token.set(s.access_token, s.expires_in); setNotice(null); setUser(s.user); },
    signOut: () => { token.clear(); setNotice(null); setUser(null); },
    updateUser: setUser,
  }), [user, ready, notice]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
