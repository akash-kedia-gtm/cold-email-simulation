import {useEffect, useRef, useState} from 'react';
import {getGuestToken} from '../utils/createCampaign';
import {leadGroupLabel} from '../utils/selectPersonaChunks';

type Group = {industry: string | null; department: string | null; seniority: string | null; country: string | null};
type Candidate = {persona_id: string; similarity: number; description: string};
type Preview = {group: Group & {group_number: number; lead_count: number}; input_hash: string; candidates: Candidate[]};

async function campaignRequest(path: string, method: 'GET' | 'POST', signal: AbortSignal) {
  const response = await fetch(path, {
    method, signal, cache: 'no-store', headers: {Authorization: 'Bearer ' + await getGuestToken()},
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Could not reach the campaign backend.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The campaign request failed.');
  return data;
}

export function PersonaCandidates({campaignId}: {campaignId: string}) {
  const [groups, setGroups] = useState<(Group & {rows: number})[]>([]);
  const [number, setNumber] = useState(1);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const active = useRef<AbortController | null>(null);
  const base = '/api/campaigns/' + encodeURIComponent(campaignId);

  useEffect(() => {
    const controller = new AbortController();
    campaignRequest(base + '/audience-groups', 'GET', controller.signal)
      .then(data => {if (!controller.signal.aborted) setGroups(data.groups);})
      .catch(e => {if (!controller.signal.aborted) setError(e.message);})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => {controller.abort(); active.current?.abort();};
  }, [base]);

  async function request(send: boolean) {
    if (active.current || (send && !preview)) return;
    const controller = new AbortController();
    active.current = controller;
    setError(''); setReceipt(''); setBusy(true);
    try {
      const path = base + '/groups/' + number + '/persona-candidates';
      const data = await campaignRequest(path + (send ? '?input_hash=' + preview!.input_hash : ''),
        send ? 'POST' : 'GET', controller.signal);
      if (controller.signal.aborted) return;
      if (send) setReceipt(data.candidate_count + ' candidates sent to Groq. ' + data.groq.reply);
      else setPreview(data);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load candidates.');
    } finally {
      if (!controller.signal.aborted) {active.current = null; setBusy(false);}
    }
  }

  return (
    <section className="mx-auto my-6 w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Persona candidates</h2>
      {groups.length > 0 ? <>
        <label className="mt-4 block text-sm font-medium" htmlFor="candidate-group">Lead group</label>
        <select id="candidate-group" className="mt-1 w-full rounded-lg border border-slate-300 p-2" value={number}
          disabled={busy} onChange={e => {setNumber(Number(e.target.value)); setPreview(null); setReceipt(''); setError('');}}>
          {groups.map((group, i) => <option key={i} value={i + 1}>
            {i + 1}. {leadGroupLabel(group)} ({group.rows} leads)
          </option>)}
        </select>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy} onClick={() => request(false)}>Find top 100</button>
          {preview && preview.candidates.length > 0 &&
            <button type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
              disabled={busy} onClick={() => request(true)}>Send to Groq</button>}
        </div>
      </> : !error && <p className="mt-2 text-sm">{loading ? 'Loading lead groups…' : 'Upload leads to see groups.'}</p>}
      {busy && <p role="status" className="mt-2 text-sm">Working on group {number}…</p>}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
      {receipt && <p role="status" className="mt-2 text-sm">{receipt}</p>}
      {preview && <details key={preview.input_hash} className="mt-4 text-sm">
        <summary className="cursor-pointer">{preview.candidates.length} ranked personas for {leadGroupLabel(preview.group)}</summary>
        <ol className="mt-2 max-h-80 list-decimal space-y-2 overflow-auto pl-6">
          {preview.candidates.map(p => <li key={p.persona_id}>
            <p>{p.description}</p>
            <p className="break-all text-xs text-slate-500">{p.persona_id} · Cosine similarity {p.similarity.toFixed(6)}</p>
          </li>)}
        </ol>
      </details>}
    </section>
  );
}
