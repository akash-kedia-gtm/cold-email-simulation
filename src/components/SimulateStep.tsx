import React, {useState, useEffect, useRef} from 'react';
import {
  Sparkles,
  Play,
  MailOpen,
  Reply,
  ThumbsUp,
  ThumbsDown,
  FilePenLine,
  RefreshCw,
  Check,
  ArrowUpRight,
} from 'lucide-react';
import type {SimulationResult} from '../types/campaign';

import {advanceSelection, waitForQuota, type PersonaSelection} from '../utils/selectIndividualPersonas';
import {leadGroupLabel, SelectionError} from '../utils/selectPersonaChunks';

interface SimulateStepProps {
  campaignId: string | null;
  candidateAction: React.RefObject<HTMLButtonElement | null>;
  simulation: SimulationResult | null;
  onApplyCopyToEmail: (subject: string, body: string) => void;
}

export const SimulateStep: React.FC<SimulateStepProps> = ({
  campaignId,
  candidateAction,
  simulation,
  onApplyCopyToEmail,
}) => {
  const [suggestedSubject, setSuggestedSubject] = useState(
    simulation?.suggestedSubject || '',
  );
  const [suggestedBody, setSuggestedBody] = useState(
    simulation?.suggestedBody || '',
  );
  const [appliedToEmail, setAppliedToEmail] = useState(false);

  useEffect(() => {
    if (simulation) {
      setSuggestedSubject(simulation.suggestedSubject);
      setSuggestedBody(simulation.suggestedBody);
    }
  }, [simulation]);

  const wordCount = suggestedBody.trim() ? suggestedBody.trim().split(/\s+/).length : 0;

  const request = useRef<AbortController | null>(null);
  const [selection, setSelection] = useState<PersonaSelection | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [quotaWait, setQuotaWait] = useState<{until: number; message: string} | null>(null);

  const storageKey = 'persona_selection_run:' + campaignId;

  useEffect(() => {
    const runId = localStorage.getItem(storageKey);
    const controller = new AbortController();
    if (campaignId && runId && !candidateAction.current) {
      request.current = controller;
      setRunning(true);
      advanceSelection(campaignId, runId, -1, controller.signal)
        .then(result => { if (!controller.signal.aborted) setSelection(result); })
        .catch(cause => { if (!controller.signal.aborted) setError(cause.message); })
        .finally(() => {
          if (!controller.signal.aborted) { request.current = null; setRunning(false); }
        });
    }
    return () => { controller.abort(); request.current?.abort(); request.current = null; };
  }, [campaignId, storageKey, candidateAction]);

  async function simulate(fresh = false) {
    if (candidateAction.current) {
      candidateAction.current.scrollIntoView({block: 'center'});
      candidateAction.current.focus();
      candidateAction.current.click();
      return;
    }
    if (request.current) return;
    if (!campaignId) {
      setError('Upload leads to this campaign before running a simulation.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setRunning(true);
    setError('');
    try {
      const startNew = fresh || selection?.phase === 'complete';
      const previous = startNew ? null : selection;
      const runId = startNew ? crypto.randomUUID()
        : previous?.simulation_id ?? localStorage.getItem(storageKey) ?? crypto.randomUUID();
      localStorage.setItem(storageKey, runId);
      let revision = previous?.revision ?? -1;
      setSelection(previous);
      const retryKey = 'persona_selection_retry:' + runId;
      let fallbackSeconds = 60;
      while (!controller.signal.aborted) {
        const until = Number(localStorage.getItem(retryKey));
        if (Number.isFinite(until) && until > Date.now()) {
          setQuotaWait(wait => wait ?? {until, message: 'Waiting for Groq quota.'});
          await waitForQuota(until, controller.signal);
          if (controller.signal.aborted) return;
        }
        localStorage.removeItem(retryKey);
        setQuotaWait(null);
        try {
          const result = await advanceSelection(campaignId, runId, revision, controller.signal);
          if (controller.signal.aborted) return;
          setSelection(result);
          if (result.phase === 'complete' || (result.phase === 'chunks' && (result.group_count > 0 || result.chunk_warning))) return;
          revision = result.revision;
          fallbackSeconds = 60;
        } catch (cause) {
          if (controller.signal.aborted) return;
          if (!(cause instanceof SelectionError) || cause.status !== 429) throw cause;
          const seconds = cause.retryAfter ?? fallbackSeconds;
          const until = Date.now() + seconds * 1000;
          localStorage.setItem(retryKey, String(until));
          setQuotaWait({until, message: cause.message});
          fallbackSeconds = Math.min(fallbackSeconds * 2, 900);
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof SelectionError && [404, 409, 422].includes(cause.status)) {
          localStorage.removeItem(storageKey);
          setSelection(null);
        }
        setError(cause instanceof Error ? cause.message : 'Please retry.');
      }
    } finally {
      if (request.current === controller && !controller.signal.aborted) {
        request.current = null; setRunning(false); setQuotaWait(null);
      }
    }
  }

  function pauseSelection() {
    request.current?.abort();
    request.current = null;
    setQuotaWait(null);
    setRunning(false);
  }

  const progress = selection?.phase === 'personas'
    ? `${selection.chunks_reviewed} of ${selection.chunk_count} chunks reviewed · ${selection.profile_reviews} profile reviews across lead groups`
    : `${selection?.group_count ?? 0} of ${selection?.total_groups ?? 0} group decisions saved`;

  if (running) {
    return (
      <main className="flex-1 p-8 flex items-center justify-center bg-slate-50">
        <div role="status" className="bg-white border border-slate-200 rounded-xl shadow-sm p-8 sm:p-10 max-w-md w-full text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center mb-5">
            <svg aria-hidden="true" className="w-6 h-6 text-blue-600 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
              <path className="opacity-90" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" fill="currentColor" />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-slate-900 tracking-tight mb-2">{quotaWait ? 'Waiting for Groq quota' : selection?.phase === 'personas' ? 'Reviewing individual profiles…' : 'Finding matching persona chunks…'}</h2>
          <p className="text-sm text-slate-500 leading-relaxed">{selection ? progress : 'Loading your simulation.'}</p>
          {quotaWait && (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-slate-700">
                {quotaWait.message} Keep this tab open to retry automatically at {new Date(quotaWait.until).toLocaleString()}.
              </p>
              <button type="button" onClick={pauseSelection} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Pause selection</button>
            </div>
          )}
        </div>
      </main>
    );
  }

  const errorMessage = error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>;

  if (selection) {
    const complete = selection.phase === 'complete';
    return (
      <main className="flex-1 p-4 sm:p-8 bg-slate-50">
        <section className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-xl font-semibold text-slate-900">{complete ? 'Selected synthetic personas' : 'Persona selection in progress'}</h2>
          <p className="text-sm text-slate-600" role="status">
            {selection.phase === 'complete' ? `${selection.selected_persona_ids.length} unique personas selected for ${selection.total_rows} uploaded leads across ${selection.total_groups} lead groups.` : progress}
          </p>
          {selection.phase === 'chunks' && selection.chunk_warning && (
            <p role="alert" className="text-sm text-amber-700">{selection.chunk_warning}</p>
          )}
          {selection.phase === 'chunks' && selection.group_count > 0 && (
            <p role="status" className="text-sm text-slate-600">
              Resume to send the {selection.total_groups - selection.group_count} remaining lead groups.
            </p>
          )}
          {errorMessage}
          <button type="button" onClick={() => simulate()} className="rounded-lg bg-blue-600 px-4 py-2 text-white text-sm font-semibold">
            {complete ? 'Run again' : 'Resume selection'}
          </button>
          {!complete && (
            <button type="button" onClick={() => simulate(true)} className="ml-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">
              Start new simulation
            </button>
          )}
          <ul className="divide-y divide-slate-200">
            {selection.phase === 'complete' && selection.groups.map(group => (
              <li key={group.group_index} className="py-4">
                <h3 className="font-semibold text-slate-900">
                  {leadGroupLabel(group.source)}
                </h3>
                <p className="mt-1 text-xs text-slate-500">{group.lead_count} {group.lead_count === 1 ? 'uploaded lead' : 'uploaded leads'}</p>
                <details className="mt-2 text-sm text-slate-700">
                  <summary className="cursor-pointer">{group.selected_persona_ids.length} selected persona IDs</summary>
                  <pre className="mt-2 max-h-48 overflow-auto text-xs">{group.selected_persona_ids.join('\n') || 'No individual profiles matched.'}</pre>
                </details>
                {group.matches.length === 0 && <p className="mt-2 text-sm">No matching chunks</p>}
                {group.matches.map(match => (
                  <div key={match.chunk_id} className="mt-3 border-l-2 border-blue-200 pl-3">
                    <p className="text-sm font-medium">{match.label} · {match.fit === 'direct' ? 'Direct match' : 'Proxy match'}</p>
                    <p className="text-sm text-slate-600">{match.reason}</p>
                    <code className="text-xs text-slate-500 break-all">{match.chunk_id}</code>
                  </div>
                ))}
                {group.note && <p className="mt-2 text-sm text-slate-600">{group.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      </main>
    );
  }

  // Initial Empty Ready State
  if (!simulation) {
    return (
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center bg-slate-50">
        <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-sm p-8 sm:p-10 flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-6">
            <Sparkles className="w-7 h-7" />
          </div>

          <p className="text-base text-slate-600 leading-relaxed mb-8 max-w-md">
            Find synthetic personas whose work and responsibilities match your uploaded leads.
          </p>

          <button
            type="button"
            onClick={() => simulate()}
            className="disabled:opacity-50 inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-6 py-2.5 rounded-lg shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Simulate</span>
          </button>
          {errorMessage}

        </div>
      </main>
    );
  }

  // Simulation Results State
  return (
    <main className="flex-1 p-4 sm:p-8 flex items-start justify-center bg-slate-50">
      <div className="w-full max-w-[840px] mx-auto flex flex-col gap-6">

        {/* Top Row: 4-Column Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Open Rate */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Open Rate
              </span>
              <MailOpen className="w-[18px] h-[18px] text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
                {simulation.openRate.toFixed(1)}%
              </span>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full border tabular-nums ${
                  simulation.openDelta.startsWith('-')
                    ? 'text-rose-700 bg-rose-50 border-rose-200/60'
                    : 'text-emerald-700 bg-emerald-50 border-emerald-200/60'
                }`}
              >
                {simulation.openDelta}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all duration-500"
                style={{width: `${Math.min(100, Math.max(0, simulation.openRate))}%`}}
              />
            </div>
          </div>

          {/* Reply Rate */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Reply Rate
              </span>
              <Reply className="w-[18px] h-[18px] text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
                {simulation.replyRate.toFixed(1)}%
              </span>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full border tabular-nums ${
                  simulation.replyDelta.startsWith('-')
                    ? 'text-rose-700 bg-rose-50 border-rose-200/60'
                    : 'text-emerald-700 bg-emerald-50 border-emerald-200/60'
                }`}
              >
                {simulation.replyDelta}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all duration-500"
                style={{width: `${Math.min(100, simulation.replyRate)}%`}}
              />
            </div>
          </div>

          {/* Positive Replies */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Positive Replies
              </span>
              <ThumbsUp className="w-[18px] h-[18px] text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
                {simulation.positiveRate.toFixed(1)}%
              </span>
              <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/60 px-2 py-0.5 rounded-full">
                {simulation.positiveLabel}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-700 rounded-full transition-all duration-500"
                style={{width: `${Math.min(100, simulation.positiveRate)}%`}}
              />
            </div>
          </div>

          {/* Negative Replies */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Negative Replies
              </span>
              <ThumbsDown className="w-[18px] h-[18px] text-rose-500" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
                {simulation.negativeRate.toFixed(1)}%
              </span>
              <span className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200/60 px-2 py-0.5 rounded-full">
                {simulation.negativeLabel}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-rose-500 rounded-full transition-all duration-500"
                style={{width: `${Math.min(100, simulation.negativeRate)}%`}}
              />
            </div>
          </div>
        </div>

        {/* Recommendation Banner */}
        <div className="bg-indigo-50/70 border border-indigo-100 rounded-lg px-5 py-3.5 flex items-center gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Sparkles className="w-[18px] h-[18px]" />
          </div>
          <p className="text-sm font-medium text-slate-800">{simulation.recommendation}</p>
        </div>

        {/* Editable Email Copy Card */}
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden flex flex-col">
          <div className="bg-slate-50/80 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FilePenLine className="w-[18px] h-[18px] text-slate-500" />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Suggested Email Copy
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onApplyCopyToEmail(suggestedSubject, suggestedBody);
                  setAppliedToEmail(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                {appliedToEmail ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Applied to Email</span>
                  </>
                ) : (
                  <>
                    <span>Apply to Email</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="sim-subject"
                className="text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                Subject Line
              </label>
              <input
                id="sim-subject"
                type="text"
                value={suggestedSubject}
                onChange={(e) => {
                  setSuggestedSubject(e.target.value);
                  setAppliedToEmail(false);
                }}
                className="w-full bg-slate-50/60 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-colors"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="sim-body"
                className="text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                Email Body
              </label>
              <textarea
                id="sim-body"
                rows={8}
                value={suggestedBody}
                onChange={(e) => {
                  setSuggestedBody(e.target.value);
                  setAppliedToEmail(false);
                }}
                className="w-full bg-slate-50/60 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-lg p-3.5 text-sm text-slate-800 leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Synthetic Buyer Reactions */}
        {simulation.buyerFeedback.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
            <div className="bg-slate-50/80 border-b border-slate-200 px-5 py-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Synthetic Buyer Reactions
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {simulation.buyerFeedback.map((fb, idx) => (
                <div key={idx} className="px-5 py-3.5 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-900 font-semibold">
                      {fb.personaName}{' '}
                      <span className="font-normal text-slate-500">
                        · {fb.jobTitle} at {fb.company}
                      </span>
                    </div>
                    <span
                      className={`font-semibold ${
                        fb.verdict.toLowerCase().includes('pos')
                          ? 'text-emerald-700'
                          : fb.verdict.toLowerCase().includes('neg')
                          ? 'text-rose-600'
                          : 'text-slate-600'
                      }`}
                    >
                      {fb.verdict}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">{fb.reaction}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMessage}
        {/* Bottom Right Action Button */}
        <div className="flex items-center justify-end gap-4">
          <button
            type="button"
            onClick={() => simulate()}
            className="disabled:opacity-50 inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold text-sm px-4 py-2.5 rounded-lg shadow-sm transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-[18px] h-[18px] text-slate-500" />
            <span>Simulate Again</span>
          </button>
        </div>
      </div>
    </main>
  );
};
