import {useEffect, useRef, useState} from 'react';
import {CheckCircle2, Rocket, X, PauseCircle} from 'lucide-react';
import type {Campaign, CampaignTab, CampaignType} from './types/campaign';
import {loadCampaigns, saveCampaigns} from './utils/storage';
import {CampaignsDashboard} from './components/CampaignsDashboard';
import {CampaignBuilderHeader} from './components/CampaignBuilderHeader';
import {CampaignLeads} from './components/CampaignLeads';
import {EmailStep} from './components/EmailStep';
import {saveEmailDraft} from './utils/saveEmailDraft';
import {SimulateStep} from './components/SimulateStep';
import {PersonaCandidates} from './components/PersonaCandidates';

import {changeLeads, encodeLeadCsv, fetchLeads, importLeads} from './utils/uploadedLeads';
import {persistNewCampaign} from './utils/createCampaign';

export default function App() {
  const [campaigns, setCampaigns] = useState<Campaign[]>(() => loadCampaigns());
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const candidateAction = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<CampaignTab>('leads');
  const [defaultDailyLimit, setDefaultDailyLimit] = useState<number>(50);
  const [launchModalOpen, setLaunchModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    saveCampaigns(campaigns);
  }, [campaigns]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const activeCampaign = campaigns.find((c) => c.id === activeCampaignId) || null;

  const updateActiveCampaign = (updater: (camp: Campaign) => Campaign) => {
    if (!activeCampaignId) return;
    setCampaigns((prev) =>
      prev.map((c) =>
        c.id === activeCampaignId ? {...updater(c), updatedAt: new Date().toISOString()} : c,
      ),
    );
  };

  const createPending = useRef(false);
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);

  const handleCreateCampaign = async (type: CampaignType = 'Email Sequence') => {
    if (createPending.current) return;
    createPending.current = true;
    setCreating(true);
    setCreationError(null);
    try {
      const campaign = await persistNewCampaign(type, defaultDailyLimit);
      setCampaigns((prev) => [campaign, ...prev.filter((c) => c.id !== campaign.id)]);
      setActiveCampaignId(campaign.id);
      setActiveTab('leads');
    } catch (error) {
      setCreationError(error instanceof Error ? error.message : 'Could not save the campaign. Please retry.');
    } finally {
      createPending.current = false;
      setCreating(false);
    }
  };

  const handleDeleteCampaigns = (ids: string[]) => {
    setCampaigns((prev) => prev.filter((c) => !ids.includes(c.id)));
    if (activeCampaignId && ids.includes(activeCampaignId)) {
      setActiveCampaignId(null);
    }
  };

  const handleDuplicateCampaign = async (id: string) => {
    const source = campaigns.find((c) => c.id === id);
    if (!source) return;
    const now = new Date().toISOString();
    const copy: Campaign = {
      ...source,
      savedLeadCount: 0,
      leads: source.leads.filter(l => !l.csvValues),
      id: `camp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name} (Copy)`,
      status: 'Draft',
      createdAt: now,
      updatedAt: now,
      launchedAt: undefined,
    };
    if (source.userId && !source.id.startsWith('camp_')) {
      try {
        const saved = await fetchLeads(source.id);
        if (saved.columns.length) {
          const draft = await persistNewCampaign(source.type,source.settings.dailyLimit);
          copy.id = draft.id;
          copy.userId = draft.userId;
          const file = new File([encodeLeadCsv(saved.columns,saved.leads)], 'copy.csv', {type:'text/csv'});
          const imported = await importLeads(copy.id,file);
          const withFlags = imported.leads.map((row,index) => ({
            ...row, status:saved.leads[index].status, verified:saved.leads[index].verified,
          }));
          const final = await changeLeads(copy.id,imported.leads,withFlags);
          copy.leads.push(...final.leads);
          copy.savedLeadCount = final.leads.length;
        }
      } catch (error) {
        setCreationError(error instanceof Error ? error.message : 'Could not copy campaign leads.');
        return;
      }
    }
    setCampaigns((prev) => [copy, ...prev]);
    setToast(`Duplicated "${source.name}"`);
  };

  const handleToggleStatus = (id: string) => {
    setCampaigns((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const nextStatus = c.status === 'Active' ? 'Paused' : 'Active';
        return {
          ...c,
          status: nextStatus,
          launchedAt: nextStatus === 'Active' ? c.launchedAt || new Date().toISOString() : c.launchedAt,
          updatedAt: new Date().toISOString(),
        };
      }),
    );
  };

  if (!activeCampaign) {
    return (
      <>
        <CampaignsDashboard
          campaigns={campaigns}
          creating={creating}
          creationError={creationError}
          onCreateCampaign={handleCreateCampaign}
          onOpenCampaign={(id) => {
            setActiveCampaignId(id);
            setActiveTab('leads');
          }}
          onDeleteCampaigns={handleDeleteCampaigns}
          onDuplicateCampaign={handleDuplicateCampaign}
          onToggleStatus={handleToggleStatus}
          defaultDailyLimit={defaultDailyLimit}
          onUpdateDefaultDailyLimit={(limit) => {
            setDefaultDailyLimit(limit);
            setToast(`Default daily limit updated to ${limit}`);
          }}
        />
        {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
      </>
    );
  }

  const firstVariant = activeCampaign.steps[0]?.variants[0];
  const hasLeads = activeCampaign.leads.length > 0;
  const hasEmailCopy = Boolean(
    firstVariant && (firstVariant.subject.trim() || firstVariant.body.trim()),
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <CampaignBuilderHeader
        campaign={activeCampaign}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onBack={() => setActiveCampaignId(null)}
        onRename={(name) => updateActiveCampaign((c) => ({...c, name}))}
        onLaunchClick={() => setLaunchModalOpen(true)}
      />

      {activeTab === 'leads' && (
        <CampaignLeads key={activeCampaign.id} campaign={activeCampaign}
          onRows={(leads, promoted) => {
            const sourceId = activeCampaign.id;
            setCampaigns(prev => prev.map(c => c.id === sourceId ? {
              ...c, id: promoted?.id ?? c.id, userId: promoted?.userId ?? c.userId,
              leads, savedLeadCount: leads.filter(l => l.csvValues).length,
            } : c));
            if (promoted) setActiveCampaignId(id => id === sourceId ? promoted.id : id);
          }}
        />
      )}

      {activeTab === 'email' && (
        <EmailStep
          steps={activeCampaign.steps}
          leads={activeCampaign.leads}
          onUpdateSteps={(steps) => updateActiveCampaign((c) => ({...c, steps}))}
          onSaveDraft={async (stepId, variant) => {
            let campaignId = activeCampaign.id;
            if (!activeCampaign.userId || campaignId.startsWith('camp_')) {
              const saved = await persistNewCampaign(activeCampaign.type, activeCampaign.settings.dailyLimit);
              updateActiveCampaign(c => ({...c, id: saved.id, userId: saved.userId}));
              setActiveCampaignId(id => id === activeCampaign.id ? saved.id : id);
              campaignId = saved.id;
            }
            await saveEmailDraft(campaignId, stepId, variant);
          }}
          onSaveToast={(msg) => setToast(msg)}
        />
      )}

      {activeTab === 'simulate' && activeCampaign.userId && !activeCampaign.id.startsWith('camp_') && (
        <PersonaCandidates actionRef={candidateAction} key={activeCampaign.id} campaignId={activeCampaign.id} />
      )}

      {activeTab === 'simulate' && (
        <SimulateStep key={activeCampaign.id}
          candidateAction={candidateAction}
          campaignId={activeCampaign.userId && !activeCampaign.id.startsWith('camp_') ? activeCampaign.id : null}
          simulation={activeCampaign.simulation}
          onApplyCopyToEmail={(subject, body) => {
            updateActiveCampaign((c) => ({
              ...c,
              steps: c.steps.map((step, idx) => {
                if (idx !== 0) return step;
                return {
                  ...step,
                  variants: step.variants.map((v) =>
                    v.id === step.activeVariantId ? {...v, subject, body} : v,
                  ),
                };
              }),
            }));
            setToast('Suggested copy applied to your active email variant');
          }}
        />
      )}

      {/* Launch / Pause Campaign Modal */}
      {launchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="launch-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="launch-modal-title" className="text-base font-semibold text-slate-900">
                {activeCampaign.status === 'Active' ? 'Campaign Controls' : 'Launch Campaign'}
              </h2>
              <button
                type="button"
                onClick={() => setLaunchModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Leads imported</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      hasLeads ? 'text-emerald-700' : 'text-amber-600'
                    }`}
                  >
                    {activeCampaign.leads.length} leads
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Email sequence</span>
                  <span
                    className={`font-semibold ${
                      hasEmailCopy ? 'text-emerald-700' : 'text-amber-600'
                    }`}
                  >
                    {hasEmailCopy
                      ? `${activeCampaign.steps.length} ${
                          activeCampaign.steps.length === 1 ? 'step' : 'steps'
                        } ready`
                      : 'Draft empty'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-600">Buyer simulation</span>
                  <span className="font-semibold text-slate-700">
                    {activeCampaign.simulation
                      ? `${activeCampaign.simulation.replyRate.toFixed(1)}% projected reply`
                      : 'Optional'}
                  </span>
                </div>
              </div>

              {(!hasLeads || !hasEmailCopy) && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Add at least 1 lead and write your email copy before launching for best results.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setLaunchModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              {activeCampaign.status === 'Active' ? (
                <button
                  type="button"
                  onClick={() => {
                    updateActiveCampaign((c) => ({...c, status: 'Paused'}));
                    setLaunchModalOpen(false);
                    setToast(`"${activeCampaign.name}" paused`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  <PauseCircle className="w-4 h-4" />
                  <span>Pause Campaign</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    updateActiveCampaign((c) => ({
                      ...c,
                      status: 'Active',
                      launchedAt: new Date().toISOString(),
                    }));
                    setLaunchModalOpen(false);
                    setToast(`"${activeCampaign.name}" is now active`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <Rocket className="w-4 h-4" />
                  <span>Confirm Launch</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

function ToastBanner({message, onClose}: {message: string; onClose: () => void}) {
  return (
    <div className="fixed bottom-20 right-6 z-50 flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss notification"
        className="ml-1 text-slate-400 hover:text-white"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
