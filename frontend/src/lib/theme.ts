/** Προεπιλογή το ανοιχτό θέμα. Η επιλογή του χρήστη μένει στον browser. */
const KEY = 'insightflow.theme';
export const isDark = () => document.documentElement.dataset.theme === 'dark';
export function setDark(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try { localStorage.setItem(KEY, dark ? 'dark' : 'light'); } catch { /* κλειδωμένος χώρος αποθήκευσης: ισχύει μέχρι την ανανέωση */ }
}
export function loadTheme() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* όπως πάνω */ }
  document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light';
}
