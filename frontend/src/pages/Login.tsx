import { useState, type FormEvent } from 'react';
import { api, IS_MOCK } from '../services/client';
import { useAuth } from '../lib/auth';
import { errorText } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { Logo, Robot, Wave } from '../components/Art';
import { Icon, type IconName } from '../components/Icon';
import { Notice } from '../components/ui';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { t } from '../lib/i18n';

const FEATURES: [IconName, string][] = [
  ['upload', t('Upload CSV and Excel files', 'Ανέβασε αρχεία CSV και Excel')], ['sparkles', t('Clean missing values and duplicate rows', 'Καθάρισε κενά και διπλές γραμμές')], ['bars', t('See KPIs, charts and forecasts', 'Δες KPI, γραφήματα και προβλέψεις')],
];

export function Login() {
  const { signIn, notice } = useAuth();
  const config = useQuery((s) => api.config(s), []).data;
  const [isNew, setIsNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '');
    setBusy(true); setError(null);
    try {
      signIn(isNew ? await api.register(get('name').trim(), get('email').trim(), get('password')) : await api.login(get('email').trim(), get('password')));
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-2">
      <section className="side relative isolate flex flex-col gap-10 overflow-hidden p-6 lg:justify-between lg:p-12">
        <Logo />
        <div className="hidden flex-col gap-6 lg:flex">
          <p className="max-w-md text-[2.2rem]/tight font-bold text-white">{t('Turn your data into useful insights.', 'Μετάτρεψε τα δεδομένα σου σε χρήσιμα συμπεράσματα.')}</p>
          <ul className="flex flex-col gap-4 text-[1.05rem]">{FEATURES.map(([icon, text]) => <li key={text} className="flex items-center gap-3"><Icon name={icon} className="size-6 text-[#6fb1ff]" />{text}</li>)}</ul>
        </div>
        <Wave className="absolute inset-x-0 bottom-0 -z-10 hidden h-72 w-full opacity-50 lg:block" />
        <Robot className="hidden w-40 self-end lg:block" />
      </section>
      <main className="grid place-items-center px-5 py-10">
        <form className="card w-full max-w-[420px] p-7" onSubmit={submit}>
          <div className="flex items-start justify-between gap-3"><h1>{isNew ? t('Create account', 'Δημιουργία λογαριασμού') : t('Sign in', 'Σύνδεση')}</h1><LanguageSwitch /></div>
          {IS_MOCK && <Notice>{t('Demo version with made-up data. Any email and password work, so do not enter a real password.', 'Demo έκδοση με ψεύτικα δεδομένα. Οποιοδήποτε email και κωδικός λειτουργούν, μη βάλεις πραγματικό κωδικό.')}</Notice>}
          {config?.demo && <Notice>{t('Public demo. You can use a made-up email. Do not use a password you have elsewhere.', 'Δημόσιο demo. Μπορείς να βάλεις ένα φανταστικό email. Μη χρησιμοποιήσεις κωδικό που έχεις αλλού.')}</Notice>}
          {error ? <Notice kind="error">{error}</Notice> : notice && <Notice>{notice}</Notice>}
          {isNew && <div className="field"><label htmlFor="name">{t('Name', 'Όνομα')}</label><input id="name" name="name" autoComplete="name" required /></div>}
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
          <div className="field"><label htmlFor="password">{t('Password', 'Κωδικός')}</label>
            <input id="password" name="password" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 8 : undefined} required />
            {isNew && <span className="hint">{t('At least 8 characters.', 'Τουλάχιστον 8 χαρακτήρες.')}</span>}</div>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? t('Please wait…', 'Περίμενε…') : isNew ? t('Create account', 'Δημιουργία λογαριασμού') : t('Sign in', 'Σύνδεση')}</button>
          <button type="button" className="link self-center" onClick={() => { setIsNew(!isNew); setError(null); }}>
            {isNew ? t('I already have an account', 'Έχω ήδη λογαριασμό') : t('I need an account', 'Δεν έχω λογαριασμό')}
          </button>
        </form>
      </main>
    </div>
  );
}
