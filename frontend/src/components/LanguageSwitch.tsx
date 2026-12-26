import { language, setLanguage, t, type Language } from '../lib/i18n';

const LANGUAGES: { id: Language; label: string; name: string }[] = [
  { id: 'en', label: 'EN', name: 'English' }, { id: 'el', label: 'ΕΛ', name: 'Ελληνικά' },
];

export const LanguageSwitch = () => (
  <div className="flex shrink-0 rounded-lg border border-line p-0.5" role="group" aria-label={t('Language', 'Γλώσσα')}>
    {LANGUAGES.map((l) => (
      <button key={l.id} type="button" lang={l.id} title={l.name} aria-label={l.name} aria-pressed={l.id === language}
        className="min-h-8 rounded-md px-2 text-[.85rem] hover:bg-hover aria-pressed:bg-accent-wash aria-pressed:font-semibold"
        onClick={() => setLanguage(l.id)}>{l.label}</button>
    ))}
  </div>
);
