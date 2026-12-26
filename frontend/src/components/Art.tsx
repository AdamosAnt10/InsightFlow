import { useId } from 'react';

export const Logo = () => (
  <span className="flex items-center gap-3">
    <svg viewBox="0 0 44 44" className="size-10 shrink-0" aria-hidden="true">
      <rect x="2" y="26" width="8" height="16" rx="2.5" fill="#22b8f5" /><rect x="13" y="19" width="8" height="23" rx="2.5" fill="#1ea1f7" />
      <rect x="24" y="11" width="8" height="31" rx="2.5" fill="#2b86fa" /><rect x="35" y="2" width="8" height="40" rx="2.5" fill="#3b74ff" />
    </svg>
    <span className="flex flex-col leading-tight"><b className="text-[1.2rem] font-semibold text-white">InsightFlow</b><span className="text-[.8rem] text-nav-muted">Business Intelligence</span></span>
  </span>
);

export function Wave({ className = '' }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 760 220" preserveAspectRatio="none" className={`pointer-events-none ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#7fb0ff" stopOpacity=".15" /><stop offset="1" stopColor="#7aa5ff" stopOpacity=".75" /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#5f8dff" stopOpacity=".2" /><stop offset="1" stopColor="#a78bfa" stopOpacity=".8" /></linearGradient>
      </defs>
      <path d="M0 220C70 170 110 95 200 90s110 45 190 20S500 0 600 0h160v220Z" fill={`url(#${id}a)`} />
      <path d="M280 220c100-20 150-70 220-130S640 0 760 0v220Z" fill={`url(#${id}b)`} />
    </svg>
  );
}

export const Robot = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 150 170" className={className} aria-hidden="true">
    <g stroke="#7c74e8" strokeWidth="4" strokeLinecap="round"><path d="M34 20l-7-11M47 13l-3-10M116 20l7-11M103 13l3-10" /></g>
    <path d="M36 118c-20 2-26 18-18 32" fill="none" stroke="#8f8cf0" strokeWidth="11" strokeLinecap="round" />
    <path d="M114 120c18-2 24-16 20-30" fill="none" stroke="#8f8cf0" strokeWidth="11" strokeLinecap="round" />
    <path d="M38 124c0-16 14-24 37-24s37 8 37 24c0 24-14 42-37 42s-37-18-37-42Z" fill="#fff" stroke="#d5d6fb" strokeWidth="2" />
    <rect x="17" y="48" width="12" height="26" rx="6" fill="#a9a8f5" /><rect x="121" y="48" width="12" height="26" rx="6" fill="#a9a8f5" />
    <rect x="24" y="24" width="102" height="74" rx="35" fill="#fff" stroke="#d5d6fb" strokeWidth="2" />
    <rect x="36" y="38" width="78" height="46" rx="21" fill="#141c38" />
    <ellipse cx="59" cy="58" rx="5.5" ry="7.5" fill="#5cc8ff" /><ellipse cx="91" cy="58" rx="5.5" ry="7.5" fill="#5cc8ff" />
    <path d="M68 70c4 4 10 4 14 0" fill="none" stroke="#5cc8ff" strokeWidth="3" strokeLinecap="round" />
    <rect x="53" y="114" width="44" height="34" rx="6" fill="#eef1ff" stroke="#6d6ae0" strokeWidth="3" />
    <path d="M63 141v-8M71 141v-14M79 141v-11M87 141v-20" stroke="#3b74ff" strokeWidth="5" strokeLinecap="round" />
  </svg>
);
