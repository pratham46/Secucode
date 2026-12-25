import type { AttemptEventDto, EvidenceDto, EvidenceKind } from '../../api/types';
import { eventLabel } from '../../lib/format';

export interface TimelineEntry { key: string; at: string; label: string; detail: string | null; isEvent: boolean; picture: EvidenceDto | null }

const PICTURES: Record<Exclude<EvidenceKind, 'Audio'>, string> = { ReferenceFace: 'Face at the start', Webcam: 'Webcam picture', Screenshot: 'Screenshot' };

// What happened, in order: each event with its picture, plus the pictures no event points to. Sound is listed apart.
export function timeline(events: AttemptEventDto[], evidence: EvidenceDto[]): TimelineEntry[] {
  const pictures = new Map(evidence.filter(e => e.kind !== 'Audio').map(e => [e.id, e]));
  const entries: TimelineEntry[] = events.map(e => {
    const picture = (e.evidenceId !== null && pictures.get(e.evidenceId)) || null;
    if (picture) pictures.delete(picture.id);
    return { key: `event-${e.id}`, at: e.occurredAt, label: eventLabel(e.type), detail: e.detail, isEvent: true, picture };
  });
  for (const p of pictures.values())
    entries.push({ key: `picture-${p.id}`, at: p.createdAt, label: PICTURES[p.kind as keyof typeof PICTURES], detail: null, isEvent: false, picture: p });
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// Minutes and seconds into the attempt: "12:05".
export function sinceStart(startIso: string, iso: string): string {
  const s = Math.max(0, Math.round((Date.parse(iso) - Date.parse(startIso)) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
