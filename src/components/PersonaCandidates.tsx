import {useEffect, useRef, useState, type RefObject} from 'react';
import {getGuestToken} from '../utils/createCampaign';
import {leadGroupLabel, retryDelay, SelectionError} from '../utils/selectPersonaChunks';
import {waitForQuota} from '../utils/selectIndividualPersonas';

type Group = {group_number: number; industry: string | null; department: string | null; seniority: string | null; country: string | null};
type Candidate = {persona_id: string; similarity: number; best_group_number: number; description: string};
type SavedGroup = {group_number: number; simulation_id: string; selected_persona_ids: string[]};
type Preview = {simulation_id: string; group_results: Record<string, SavedGroup>; group_count: number; skipped_group_count: number; matched_groups: Group[]; shortlist_hash: string; candidates: Candidate[]};
type Decisions = Record<number, string[]>;

async function campaignRequest(path: string, method: 'GET' | 'POST', signal: AbortSignal) {
  const response = await fetch(path, {
    method, signal, cache: 'no-store', headers: {Authorization: 'Bearer ' + await getGuestToken()},
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Could not reach the campaign backend.');
  }
  const data = await response.json();
  if (!response.ok) throw new SelectionError(response.status, data.error || 'The campaign request failed.', retryDelay(response));
  return data;
}

function validIds(ids: unknown, preview: Preview): ids is string[] {
  const known = new Set(preview.candidates.map(p => p.persona_id));
  return Array.isArray(ids) && new Set(ids).size === ids.length && ids.every(id => known.has(id));
}

function restoredDecisions(preview: Preview): Decisions {
  const decisions: Decisions = {};
  for (const result of Object.values(preview.group_results)) {
    if (result.simulation_id !== preview.simulation_id ||
        !preview.matched_groups.some(g => g.group_number === result.group_number) ||
        !validIds(result.selected_persona_ids, preview)) throw new Error('Could not verify the saved simulation.');
    decisions[result.group_number] = result.selected_persona_ids;
  }
  return decisions;
}

type Props = {campaignId: string; actionRef: RefObject<HTMLButtonElement | null>};

export function PersonaCandidates({campaignId, actionRef}: Props) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [number, setNumber] = useState(0);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const active = useRef<AbortController | null>(null);
  const path = '/api/campaigns/' + encodeURIComponent(campaignId) + '/persona-candidates';
  const storageKey = 'groq-simulation-id-v1:' + campaignId;
  const groups = preview?.matched_groups ?? [];
  const labels = new Map(groups.map(g => [g.group_number, leadGroupLabel(g)]));
  const remaining = groups.filter(g => decisions[g.group_number] === undefined);
  const busy = Boolean(status);
  useEffect(() => () => active.current?.abort(), [campaignId]);

  async function request(targets?: Group[], fresh = false) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setError('');
    setStatus('Loading the campaign shortlist…');
    try {
      if (!targets) {
        let existing = preview?.simulation_id;
        try { existing ??= sessionStorage.getItem(storageKey) ?? undefined; } catch { /* Storage is optional. */ }
        const url = !fresh && existing ? path + '?' + new URLSearchParams({simulation_id: existing}) : path;
        const next: Preview = await campaignRequest(url, 'GET', signal);
        if (signal.aborted) return;
        const restored = restoredDecisions(next);
        try { sessionStorage.setItem(storageKey, next.simulation_id); } catch { /* The server keeps the results. */ }
        setPreview(next);
        setNumber(next.matched_groups[0]?.group_number ?? 0);
        setDecisions(restored);
        return;
      }
      if (!preview) return;
      const completed = {...decisions};
      for (const group of targets) {
        const n = group.group_number;
        const query = new URLSearchParams({shortlist_hash: preview.shortlist_hash, group_number: String(n), simulation_id: preview.simulation_id});
        while (!signal.aborted) {
          setStatus('Reviewing group ' + n + ' with Groq…');
          try {
            const result = await campaignRequest(path + '?' + query, 'POST', signal);
            if (signal.aborted) return;
            if (result.campaign_id !== campaignId || result.simulation_id !== preview.simulation_id ||
                result.group_number !== n || result.shortlist_hash !== preview.shortlist_hash ||
                !validIds(result.selected_persona_ids, preview)) throw new Error('Could not verify the returned selection.');
            completed[n] = result.selected_persona_ids;
            setDecisions({...completed});
            break;
          } catch (cause) {
            if (signal.aborted) return;
            if (!(cause instanceof SelectionError) || cause.status !== 429) throw cause;
            const until = Date.now() + (cause.retryAfter ?? 60) * 1000;
            setStatus('Waiting for Groq quota. Group ' + n + ' will retry at ' + new Date(until).toLocaleTimeString() + '.');
            await waitForQuota(until, signal);
          }
        }
        if (signal.aborted) return;
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not complete the request.');
    } finally {
      if (active.current === controller && !signal.aborted) {active.current = null; setStatus('');}
    }
  }

  function pause() {
    active.current?.abort();
    active.current = null;
    setStatus('');
  }
  const selected = groups.find(g => g.group_number === number);
  return (
    <section className="mx-auto my-6 w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Campaign persona shortlist</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button ref={selected ? undefined : actionRef} type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
          disabled={busy} onClick={() => request()}>Find top 100 overall</button>
        {selected && (groups.length === 1
          ? <p className="text-sm">Group {number} · {labels.get(number)}</p>
          : <label className="text-sm">Lead group <select className="rounded border p-2" disabled={busy}
              value={number} onChange={e => setNumber(Number(e.target.value))}>
              {groups.map(g => <option key={g.group_number} value={g.group_number}>{g.group_number} · {labels.get(g.group_number)}</option>)}
            </select></label>)}
        {selected && <button ref={actionRef} type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
          disabled={busy} onClick={() => request([selected])}>Select personas for group {number}</button>}
        {groups.length > 1 && remaining.length > 0 && <button type="button" disabled={busy}
          className="rounded-lg border px-3 py-2 text-sm" onClick={() => request(remaining)}>Review remaining groups ({remaining.length})</button>}
        {Object.keys(decisions).length > 0 && <button type="button" disabled={busy}
          className="rounded-lg border px-3 py-2 text-sm" onClick={() => request(undefined, true)}>Start new simulation</button>}
        {busy && <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={pause}>Pause</button>}
      </div>
      {busy && <p role="status" className="mt-2 text-sm">{status}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
      {preview && Object.keys(decisions).length > 0 && <p className="mt-3 text-sm">Saved simulation <code>{preview.simulation_id}</code></p>}
      {groups.length > 1 && Object.keys(decisions).length > 0 && <p className="mt-3 text-sm">{Object.keys(decisions).length} of {groups.length} contributing groups reviewed</p>}
      {selected && decisions[number] && <div className="mt-3 text-sm" role="status">
        {decisions[number].length === 0 ? <p>Groq found no suitable personas for group {number}.</p> :
          <details open><summary>Group {number} · {decisions[number].length} selected {decisions[number].length === 1 ? 'persona' : 'personas'}</summary>
            <ul className="mt-2 max-h-64 overflow-auto">
              {preview?.candidates.filter(p => decisions[number].includes(p.persona_id)).map(p =>
                <li className="mb-2" key={p.persona_id}>{p.description}<br/><code>{p.persona_id}</code></li>)}
            </ul></details>}
      </div>}
      {preview && preview.skipped_group_count > 0 && <p className="mt-2 text-sm">{preview.skipped_group_count} lead groups had no usable embedding.</p>}
      {preview && <details key={preview.shortlist_hash} className="mt-4 text-sm">
        <summary className="cursor-pointer">{preview.candidates.length} distinct personas ranked across {preview.group_count} lead groups</summary>
        <ol className="mt-2 max-h-80 list-decimal space-y-2 overflow-auto pl-6">
          {preview.candidates.map(p => <li key={p.persona_id}>
            <p>{p.description}</p>
            <p>Best match: group {p.best_group_number} · {labels.get(p.best_group_number)}</p>
            <p className="break-all text-xs text-slate-500">{p.persona_id} · Cosine similarity {p.similarity.toFixed(6)}</p>
          </li>)}
        </ol>
      </details>}
    </section>
  );
}
