import { IconTile, type IconName, type Tone } from './Icon';

export interface Stat { label: string; value: string; icon: IconName; tone?: Tone; note?: string }
export const Stats = ({ items }: { items: Stat[] }) => (
  <div className={`grid gap-4 md:gap-5 ${items.length === 4 ? 'sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-2' : 'grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))]'}`}>
    {items.map((i) => (
      <div className="card gap-3" key={i.label}>
        <div className="flex items-center gap-4">
          <IconTile name={i.icon} tone={i.tone} />
          <div className="min-w-0"><strong className={`block font-semibold break-words ${i.value.length > 10 ? 'text-[1.2rem]/tight' : 'text-[1.6rem]/tight'}`}>{i.value}</strong><span className="text-[.92rem]">{i.label}</span></div>
        </div>
        {i.note && <span className="hint">{i.note}</span>}
      </div>
    ))}
  </div>
);
