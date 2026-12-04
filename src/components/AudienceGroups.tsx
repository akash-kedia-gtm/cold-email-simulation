import React, {useEffect, useState} from 'react';
import {LoaderCircle} from 'lucide-react';
import {getGuestToken} from '../utils/createCampaign';

type Group = {company: string | null; job_title: string | null; location: string | null; rows: number};
type Audience = {groups: Group[]; total_rows: number};
type State = {status: 'loading'} | {status: 'ready'; audience: Audience} | {status: 'error'; message: string};

const pageSize = 50;
const buttonStyle = 'rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50';

export function AudienceGroups({campaignId}: {campaignId: string | null}) {
  const [state, setState] = useState<State>({status: 'loading'});
  const [run, setRun] = useState(0);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    async function load(id: string) {
      try {
        const response = await fetch('/api/campaigns/' + encodeURIComponent(id) + '/audience-groups', {
          headers: {Authorization: 'Bearer ' + await getGuestToken()},
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.headers.get('content-type')?.includes('application/json')) {
          throw new Error('Could not reach the Python backend. Check that it is running and try again.');
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not group the saved leads.');
        if (!Array.isArray(data?.groups) || !Number.isSafeInteger(data.total_rows)) {
          throw new Error('The server returned an incomplete audience. Try again.');
        }
        if (!controller.signal.aborted) setState({status: 'ready', audience: data});
      } catch (error) {
        if (!controller.signal.aborted) {
          setState({status: 'error', message: error instanceof Error ? error.message : 'Could not group the saved leads.'});
        }
      }
    }
    void load(campaignId);
    return () => controller.abort();
  }, [campaignId, run]);

  function refresh() {
    setState({status: 'loading'});
    setPage(0);
    setRun(previous => previous + 1);
  }

  const audience = state.status === 'ready' ? state.audience : undefined;
  return (
    <section className="mx-auto w-full max-w-5xl p-4 sm:p-8" aria-label="Audience groups">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold">Audience groups</h2>
            {audience && <p className="text-sm text-slate-600">{audience.total_rows.toLocaleString()} saved leads · {audience.groups.length.toLocaleString()} groups</p>}
          </div>
          {campaignId && state.status !== 'loading' && <button type="button" onClick={refresh} className={buttonStyle}>
            {state.status === 'error' ? 'Try again' : 'Simulate again'}
          </button>}
        </div>
        {!campaignId || audience?.total_rows === 0 ? (
          <p className="p-5 text-sm text-slate-600">Upload a CSV in Leads to group this campaign’s audience.</p>
        ) : state.status === 'loading' ? (
          <p role="status" className="flex items-center gap-2 p-5 text-sm text-slate-600">
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />Grouping saved leads…
          </p>
        ) : state.status === 'error' ? (
          <p role="alert" className="p-5 text-sm text-rose-700">{state.message}</p>
        ) : audience && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>{['Company', 'Job Title', 'Location', 'Rows'].map((label, i) =>
                    <th key={label} scope="col" className={'px-5 py-3 ' + (i === 3 ? 'text-right' : '')}>{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {audience.groups.slice(page * pageSize, (page + 1) * pageSize).map(group => (
                    <tr key={JSON.stringify([group.company, group.job_title, group.location])}>
                      {[group.company, group.job_title, group.location].map((value, index) => (
                        <td key={index} className="whitespace-pre-wrap break-words px-5 py-3">{value ?? <span aria-label="Missing value">—</span>}</td>
                      ))}
                      <td className="px-5 py-3 text-right tabular-nums">{group.rows.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {audience.groups.length > pageSize && <div className="flex items-center justify-end gap-3 border-t border-slate-200 p-3 text-sm">
              <button className={buttonStyle} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page + 1} of {Math.ceil(audience.groups.length / pageSize)}</span>
              <button className={buttonStyle} disabled={(page + 1) * pageSize >= audience.groups.length} onClick={() => setPage(page + 1)}>Next</button>
            </div>}
          </>
        )}
      </div>
    </section>
  );
}
