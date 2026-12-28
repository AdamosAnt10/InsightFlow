import { IconTile, type IconName, type Tone } from './Icon';

export interface Stat { label: string; value: string; icon: IconName; tone?: Tone; note?: string }
export const Stats = ({ items }: { items: Stat[] }) => (
  <div className={`grid gap-3 md:gap-5 ${items.length === 4 ? 'grid-cols-2 xl:grid-cols-4 print:grid-cols-2' : 'grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))]'}`}>
    {items.map((i) => (
      <div className="card gap-2 max-sm:p-3.5 sm:gap-3" key={i.label}>
        <div className="flex gap-2.5 max-sm:flex-col sm:items-center sm:gap-4">
          <IconTile name={i.icon} tone={i.tone} />
          <div className="min-w-0"><strong className={`block font-semibold break-words ${i.value.length > 10 ? 'text-[1.02rem]/tight sm:text-[1.2rem]/tight' : 'text-[1.3rem]/tight sm:text-[1.6rem]/tight'}`}>{i.value}</strong><span className="text-[.92rem] break-words">{i.label}</span></div>
        </div>
        {i.note && <span className="hint">{i.note}</span>}
      </div>
    ))}
  </div>
);
