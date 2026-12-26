import { useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { DemoButton } from '../components/DemoButton';
import { IconTile } from '../components/Icon';
import { Notice, PageHead } from '../components/ui';
import { errorText } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useWorkspace } from '../lib/workspace';
import { api } from '../services/client';

export function Upload() {
  const { upsert, selectDataset } = useWorkspace();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ name: string; share: number } | null>(null);
  const [over, setOver] = useState(false);
  const config = useQuery((s) => api.config(s), []).data;
  const maxMb = config?.max_upload_mb ?? 20;
  const [error, setError] = useState<string | null>(null);

  const upload = async (file?: File) => {
    if (!file || progress) return;
    setError(null);
    if (!/\.(csv|xlsx)$/i.test(file.name)) return setError('Διάλεξε αρχείο CSV ή Excel (.xlsx).');
    if (file.size > maxMb * 1024 * 1024) return setError(`Το αρχείο ξεπερνά τα ${maxMb} MB.`);
    setProgress({ name: file.name, share: 0 });
    try {
      const d = await api.upload(file, (share) => setProgress({ name: file.name, share }));
      upsert(d); selectDataset(String(d.id)); navigate('/explorer');
    } catch (e) { setError(errorText(e)); setProgress(null); }
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); };

  return (
    <>
      <PageHead icon="upload" title="Ανέβασμα αρχείου">CSV ή Excel (.xlsx), έως {maxMb} MB. Η πρώτη γραμμή πρέπει να έχει τα ονόματα των στηλών.</PageHead>
      {config?.demo && <Notice>Δημόσιο demo: μην ανεβάσεις προσωπικά ή εμπιστευτικά δεδομένα.</Notice>}
      <section className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-14 text-center ${over ? 'border-accent bg-accent-wash' : 'border-control bg-surface'}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {progress ? (
          <div className="flex w-full max-w-[420px] flex-col gap-2.5 break-words" role="status">
            <p>{progress.share < 1 ? `Ανεβαίνει το «${progress.name}»…` : `Το «${progress.name}» ανέβηκε. Γίνεται επεξεργασία…`}</p>
            <progress className="w-full accent-accent" max={1} value={progress.share < 1 ? progress.share : undefined} aria-label="Πρόοδος ανεβάσματος" />
          </div>
        ) : (
          <>
            <IconTile name="upload" />
            <p>Σύρε εδώ το αρχείο σου ή διάλεξέ το από τον υπολογιστή.</p>
            <input ref={input} type="file" accept=".csv,.xlsx" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="btn btn-primary self-center" onClick={() => input.current?.click()}>Επιλογή αρχείου</button>
            <p className="hint">Δεν έχεις κάποιο αρχείο; Υπάρχουν έτοιμες φανταστικές πωλήσεις δύο ετών.</p>
            <DemoButton onDone={() => navigate('/overview')} />
          </>
        )}
      </section>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}
