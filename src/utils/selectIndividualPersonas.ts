import {getGuestToken} from './createCampaign';
import {retryDelay, SelectionError, type SelectedGroup} from './selectPersonaChunks';

interface Progress {
  simulation_id: string;
  revision: number;
  group_count: number;
  chunk_warning?: string;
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
  if (!response.ok) throw new SelectionError(response.status, data.error || 'Could not select personas. Please retry.', retryDelay(response));
  if (data.simulation_id !== simulationId || !Number.isSafeInteger(data.revision) ||
      (data.phase !== 'complete' && data.revision <= revision) ||
      !['chunks', 'personas', 'complete'].includes(data.phase) ||
      (data.phase === 'complete' && (!Array.isArray(data.groups) || !Array.isArray(data.selected_persona_ids)))) {
    throw new Error('Could not confirm simulation progress. Please retry.');
  }
  return data;
}

export function waitForQuota(until: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    function check() {
      const remaining = until - Date.now();
      if (signal.aborted || remaining <= 0) return finish();
      // Recheck the wall clock after sleep or a long browser timer.
      timer = setTimeout(check, Math.min(remaining, 60_000));
    }
    signal.addEventListener('abort', finish, {once: true});
    check();
  });
}
