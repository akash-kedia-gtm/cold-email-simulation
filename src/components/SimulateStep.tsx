import React, {useState, useEffect} from 'react';
import {
  Sparkles,
  Play,
  MailOpen,
  Reply,
  ThumbsUp,
  ThumbsDown,
  FilePenLine,
  RefreshCw,
  AlertCircle,
  Check,
  ArrowUpRight,
} from 'lucide-react';
import type {EmailStep, Lead, SimulationResult} from '../types/campaign';

interface SimulateStepProps {
  campaignName: string;
  leads: Lead[];
  steps: EmailStep[];
  simulation: SimulationResult | null;
  onUpdateSimulation: (result: SimulationResult) => void;
  onApplyCopyToEmail: (subject: string, body: string) => void;
}

export const SimulateStep: React.FC<SimulateStepProps> = ({
  campaignName,
  leads,
  steps,
  simulation,
  onUpdateSimulation,
  onApplyCopyToEmail,
}) => {
  const firstStep = steps[0];
  const activeVariant =
    firstStep?.variants.find((v) => v.id === firstStep.activeVariantId) || firstStep?.variants[0];

  const [isSimulating, setIsSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedSubject, setSuggestedSubject] = useState(
    simulation?.suggestedSubject || activeVariant?.subject || '',
  );
  const [suggestedBody, setSuggestedBody] = useState(
    simulation?.suggestedBody || activeVariant?.body || '',
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [appliedToEmail, setAppliedToEmail] = useState(false);

  useEffect(() => {
    if (simulation) {
      setSuggestedSubject(simulation.suggestedSubject);
      setSuggestedBody(simulation.suggestedBody);
    }
  }, [simulation]);

  const wordCount = suggestedBody.trim() ? suggestedBody.trim().split(/\s+/).length : 0;

  const runSimulation = async (useEditedSuggestedCopy: boolean) => {
    if (isSimulating) return;
    setIsSimulating(true);
    setError(null);
    setStatusMessage(null);
    setAppliedToEmail(false);

    const subjectToTest = useEditedSuggestedCopy
      ? suggestedSubject
      : activeVariant?.subject || '';
    const bodyToTest = useEditedSuggestedCopy ? suggestedBody : activeVariant?.body || '';

    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          campaignName,
          subject: subjectToTest,
          body: bodyToTest,
          leads,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Simulation failed.');
      }

      const nextResult: SimulationResult = {
        openRate: Number(data.openRate) || 0,
        openDelta: data.openDelta || '+0.0%',
        replyRate: Number(data.replyRate) || 0,
        replyDelta: data.replyDelta || '+0.0%',
        positiveRate: Number(data.positiveRate) || 0,
        positiveLabel: data.positiveLabel || 'Moderate',
        negativeRate: Number(data.negativeRate) || 0,
        negativeLabel: data.negativeLabel || 'Low',
        recommendation:
          data.recommendation ||
          'To improve the chances of reply rate & positive reply, try this email instead.',
        suggestedSubject: data.suggestedSubject || subjectToTest,
        suggestedBody: data.suggestedBody || bodyToTest,
        buyerFeedback: Array.isArray(data.buyerFeedback) ? data.buyerFeedback : [],
        ranAt: new Date().toISOString(),
      };

      onUpdateSimulation(nextResult);
      setSuggestedSubject(nextResult.suggestedSubject);
      setSuggestedBody(nextResult.suggestedBody);
      if (useEditedSuggestedCopy) {
        setStatusMessage('Simulation updated with latest copy');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run simulation.');
    } finally {
      setIsSimulating(false);
    }
  };

  // Loading State
  if (isSimulating) {
    return (
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center bg-slate-50">
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-8 sm:p-10 max-w-md w-full text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center mb-5">
            <svg
              aria-hidden="true"
              className="w-6 h-6 text-blue-600 animate-spin"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="3"
              />
              <path
                className="opacity-90"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-slate-900 tracking-tight mb-2">
            Simulating your campaign...
          </h2>
          <p className="text-sm text-slate-500 leading-relaxed">
            We are testing your email with synthetic buyers similar to your lead list. This might
            take a few moments.
          </p>
        </div>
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
            Try running a simulation with synthetic buyers similar to the lead list you have shared
            with us &amp; get feedback before launching your campaign.
          </p>

          <button
            type="button"
            onClick={() => void runSimulation(false)}
            className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-6 py-2.5 rounded-lg shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Simulate</span>
          </button>

          {error && (
            <div className="mt-5 w-full rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </main>
    );
  }

  // Simulation Results State
  return (
    <main className="flex-1 p-4 sm:p-8 flex items-start justify-center bg-slate-50">
      <div className="w-full max-w-[840px] mx-auto flex flex-col gap-6">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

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
                style={{width: `${Math.min(100, simulation.replyRate * 2.5)}%`}}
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
                style={{width: `${Math.min(100, simulation.positiveRate * 5)}%`}}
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
                style={{width: `${Math.min(100, simulation.negativeRate * 5)}%`}}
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

        {/* Bottom Right Action Button */}
        <div className="flex items-center justify-end gap-4">
          {statusMessage && (
            <span className="text-xs font-medium text-slate-500">{statusMessage}</span>
          )}
          <button
            type="button"
            onClick={() => void runSimulation(true)}
            className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold text-sm px-4 py-2.5 rounded-lg shadow-sm transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-[18px] h-[18px] text-slate-500" />
            <span>Simulate Again</span>
          </button>
        </div>
      </div>
    </main>
  );
};
