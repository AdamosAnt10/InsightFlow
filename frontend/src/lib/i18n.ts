/** Κύρια γλώσσα τα αγγλικά. Η επιλογή του χρήστη μένει στον browser. */
export type Language = 'en' | 'el';
const KEY = 'insightflow.language';

function saved(): Language {
  try { return localStorage.getItem(KEY) === 'el' ? 'el' : 'en'; } catch { return 'en'; }
}
export const language = saved();
document.documentElement.lang = language;

/** Η γλώσσα δεν αλλάζει χωρίς ανανέωση, οπότε το t() δουλεύει και σε σταθερές έξω από components. */
export const t = (en: string, el: string) => (language === 'el' ? el : en);
export const locale = t('en-GB', 'el-GR');

export function setLanguage(next: Language) {
  if (next === language) return;
  try { localStorage.setItem(KEY, next); } catch { return; }
  location.reload();
}
