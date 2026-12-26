import { useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { DemoButton } from '../components/DemoButton';
import { IconTile } from '../components/Icon';
import { Notice, PageHead } from '../components/ui';
import { errorText } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import { t } from '../lib/i18n';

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
    if (!/\.(csv|xlsx)$/i.test(file.name)) return setError(t('Choose a CSV or Excel (.xlsx) file.', 'Διάλεξε αρχείο CSV ή Excel (.xlsx).'));
    if (file.size > maxMb * 1024 * 1024) return setError(t(`The file is larger than ${maxMb} MB.`, `Το αρχείο ξεπερνά τα ${maxMb} MB.`));
    setProgress({ name: file.name, share: 0 });
    try {
      const d = await api.upload(file, (share) => setProgress({ name: file.name, share }));
      upsert(d); selectDataset(String(d.id)); navigate('/explorer');
    } catch (e) { setError(errorText(e)); setProgress(null); }
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); };

  return (
    <>
      <PageHead icon="upload" title={t('Upload file', 'Ανέβασμα αρχείου')}>{t(`CSV or Excel (.xlsx), up to ${maxMb} MB. The first row must hold the column names.`, `CSV ή Excel (.xlsx), έως ${maxMb} MB. Η πρώτη γραμμή πρέπει να έχει τα ονόματα των στηλών.`)}</PageHead>
      {config?.demo && <Notice>{t('Public demo: do not upload personal or confidential data.', 'Δημόσιο demo: μην ανεβάσεις προσωπικά ή εμπιστευτικά δεδομένα.')}</Notice>}
      <section className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-14 text-center ${over ? 'border-accent bg-accent-wash' : 'border-control bg-surface'}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {progress ? (
          <div className="flex w-full max-w-[420px] flex-col gap-2.5 break-words" role="status">
            <p>{progress.share < 1 ? t(`Uploading “${progress.name}”…`, `Ανεβαίνει το «${progress.name}»…`) : t(`Uploaded “${progress.name}”. Processing…`, `Το «${progress.name}» ανέβηκε. Γίνεται επεξεργασία…`)}</p>
            <progress className="w-full accent-accent" max={1} value={progress.share < 1 ? progress.share : undefined} aria-label={t('Upload progress', 'Πρόοδος ανεβάσματος')} />
          </div>
        ) : (
          <>
            <IconTile name="upload" />
            <p>{t('Drag your file here or choose it from your computer.', 'Σύρε εδώ το αρχείο σου ή διάλεξέ το από τον υπολογιστή.')}</p>
            <input ref={input} type="file" accept=".csv,.xlsx" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="btn btn-primary self-center" onClick={() => input.current?.click()}>{t('Choose file', 'Επιλογή αρχείου')}</button>
            <p className="hint">{t('No file at hand? Try two years of made-up sales.', 'Δεν έχεις κάποιο αρχείο; Υπάρχουν έτοιμες φανταστικές πωλήσεις δύο ετών.')}</p>
            <DemoButton onDone={() => navigate('/overview')} />
          </>
        )}
      </section>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}
