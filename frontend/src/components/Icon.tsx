/** Εικονίδια γραμμής 24×24, μέσα στον κώδικα ώστε να μη χρειάζονται εξωτερικά αρχεία. */
const PATHS = {
  home: 'M3 11 12 3l9 8M5 9.5V21h5v-6h4v6h5V9.5',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  upload: 'M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.6 4.7 4.7 0 0 1 17.5 18M12 21v-9M8.5 15 12 11.5l3.5 3.5',
  table: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM3 9h18M3 14.5h18M9 9v11M15 9v11',
  sparkles: 'm10 4 1.9 5.1L17 11l-5.1 1.9L10 18l-1.9-5.1L3 11l5.1-1.9ZM18.5 3v4M16.5 5h4M19 16v4M17 18h4',
  bars: 'M4 20v-6h3v6ZM10.5 20V9h3v11ZM17 20V4h3v16Z',
  compare: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  trend: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  bot: 'M6 8h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 8V4M10 4h4M9 12.5v1M15 12.5v1M10 16h4M1.5 12v3M22.5 12v3',
  file: 'M6 2.5h8L19 8v12.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1ZM13.5 2.5V8H19M8.5 13h7M8.5 17h5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM9 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15ZM10 21h4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M5 5l14 14M19 5 5 19',
  chevron: 'm6 9 6 6 6-6',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  pie: 'M11 4a8.5 8.5 0 1 0 9 9h-9ZM15 3a7 7 0 0 1 6 6h-6Z',
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l3 3 5-6',
  bulb: 'M9 18h6M10 21h4M8.5 15A6 6 0 1 1 15.5 15v3h-7Z',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  euro: 'M18 6.5A7.5 7.5 0 1 0 18 17.5M3.5 10.5H13M3.5 13.5H12',
  average: 'M3 12h18M7 8.5V4M12 8.5V3M17 8.5V5.5M7 20v-4.5M12 18.5v-3M17 21v-5.5',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  edit: 'M4 20h4L19.5 8.5l-4-4L4 16ZM13 7l4 4',
  copy: 'M4 5h16M4 12h10M4 19h6M17 14l1.2 2.8L21 18l-2.8 1.2L17 22l-1.2-2.8L13 18l2.8-1.2Z',
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, className = 'size-5' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

const TONES = {
  blue: 'bg-[#e6efff] text-[#1d5fe0] dark:bg-[#1b2f5c] dark:text-[#8db8ff]',
  green: 'bg-[#e2f6ee] text-[#0b7a55] dark:bg-[#12392f] dark:text-[#5fd6a9]',
  violet: 'bg-[#eeeaff] text-[#5b3fd6] dark:bg-[#2d2559] dark:text-[#b9a9ff]',
  orange: 'bg-[#fff0e0] text-[#b45309] dark:bg-[#43290f] dark:text-[#ffb86b]',
};
export type Tone = keyof typeof TONES;
export const IconTile = ({ name, tone = 'blue', small }: { name: IconName; tone?: Tone; small?: boolean }) => (
  <span className={`grid shrink-0 place-items-center ${small ? 'size-9 rounded-lg' : 'size-13 rounded-2xl'} ${TONES[tone]}`}><Icon name={name} className={small ? 'size-5' : 'size-7'} /></span>
);
