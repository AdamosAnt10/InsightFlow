import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ACTIVITY, formatAgo, plain } from '../lib/format';
import { useAuth } from '../lib/auth';
import { isDark, setDark } from '../lib/theme';
import { useQuery } from '../lib/useQuery';
import { useWorkspace } from '../lib/workspace';
import { api, IS_MOCK } from '../services/client';
import { Logo } from './Art';
import { DemoButton } from './DemoButton';
import { Icon, IconTile, type IconName } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { Popover } from './Popover';
import { locale, t } from '../lib/i18n';
import { Loadable, Notice, Select } from './ui';

// Και τα δύο ονόματα, γιατί η αναζήτηση βρίσκει σελίδες σε όποια γλώσσα κι αν γράψει ο χρήστης.
const NAV: { to: string; en: string; el: string; icon: IconName }[] = [
  { to: '/overview', en: 'Home', el: 'Αρχική', icon: 'home' }, { to: '/datasets', en: 'My datasets', el: 'Τα datasets μου', icon: 'database' },
  { to: '/upload', en: 'Upload', el: 'Ανέβασμα', icon: 'upload' }, { to: '/explorer', en: 'Data Explorer', el: 'Data Explorer', icon: 'table' },
  { to: '/cleaning', en: 'Cleaning', el: 'Καθαρισμός', icon: 'sparkles' }, { to: '/analytics', en: 'Analytics', el: 'Analytics', icon: 'bars' },
  { to: '/ml', en: 'Machine Learning', el: 'Machine Learning', icon: 'trend' }, { to: '/ai', en: 'AI assistant', el: 'AI βοηθός', icon: 'bot' },
  { to: '/reports', en: 'Reports', el: 'Reports', icon: 'file' }, { to: '/settings', en: 'Settings', el: 'Ρυθμίσεις', icon: 'settings' },
];

const Avatar = ({ name }: { name: string }) => (
  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#5a6bb5] text-[1.05rem] font-semibold text-white" aria-hidden="true">{(name.trim()[0] ?? '?').toLocaleUpperCase(locale)}</span>
);

function UserMenu({ close }: { close: () => void }) {
  const { signOut } = useAuth();
  const [dark, setLocal] = useState(isDark);
  const item = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-hover';
  return (
    <div className="p-2">
      <Link className={item} to="/settings" onClick={close}><Icon name="settings" />{t('Settings', 'Ρυθμίσεις')}</Link>
      <button type="button" className={item} onClick={() => { setDark(!dark); setLocal(!dark); }}><Icon name={dark ? 'sun' : 'moon'} />{dark ? t('Light theme', 'Ανοιχτό θέμα') : t('Dark theme', 'Σκούρο θέμα')}</button>
      <button type="button" className={item} onClick={signOut}><Icon name="logout" />{t('Sign out', 'Αποσύνδεση')}</button>
    </div>
  );
}

function SideContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const { datasets, dataset, selectDataset } = useWorkspace();
  const name = user?.name ?? '';
  return (
    <div className="flex min-h-full flex-col gap-5 px-4 py-6">
      <div className="px-2"><Logo /></div>
      <nav aria-label={t('Main menu', 'Κύριο μενού')} className="flex flex-col gap-1">
        {NAV.map(({ to, en, el, icon }) => (
          <NavLink key={to} to={to} onClick={onNavigate} className="flex items-center gap-3.5 rounded-xl px-3 py-2.5 text-nav-ink hover:bg-white/8 aria-[current=page]:bg-[#2457c5] aria-[current=page]:font-medium aria-[current=page]:text-white"><Icon name={icon} />{t(en, el)}</NavLink>
        ))}
      </nav>
      {dataset && <div className="px-1"><Select label={t('Active dataset', 'Ενεργό dataset')} value={String(dataset.id)} onChange={selectDataset} options={datasets.map((d) => ({ value: String(d.id), label: d.name }))} /></div>}
      <div className="mt-auto flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white/7 p-4 text-center [@media(max-height:940px)]:hidden">
          <Icon name={dataset ? 'bot' : 'upload'} className="size-7 text-[#ffc94d]" />
          <b className="font-semibold text-white">{dataset ? t('Ask your data', 'Ρώτησε τα δεδομένα σου') : t('Start with a file', 'Ξεκίνα με ένα αρχείο')}</b>
          <p className="text-[.85rem] text-nav-muted">{dataset ? t('The AI assistant answers questions about the dataset.', 'Ο AI βοηθός απαντά σε ερωτήσεις για το dataset.') : t('Upload a CSV or Excel file to see charts.', 'Ανέβασε CSV ή Excel για να δεις γραφήματα.')}</p>
          <Link to={dataset ? '/ai' : '/upload'} onClick={onNavigate} className="mt-1 w-full rounded-lg bg-linear-to-r from-[#5b3fd6] to-[#2563eb] py-2 font-medium text-white hover:brightness-110">{dataset ? t('Open AI assistant', 'Άνοιγμα AI βοηθού') : t('Upload file', 'Ανέβασμα αρχείου')}</Link>
        </div>
        <Popover label={`${t('User menu', 'Μενού χρήστη')} ${name}`} panelClass="inset-x-0 bottom-full mb-2" buttonClass="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/8"
          button={<><Avatar name={name} /><span className="flex min-w-0 flex-1 flex-col leading-snug"><span className="truncate text-white">{name}</span><span className="truncate text-[.8rem] text-nav-muted">{user?.email}</span></span><Icon name="chevron" className="size-4 text-nav-muted" /></>}>
          {(close) => <UserMenu close={() => { close(); onNavigate?.(); }} />}
        </Popover>
      </div>
    </div>
  );
}

