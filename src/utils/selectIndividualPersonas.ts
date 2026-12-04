import {getGuestToken} from './createCampaign';
import {SelectionError, type SelectedGroup} from './selectPersonaChunks';

interface Progress {
  simulation_id: string;
  revision: number;
  group_count: number;
  total_groups: number;
  total_rows: number;
  chunks_reviewed: number;
  chunk_count: number;
  profile_reviews: number;
}

export type PersonaSelection = Progress & (
  | {phase: 'chunks' | 'personas'}
  | {phase: 'complete'; selected_persona_ids: string[]; groups: (SelectedGroup & {selected_persona_ids: string[]})[]}
);

export async function advanceSelection(campaignId: string, simulationId: string, revision: number, signal: AbortSignal): Promise<PersonaSelection> {
  const response = await fetch('/api/campaigns/' + encodeURIComponent(campaignId) + '/persona-selection', {
    method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + await getGuestToken()},
    body: JSON.stringify({simulation_id: simulationId, revision}), cache: 'no-store', signal,
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new SelectionError(response.status, 'Could not reach the campaign service. Please retry.');
  }
  const data = await response.json();
  if (!response.ok) throw new SelectionError(response.status, data.error || 'Could not select personas. Please retry.');
  if (data.simulation_id !== simulationId || !Number.isSafeInteger(data.revision) ||
      (data.phase !== 'complete' && data.revision <= revision) ||
      !['chunks', 'personas', 'complete'].includes(data.phase) ||
      (data.phase === 'complete' && (!Array.isArray(data.groups) || !Array.isArray(data.selected_persona_ids)))) {
    throw new Error('Could not confirm simulation progress. Please retry.');
  }
  return data;
}
