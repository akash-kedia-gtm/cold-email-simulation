import {useEffect, useState} from 'react';
import {Check, Circle, CircleAlert, Clock3, Loader2} from 'lucide-react';
import {getGuestToken} from '../utils/createCampaign';

import {SimulationResults, type AccessFailure, type PersonaResponse} from './SimulationResults';

const stages = [
  ['persona_embeddings', 'Checking persona embeddings'],
  ['grouping', 'Grouping uploaded lead rows'],
  ['group_embeddings', 'Creating embeddings for lead groups'],
  ['matching', 'Finding the closest synthetic personas'],
  ['confirming', 'Confirming matches with the LLM'],
  ['saving', 'Saving confirmed personas for simulation'],
  ['simulating', 'Now Simulating with synthetic personas'],
] as const;

type Stage = typeof stages[number][0];
type State = 'queued' | 'running' | 'waiting' | 'ready' | 'no_matches' | 'no_leads' | 'failed';
type Progress = {stage: Stage; state: State; notice: string | null; completed?: number; total?: number; responses?: PersonaResponse[]; access_failure?: AccessFailure};
const empty: Progress = {stage: 'grouping', state: 'no_leads', notice: null};

function summary(progress: Progress | null) {
  if (!progress) return 'Checking preparation status…';
  if (progress.stage === 'simulating') {
    if (progress.state === 'ready') return `Email pilot complete. ${progress.completed} of ${progress.total} interviews finished.`;
    if (progress.state === 'failed') return 'The pilot finished with an interview error. Results are saved for review.';
    if (progress.notice === 'draft') return 'Your audience is ready. Save a subject and body for the active first email to start the pilot.';
    if (progress.notice === 'runtime') return 'Waiting for the EDSL runtime. Run npm run setup:edsl in the project terminal.';
    if (progress.notice === 'key') return 'Waiting for the Groq API key in the backend.';
    if (progress.notice === 'quota') return 'Waiting for Groq quota. The remaining interviews will resume automatically.';
    return `Running the email pilot. ${progress.completed} of ${progress.total} interviews finished.`;
  }
  if (progress.state === 'no_leads') return 'Upload contacts to begin.';
  if (progress.state === 'no_matches') return progress.notice === 'unusable_groups'
    ? 'The lead groups have no usable matching attributes.' : 'No suitable personas were found for these leads.';
  if (progress.state === 'failed') return progress.notice === 'size'
    ? 'Preparation stopped because the matching request exceeded the available token budget.'
    : 'Preparation could not finish. The backend recorded the error.';
  if (progress.state === 'waiting') {
    if (progress.notice === 'quota') return 'Waiting for the LLM rate limit to reset. Preparation will resume automatically.';
    if (progress.notice === 'service') return 'Waiting for the service. Preparation will retry automatically.';
    if (progress.notice === 'catalog') return 'Waiting for prepared persona embeddings.';
    if (progress.notice === 'embeddings') return 'Retrying lead-group embeddings.';
  }
  return 'Preparation is running in the background.';
}

function rowState(progress: Progress | null, index: number) {
  if (!progress || progress.state === 'no_leads') return 'Pending';
  const current = stages.findIndex(([stage]) => stage === progress.stage);
  if (index < current || progress.state === 'ready') return 'Complete';
  if (index > current) return progress.state === 'no_matches' ? 'Skipped' : 'Pending';
  if (progress.state === 'no_matches') return 'Complete';
  if (progress.state === 'failed') return 'Stopped';
  if (progress.state === 'waiting' && progress.notice) return 'Waiting';
  return 'In progress';
}

export function SimulationPreparation({campaignId}: {campaignId: string | null}) {
  const [progress, setProgress] = useState<Progress | null>(campaignId ? null : empty);
  const [retryNumber, setRetryNumber] = useState(0);
  const [connection, setConnection] = useState('');
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let started = false;
    let failures = 0;
    const poll = async () => {
      try {
        const res = await fetch('/api/campaigns/' + encodeURIComponent(campaignId) + '/preparation', {
          method: started ? 'GET' : 'POST', signal: controller.signal, cache: 'no-store',
          headers: {Authorization: 'Bearer ' + await getGuestToken()},
        });
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 404) {
          setConnection('This campaign is unavailable in the current session.');
          return;
        }
        if (!res.ok) throw new Error();
        const next = await res.json() as Progress;
        if (controller.signal.aborted) return;
        if (!stages.some(([k]) => k === next.stage) ||
            !['queued','running','waiting','ready','no_matches','no_leads','failed'].includes(next.state)) throw new Error();
        started = true;
        failures = 0;
        setProgress(next);
        setConnection('');
        if (['ready','no_matches','no_leads','failed'].includes(next.state)) return;
      } catch {
        if (controller.signal.aborted) return;
        failures++;
        setConnection('Reconnecting to preparation status…');
      }
      timer = setTimeout(poll, failures ? Math.min(15000, 1500 * 2 ** Math.min(failures, 4)) : 1500);
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [campaignId, retryNumber]);

  if (progress?.stage === 'simulating' && (progress.state === 'ready' || progress.state === 'failed') && progress.responses) {
    return <SimulationResults responses={progress.responses} campaignId={campaignId}
      failure={progress.access_failure} onRetry={() => { setProgress(null); setRetryNumber(n => n + 1); }} />;
  }

  return (
    <main className="flex-1 bg-slate-50 px-4 py-8 sm:py-12">
      <section className="mx-auto max-w-2xl" aria-labelledby="prep-heading">
        <h1 id="prep-heading" className="text-2xl font-semibold tracking-tight text-slate-900">Campaign simulation</h1>
        <p className="mt-2 text-sm text-slate-600" role="status">{connection || summary(progress)}</p>
        <ol className="mt-6 space-y-2.5">
          {stages.map(([key, label], index) => {
            const state = rowState(progress, index);
            const active = state === 'In progress';
            const color = active ? 'border-blue-300 bg-blue-50 text-blue-700'
              : state === 'Stopped' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-600';
            const Icon = active ? Loader2 : state === 'Complete' ? Check : state === 'Stopped' ? CircleAlert
              : state === 'Waiting' ? Clock3 : Circle;
            return <li key={key} aria-current={active ? 'step' : undefined}
              className={'flex items-center gap-3 rounded-xl border px-4 py-4 sm:px-5 ' + color}>
              <Icon aria-hidden="true" size={18} className={active ? 'shrink-0 motion-safe:animate-spin'
                : state === 'Complete' ? 'shrink-0 text-emerald-600' : 'shrink-0'} />
              <span className="flex-1 text-sm font-medium text-slate-900">{label}</span>
              <span className="text-xs">{state}</span>
            </li>;
          })}
        </ol>
      </section>
    </main>
  );
}
