import {useEffect, useRef, useState} from 'react';
import {getGuestToken} from '../utils/createCampaign';
import {leadGroupLabel} from '../utils/selectPersonaChunks';

type Group = {group_number: number; industry: string | null; department: string | null; seniority: string | null; country: string | null};
type Candidate = {persona_id: string; similarity: number; best_group_number: number; description: string};
type Preview = {group_count: number; skipped_group_count: number; matched_groups: Group[]; shortlist_hash: string; candidates: Candidate[]};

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
  const [preview, setPreview] = useState<Preview | null>(null);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const path = '/api/campaigns/' + encodeURIComponent(campaignId) + '/persona-candidates';
  const labels = new Map(preview?.matched_groups.map(g => [g.group_number, leadGroupLabel(g)]));
  useEffect(() => () => active.current?.abort(), [campaignId]);

  async function request(send: boolean) {
    if (active.current || (send && !preview)) return;
    const controller = new AbortController();
    active.current = controller;
    setError(''); setReceipt(''); setBusy(true);
    try {
      const data = await campaignRequest(path + (send ? '?shortlist_hash=' + preview!.shortlist_hash : ''),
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
      <h2 className="text-lg font-semibold">Campaign persona shortlist</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
          disabled={busy} onClick={() => request(false)}>Find top 100 overall</button>
        {preview && preview.candidates.length > 0 &&
          <button type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy} onClick={() => request(true)}>Send to Groq</button>}
      </div>
      {busy && <p role="status" className="mt-2 text-sm">Processing the campaign shortlist…</p>}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
      {receipt && <p role="status" className="mt-2 text-sm">{receipt}</p>}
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
