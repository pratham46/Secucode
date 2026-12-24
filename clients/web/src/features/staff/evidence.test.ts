import { expect, it } from 'vitest';
import type { AttemptEventDto, EvidenceDto } from '../../api/types';
import { sinceStart, timeline } from './evidence';

const at = (minute: number) => `2026-11-02T10:${String(minute).padStart(2, '0')}:00Z`;
const file = (id: number, kind: EvidenceDto['kind'], minute: number): EvidenceDto => ({ id, kind, contentType: 'image/jpeg', sizeBytes: 1, createdAt: at(minute) });
const event = (id: number, minute: number, evidenceId: number | null): AttemptEventDto => ({ id, type: 'FaceMissing', occurredAt: at(minute), detail: null, evidenceId });

it('puts events and loose pictures in one order, each picture once, sound left out', () => {
  const entries = timeline([event(1, 5, 11), event(2, 3, null), event(3, 9, 99)], [file(11, 'Webcam', 4), file(12, 'ReferenceFace', 0), file(13, 'Audio', 1)]);
  expect(entries.map(e => [e.label, e.picture?.id ?? null, e.isEvent])).toEqual([
    ['Face at the start', 12, false], ['No face', null, true], ['No face', 11, true], ['No face', null, true],
  ]);
});

it('counts from the start of the attempt', () => {
  expect([sinceStart(at(0), at(12)), sinceStart(at(5), at(1)), sinceStart('2026-11-02T10:00:00Z', '2026-11-02T11:15:09Z')]).toEqual(['12:00', '00:00', '75:09']);
});
