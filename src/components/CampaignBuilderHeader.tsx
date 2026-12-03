import React, {useEffect, useState} from 'react';
import {ArrowLeft, Rocket, CheckCircle2, Pencil} from 'lucide-react';
import type {Campaign, CampaignTab} from '../types/campaign';

interface CampaignBuilderHeaderProps {
  campaign: Campaign;
  activeTab: CampaignTab;
  onSelectTab: (tab: CampaignTab) => void;
  onBack: () => void;
  onRename: (name: string) => void;
  onLaunchClick: () => void;
}

export const CampaignBuilderHeader: React.FC<CampaignBuilderHeaderProps> = ({
  campaign,
  activeTab,
  onSelectTab,
  onBack,
  onRename,
  onLaunchClick,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(campaign.name);

  useEffect(() => {
    setDraftName(campaign.name);
    setIsEditingName(false);
  }, [campaign.id, campaign.name]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRename(trimmed);
    } else {
      setDraftName(campaign.name);
    }
    setIsEditingName(false);
  };

  const tabs: Array<{id: CampaignTab; label: string}> = [
    {id: 'leads', label: 'Leads'},
    {id: 'email', label: 'Email'},
    {id: 'simulate', label: 'Simulate'},
  ];

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
      {/* Left: Back Arrow and Campaign Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 md:flex-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to campaigns"
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        {isEditingName ? (
          <input
            type="text"
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraftName(campaign.name);
                setIsEditingName(false);
              }
            }}
            className="text-sm font-semibold text-slate-900 bg-slate-50 border border-blue-500 rounded-md px-2 py-1 focus:outline-none w-36 sm:w-52 max-w-full"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(campaign.name);
              setIsEditingName(true);
            }}
            title="Click to rename campaign"
            className="group flex items-center gap-1.5 text-left rounded-md px-1.5 py-1 -ml-1.5 hover:bg-slate-50 transition-colors min-w-0"
          >
            <h1 className="text-sm sm:text-[15px] font-semibold text-slate-900 tracking-tight truncate max-w-[130px] sm:max-w-[200px]">
              {campaign.name}
            </h1>
            <Pencil className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </button>
        )}
      </div>

      {/* Center: 3-Step Tab Navigation */}
      <nav aria-label="Campaign steps" className="flex items-center gap-4 sm:gap-8 h-full shrink-0">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`h-full inline-flex items-center px-1 border-b-2 text-sm transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'border-blue-600 font-semibold text-blue-600'
                  : 'border-transparent font-medium text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Quiet Status Metadata + Primary Launch Campaign Button */}
      <div className="flex items-center justify-end gap-3 sm:gap-4 min-w-0 md:flex-1">
        <span className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
          <span>{campaign.status}</span>
          <span aria-hidden="true">·</span>
          <span>
            {campaign.leads.length} {campaign.leads.length === 1 ? 'lead' : 'leads'}
          </span>
        </span>

        <button
          type="button"
          onClick={onLaunchClick}
          className={`inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
            campaign.status === 'Active'
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-blue-600 hover:bg-blue-700 text-white'
          }`}
        >
          {campaign.status === 'Active' ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span className="hidden sm:inline">Campaign Active</span>
              <span className="sm:hidden">Active</span>
            </>
          ) : (
            <>
              <Rocket className="w-4 h-4" />
              <span className="hidden sm:inline">Launch Campaign</span>
              <span className="sm:hidden">Launch</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
