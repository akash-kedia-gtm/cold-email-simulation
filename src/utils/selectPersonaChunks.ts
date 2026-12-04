import {getGuestToken} from './createCampaign';

export interface ChunkMatch {
  chunk_id: string;
  label: string;
  fit: 'direct' | 'proxy';
  reason: string;
}

type LeadGroupSource =
  | {industry: string | null; department: string | null; seniority: string | null; country: string | null}
  | {company: string | null; job_title?: string | null; role: string | null; seniority: string | null; location: string | null};

export function leadGroupLabel(source: LeadGroupSource) {
  if ('department' in source) {
    return [source.industry ?? 'Unknown industry', source.department ?? 'Unknown department',
      source.seniority ?? 'Unknown seniority', source.country ?? 'Unknown country'].join(' · ');
  }
  return [source.company, source.job_title, source.role, source.seniority, source.location]
    .filter(Boolean).join(' · ') || 'Unspecified lead group';
}

export interface SelectedGroup {
  group_index: number;
  lead_count: number;
  source: LeadGroupSource;
  matches: ChunkMatch[];
  note: string;
}

export interface ChunkSelection {
  groups: SelectedGroup[];
  requested_chunk_ids: string[];
  total_groups: number;
  total_rows: number;
  snapshot: string;
  index_id: string;
  model: string;
  next_offset: number | null;
}

export class SelectionError extends Error {
  constructor(public status: number, message: string, public retryAfter: number | null = null) { super(message); }
}

export function retryDelay(response: Response): number | null {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
}

export async function nextSelectionPage(campaignId: string, previous: ChunkSelection | null, signal: AbortSignal): Promise<ChunkSelection> {
  const offset = previous?.next_offset ?? 0;
  const query = new URLSearchParams({offset: String(offset)});
  if (previous) query.set('snapshot', previous.snapshot);
  const response = await fetch('/api/campaigns/' + encodeURIComponent(campaignId) + '/chunk-selection?' + query, {
    method: 'POST', headers: {Authorization: 'Bearer ' + await getGuestToken()}, signal, cache: 'no-store',
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new SelectionError(response.status, 'Could not reach the campaign service. Please retry.');
  }
  const page = await response.json();
  if (!response.ok) throw new SelectionError(response.status, page.error || 'Could not select persona chunks.', retryDelay(response));
  if (!Array.isArray(page.groups) || !Array.isArray(page.requested_chunk_ids) ||
      !Number.isSafeInteger(page.total_groups) || !Number.isSafeInteger(page.total_rows) || !page.snapshot ||
      (previous && (page.snapshot !== previous.snapshot || offset !== previous.groups.length)) ||
      page.groups.some((g: SelectedGroup, i: number) => !g.source || !Array.isArray(g.matches) || g.group_index !== offset + i) ||
      (page.next_offset === null ? offset + page.groups.length !== page.total_groups :
        page.next_offset !== offset + page.groups.length || !page.groups.length || page.next_offset >= page.total_groups)) {
    throw new Error('The server returned an incomplete selection. Please retry.');
  }
  return {...page, groups: [...(previous?.groups ?? []), ...page.groups],
    requested_chunk_ids: [...new Set<string>([...(previous?.requested_chunk_ids ?? []), ...page.requested_chunk_ids])]};
}
