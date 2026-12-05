import {useEffect, useRef, useState} from 'react';
import type {Campaign, Lead} from '../types/campaign';
import {persistNewCampaign} from '../utils/createCampaign';
import {legacyFields, changeLeads, fetchLeads, importLeads, type CsvColumn} from '../utils/uploadedLeads';
import {LeadsStep} from './LeadsStep';

interface Props {
  campaign: Campaign;
  onImported: () => void;
  onRows: (leads: Lead[], promoted?: Campaign) => void;
}
export function CampaignLeads({campaign, onRows, onImported}: Props) {
  const isSaved = !!campaign.userId && !campaign.id.startsWith('camp_');
  const [columns, setColumns] = useState<CsvColumn[]>([]);
  const [busy, setBusy] = useState(isSaved);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(!isSaved);
  const current = useRef({campaign,onRows});
  current.current = {campaign,onRows};
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const promoted = useRef<Campaign | undefined>(undefined);
  useEffect(() => {
    if (!isSaved) return;
    let active = true;
    setBusy(true); setError('');
    fetchLeads(campaign.id).then(result => {
      if (!active) return;
      setColumns(result.columns);
      current.current.onRows([...current.current.campaign.leads.filter(l => !l.csvValues), ...result.leads]);
      setLoaded(true);
    }).catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [campaign.id, isSaved, attempt]);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to save leads.'); }
    finally { pending.current = false; setBusy(false); }
  }

  const legacy = campaign.leads.filter(l => !l.csvValues);
  const allColumns = [...columns];
  if (legacy.length) {
    for (const key of Object.values(legacyFields))
      if (!allColumns.some(c => c.key === key)) allColumns.push({key,label:key,occurrence:1});
  }
  return <>
    {error && <div role="alert" className="px-6 py-3 bg-rose-50 text-sm text-rose-800">{error}
      {!loaded && <button className="ml-3 underline" onClick={() => setAttempt(n => n+1)}>Retry</button>}
    </div>}
    {(loaded || busy) && <LeadsStep leads={campaign.leads} columns={allColumns} busy={busy}
      onImport={file => run(async () => {
        if (!isSaved && !promoted.current)
          promoted.current = await persistNewCampaign(campaign.type,campaign.settings.dailyLimit);
        const result = await importLeads(promoted.current?.id || campaign.id,file);
        setColumns(result.columns);
        onRows([...legacy, ...result.leads], promoted.current);
        if (mounted.current) onImported();
      })}
      onUpdateLeads={next => run(async () => {
        if (!isSaved) { onRows(next); return; }
        const saved = await changeLeads(campaign.id, campaign.leads.filter(l => l.csvValues),next);
        setColumns(saved.columns);
        onRows([...next.filter(l => !l.csvValues),...saved.leads]);
      })}
    />}
  </>;
}