function SearchBox() {
  const { datasets, selectDataset } = useWorkspace();
  const navigate = useNavigate();
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const needle = plain(text.trim());
  const results = needle ? [
    ...datasets.filter((d) => plain(d.name).includes(needle)).slice(0, 6).map((d) => ({ key: `d${d.id}`, label: d.name, kind: 'Dataset', icon: 'database' as IconName, go: () => { selectDataset(String(d.id)); navigate('/explorer'); } })),
    ...NAV.filter(({ en, el }) => [en, el].some((name) => plain(name).includes(needle))).map(({ to, en, el, icon }) => ({ key: to, label: t(en, el), kind: t('Page', 'Σελίδα'), icon, go: () => navigate(to) })),
  ] : [];
  const shown = open && !!needle;
  const choose = (i: number) => { results[i]?.go(); setText(''); setOpen(false); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { if (shown) e.preventDefault(); setOpen(false); }
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt((at + 1) % results.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + results.length) % results.length); }
    if (e.key === 'Enter' && shown) { e.preventDefault(); choose(at); }
  };
  return (
    <div className="relative min-w-0 flex-1 md:max-w-lg" onBlur={() => setOpen(false)}>
      <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 size-5 md:left-3.5 -translate-y-1/2 text-muted" />
      <input type="search" className="h-11 w-full rounded-xl border-edge bg-page pr-1 pl-9 md:pr-3 md:pl-11" placeholder={t('Search…', 'Αναζήτηση…')} aria-label={t('Search datasets and pages', 'Αναζήτηση σε datasets και σελίδες')} autoComplete="off"
        role="combobox" aria-expanded={shown} aria-controls={id} aria-autocomplete="list" aria-activedescendant={shown && results.length ? `${id}-${at}` : undefined}
        value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true); }} onKeyDown={onKey} />
      {shown && (
        <div className="absolute top-full -left-11 z-30 mt-2 w-[calc(100vw-2rem)] rounded-2xl md:left-0 md:w-full border border-edge bg-surface p-2 shadow-xl">
          {/* onMouseDown: κρατά την εστίαση στο πεδίο, αλλιώς η λίστα κλείνει πριν το κλικ. */}
          <ul id={id} role="listbox" aria-label={t('Results', 'Αποτελέσματα')} onMouseDown={(e) => e.preventDefault()}>
            {results.map((r, i) => (
              <li key={r.key} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => choose(i)} onMouseEnter={() => setAt(i)} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 aria-selected:bg-accent-wash">
                <Icon name={r.icon} className="size-5 text-muted" /><span className="min-w-0 flex-1 truncate">{r.label}</span><span className="text-[.82rem] text-muted">{r.kind}</span>
              </li>
            ))}
          </ul>
          {!results.length && <p className="px-3 py-2.5 text-muted" role="status">{t('No dataset or page found.', 'Δεν βρέθηκε dataset ή σελίδα.')}</p>}
        </div>
      )}
    </div>
  );
}

