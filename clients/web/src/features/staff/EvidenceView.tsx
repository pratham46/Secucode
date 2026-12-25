import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../api/client';
import type { AttemptEventDto, EvidenceDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { formatDateTime } from '../../lib/format';
import { Button, Spinner } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { sinceStart, timeline } from './evidence';
import './evidence.css';

// Evidence needs the bearer token, so it's fetched as a blob and shown through an object URL.
function EvidenceFile({ evidence, label }: { evidence: EvidenceDto; label: string }) {
  const { api } = useAuth();
  const file = useQuery({ queryKey: ['evidence', evidence.id], queryFn: () => api.get<Blob>(`/api/evidence/${evidence.id}`), staleTime: Infinity });
  const url = useMemo(() => (file.data ? URL.createObjectURL(file.data) : null), [file.data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (file.isPending) return <Spinner />;
  if (file.isError)
    return <span className="secondary">{file.error instanceof ApiError && file.error.status === 404 ? "You can't view this file." : 'Could not load this file.'}</span>;
  return evidence.kind === 'Audio' ? <audio controls src={url!} aria-label={label} /> : <img src={url!} alt={label} />;
}

// Everything the proctoring noticed during one attempt, in order, with pictures that open large.
// Someone who may watch the exam but not see its evidence gets the list without the files.
export function EvidenceTimeline({ startedAt, events, evidence, mayOpen }: { startedAt: string; events: AttemptEventDto[]; evidence: EvidenceDto[]; mayOpen: boolean }) {
  const entries = timeline(events, evidence);
  const withPicture = entries.filter(e => e.picture);
  const sounds = mayOpen ? evidence.filter(e => e.kind === 'Audio') : [];
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? null : withPicture[open];
  const step = (by: number) => setOpen(i => (i === null ? null : Math.min(withPicture.length - 1, Math.max(0, i + by))));

  if (entries.length + evidence.length === 0) return <p className="secondary">Nothing was recorded.</p>;
  return (
    <>
      {!mayOpen && evidence.length > 0 && <p className="secondary">Pictures and sound were recorded. Your role doesn't include opening them.</p>}
      <ol className="timeline">
        {entries.map(e => (
          <li key={e.key} data-event={e.isEvent}>
            <time dateTime={e.at} title={formatDateTime(e.at)}>{sinceStart(startedAt, e.at)}</time>
            <span className="timeline-label">{e.label}{e.detail && <span className="secondary">{e.detail}</span>}</span>
            {mayOpen && e.picture && (
              <button type="button" className="thumb" aria-label={`Open the picture: ${e.label}, ${sinceStart(startedAt, e.at)}`} onClick={() => setOpen(withPicture.indexOf(e))}>
                <EvidenceFile evidence={e.picture} label={`${e.label}, ${formatDateTime(e.at)}`} />
              </button>
            )}
          </li>
        ))}
      </ol>
      {sounds.length > 0 && (
        <>
          <h3 className="timeline-heading">Sound</h3>
          <ol className="timeline">
            {sounds.map(s => (
              <li key={s.id}><time dateTime={s.createdAt}>{sinceStart(startedAt, s.createdAt)}</time><EvidenceFile evidence={s} label={`Sound, ${formatDateTime(s.createdAt)}`} /></li>
            ))}
          </ol>
        </>
      )}
      <Dialog open={shown !== null} wide title={shown ? `${shown.label}, ${sinceStart(startedAt, shown.at)} into the exam` : ''} onClose={() => setOpen(null)}
        actions={
          <>
            <span className="secondary picture-count">{(open ?? 0) + 1} of {withPicture.length}</span>
            <Button disabled={open === 0} onClick={() => step(-1)}>Previous</Button>
            <Button disabled={open === withPicture.length - 1} onClick={() => step(1)}>Next</Button>
            <Button onClick={() => setOpen(null)}>Close</Button>
          </>
        }>
        {shown?.picture && (
          <div className="picture" onKeyDown={e => step(e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)} role="group" aria-label="Picture. The arrow keys go to the previous and next one." tabIndex={0} autoFocus>
            <EvidenceFile key={shown.picture.id} evidence={shown.picture} label={`${shown.label}, ${formatDateTime(shown.at)}`} />
          </div>
        )}
      </Dialog>
    </>
  );
}
