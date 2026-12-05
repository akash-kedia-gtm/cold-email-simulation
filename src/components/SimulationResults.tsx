import {MailMinus, Send, ThumbsDown, ThumbsUp} from 'lucide-react';

const outcomes = {
  positive: {label: 'Positive reply', color: 'bg-emerald-50 text-emerald-800'},
  negative: {label: 'Negative reply', color: 'bg-rose-50 text-rose-800'},
  no_reply: {label: 'No reply', color: 'bg-slate-100 text-slate-700'},
  unclassified: {label: 'Unclassified reply', color: 'bg-slate-100 text-slate-700'},
  failed: {label: 'Interview failed', color: 'bg-amber-50 text-amber-800'},
};

export type PersonaResponse = {
  slot: number;
  name: string | null;
  description: string | null;
  outcome: keyof typeof outcomes;
  reply: string | null;
};

export function SimulationResults({responses}: {responses: PersonaResponse[]}) {
  const count = (outcome: PersonaResponse['outcome']) => responses.filter(r => r.outcome === outcome).length;
  const failed = count('failed');
  const cards = [
    {label: 'Personas reached', value: responses.length - failed, icon: Send, color: 'text-blue-600'},
    {label: 'Positive replies', value: count('positive'), icon: ThumbsUp, color: 'text-emerald-700'},
    {label: 'Negative replies', value: count('negative'), icon: ThumbsDown, color: 'text-rose-600'},
    {label: 'No reply', value: count('no_reply'), icon: MailMinus, color: 'text-slate-500'},
  ];

  return (
    <main className="flex-1 bg-slate-50 p-4 sm:p-8">
      <div className="mx-auto w-full max-w-[840px] space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Simulation results</h1>
        <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {cards.map(({label, value, icon: Icon, color}) => (
            <div key={label} className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <dt className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                {label}<Icon size={18} aria-hidden="true" className={'shrink-0 ' + color} />
              </dt>
              <dd className="text-3xl font-bold tabular-nums tracking-tight text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
        {failed > 0 && <p role="status" className="text-sm text-amber-800">
          {failed} {failed === 1 ? 'interview failed' : 'interviews failed'}. Only completed interviews count toward personas reached.
        </p>}
        {count('unclassified') > 0 && <p className="text-sm text-slate-600">
          Earlier replies saved without a positive or negative label appear below as unclassified.
        </p>}
        <section aria-labelledby="responses-heading">
          <h2 id="responses-heading" className="mb-3 text-lg font-semibold text-slate-900">Persona responses</h2>
          <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-sm">
            {responses.map(({slot, name, description, outcome, reply}) => (
              <li key={slot} className="space-y-2 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words font-semibold text-slate-900">{name || `Persona ${slot}`}</h3>
                  <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + outcomes[outcome].color}>
                    {outcomes[outcome].label}
                  </span>
                </div>
                <p className="break-words text-sm leading-relaxed text-slate-600">{description || 'No saved description.'}</p>
                {reply && <blockquote className="mt-3 whitespace-pre-wrap break-words border-l-2 border-slate-200 pl-3 text-sm leading-relaxed text-slate-900">{reply}</blockquote>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