function RecentActivity() {
  const q = useQuery((s) => api.overview(s), []);
  return (
    <div className="p-4">
      <h2 className="mb-2">{t('Recent activity', 'Πρόσφατη δραστηριότητα')}</h2>
      <Loadable query={q} height={80}>
        {(o) => (o.recent_activity.length ? (
          <ul className="flex max-h-90 flex-col divide-y divide-line overflow-y-auto" tabIndex={0} aria-label={t('Recent activity', 'Πρόσφατη δραστηριότητα')}>{o.recent_activity.map((a) => (
            <li key={a.id} className="py-2.5"><p className="break-words">{ACTIVITY[a.kind] ?? t('Action on', 'Ενέργεια σε')} {t(`“${a.dataset_name}”`, `«${a.dataset_name}»`)}</p><span className="hint">{formatAgo(a.created_at)}</span></li>
          ))}</ul>
        ) : <p className="empty">{t('No activity yet.', 'Δεν υπάρχει ακόμα δραστηριότητα.')}</p>)}
      </Loadable>
    </div>
  );
}

export function Layout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const drawer = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  useEffect(() => { window.scrollTo(0, 0); drawer.current?.close(); }, [pathname]);
  useEffect(() => {
    // Αν το παράθυρο μεγαλώσει, η μόνιμη μπάρα αντικαθιστά το συρτάρι.
    const wide = window.matchMedia('(min-width: 1024px)');
    const close = () => { if (wide.matches) drawer.current?.close(); };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);
  const round = 'grid size-11 shrink-0 place-items-center rounded-full hover:bg-hover';
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[256px_minmax(0,1fr)] print:block">
      <button type="button" className="btn sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50" onClick={() => main.current?.focus()}>{t('Skip to content', 'Μετάβαση στο περιεχόμενο')}</button>
      <aside className="side sticky top-0 hidden h-screen overflow-y-auto lg:block print:hidden"><SideContent /></aside>
      <dialog ref={drawer} aria-label={t('Menu', 'Μενού')} className="side h-dvh max-h-none w-72 max-w-[85vw] overflow-y-auto backdrop:bg-black/50 lg:hidden" onClick={(e) => { if (e.target === drawer.current) drawer.current.close(); }}>
        <button type="button" aria-label={t('Close menu', 'Κλείσιμο μενού')} className="absolute top-7 right-3 grid size-9 place-items-center rounded-lg text-white hover:bg-white/10" onClick={() => drawer.current?.close()}><Icon name="close" /></button>
        <SideContent onNavigate={() => drawer.current?.close()} />
      </dialog>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-edge bg-surface px-4 py-3 md:gap-3 md:px-8 print:hidden">
          <button type="button" aria-label={t('Open menu', 'Άνοιγμα μενού')} className={`${round} -ml-2 lg:hidden`} onClick={() => drawer.current?.showModal()}><Icon name="menu" className="size-6" /></button>
          <SearchBox />
          <div className="ml-auto flex items-center gap-1 md:gap-3">
            <LanguageSwitch />
            <Popover label={t('Recent activity', 'Πρόσφατη δραστηριότητα')} button={<Icon name="bell" className="size-6" />} buttonClass={round} panelClass="top-full -right-12 mt-2 w-80 max-w-[calc(100vw-2rem)] md:right-0">{() => <RecentActivity />}</Popover>
            <Popover label={`${t('Account', 'Λογαριασμός')} ${user?.name ?? ''}`} button={<Avatar name={user?.name ?? ''} />} buttonClass="rounded-full" panelClass="top-full right-0 mt-2 w-60">{(close) => <UserMenu close={close} />}</Popover>
          </div>
        </header>
        <main ref={main} tabIndex={-1} className="content relative isolate flex w-full flex-1 flex-col gap-5 overflow-x-clip px-4 pt-6 pb-10 outline-none md:px-8 md:pb-12 print:p-0">
          {IS_MOCK && <Notice>{t('Demo version: all data is fake and is lost when you refresh the page.', 'Demo έκδοση: όλα τα δεδομένα είναι ψεύτικα και χάνονται με ανανέωση της σελίδας.')}</Notice>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export const EmptyState = () => (
  <div className="card items-center py-12 text-center">
    <IconTile name="upload" />
    <h2>{t('Upload your first file', 'Ανέβασε το πρώτο σου αρχείο')}</h2>
    <p className="text-muted">{t('KPIs and charts need a CSV or Excel file.', 'Χρειάζεται ένα CSV ή Excel για να εμφανιστούν τα KPI και τα γραφήματα.')}</p>
    <Link className="btn btn-primary self-center" to="/upload">{t('Upload file', 'Ανέβασμα αρχείου')}</Link>
    <DemoButton />
  </div>
);
