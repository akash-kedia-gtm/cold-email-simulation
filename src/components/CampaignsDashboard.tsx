import React, {useMemo, useState, useRef, useEffect} from 'react';
import {
  Search,
  LayoutGrid,
  ListFilter,
  Tag,
  ChevronDown,
  Settings,
  Plus,
  Target,
  Trash2,
  Copy,
  Play,
  Pause,
  X,
  Check,
} from 'lucide-react';
import type {Campaign, CampaignStatus, CampaignType} from '../types/campaign';

interface CampaignsDashboardProps {
  campaigns: Campaign[];
  creating: boolean;
  creationError: string | null;
  onCreateCampaign: (type?: CampaignType) => void;
  onOpenCampaign: (id: string) => void;
  onDeleteCampaigns: (ids: string[]) => void;
  onDuplicateCampaign: (id: string) => void;
  onToggleStatus: (id: string) => void;
  defaultDailyLimit: number;
  onUpdateDefaultDailyLimit: (limit: number) => void;
}

type OpenDropdown = 'type' | 'status' | 'tag' | null;

export const CampaignsDashboard: React.FC<CampaignsDashboardProps> = ({
  campaigns,
  creating,
  creationError,
  onCreateCampaign,
  onOpenCampaign,
  onDeleteCampaigns,
  onDuplicateCampaign,
  onToggleStatus,
  defaultDailyLimit,
  onUpdateDefaultDailyLimit,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'all' | CampaignType>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | CampaignStatus>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftLimit, setDraftLimit] = useState(defaultDailyLimit);
  const filterBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => campaigns.some((c) => c.id === id)));
  }, [campaigns]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterBarRef.current && !filterBarRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    campaigns.forEach((c) => c.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [campaigns]);

  const filteredCampaigns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.type.toLowerCase().includes(q)) {
        return false;
      }
      if (selectedType !== 'all' && c.type !== selectedType) return false;
      if (selectedStatus !== 'all' && c.status !== selectedStatus) return false;
      if (selectedTag !== 'all' && !c.tags.includes(selectedTag)) return false;
      return true;
    });
  }, [campaigns, searchQuery, selectedType, selectedStatus, selectedTag]);

  const allFilteredSelected =
    filteredCampaigns.length > 0 && filteredCampaigns.every((c) => selectedIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredCampaigns.map((c) => c.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const statusTextColor = (status: CampaignStatus) => {
    switch (status) {
      case 'Active':
        return 'text-emerald-700';
      case 'Paused':
        return 'text-amber-700';
      case 'Completed':
        return 'text-blue-700';
      default:
        return 'text-slate-600';
    }
  };

  const statusDotColor = (status: CampaignStatus) => {
    switch (status) {
      case 'Active':
        return 'bg-emerald-600';
      case 'Paused':
        return 'bg-amber-600';
      case 'Completed':
        return 'bg-blue-600';
      default:
        return 'bg-slate-400';
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-5">
        {/* Top Filter Bar */}
        <header ref={filterBarRef} className="flex flex-wrap items-center gap-3 sm:gap-4 mb-4">
          <div className="relative w-full sm:w-72">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
              <Search className="h-4 w-4 text-slate-400" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search campaigns"
              className="block w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm font-medium text-slate-700">
            {/* All types dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown(openDropdown === 'type' ? null : 'type')}
                className="flex items-center gap-2 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1.5"
              >
                <LayoutGrid className="h-4 w-4 text-slate-500" />
                <span>{selectedType === 'all' ? 'All types' : selectedType}</span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
              {openDropdown === 'type' && (
                <div className="absolute left-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  {(['all', 'Email Sequence', 'Automated Outreach'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setSelectedType(opt);
                        setOpenDropdown(null);
                      }}
                      className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                    >
                      <span>{opt === 'all' ? 'All types' : opt}</span>
                      {selectedType === opt && <Check className="h-3.5 w-3.5 text-blue-600" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* All statuses dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown(openDropdown === 'status' ? null : 'status')}
                className="flex items-center gap-2 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1.5"
              >
                <ListFilter className="h-4 w-4 text-slate-500" />
                <span>{selectedStatus === 'all' ? 'All statuses' : selectedStatus}</span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
              {openDropdown === 'status' && (
                <div className="absolute left-0 mt-1.5 w-44 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  {(['all', 'Draft', 'Active', 'Paused', 'Completed'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setSelectedStatus(opt);
                        setOpenDropdown(null);
                      }}
                      className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                    >
                      <span>{opt === 'all' ? 'All statuses' : opt}</span>
                      {selectedStatus === opt && <Check className="h-3.5 w-3.5 text-blue-600" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* All tags dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown(openDropdown === 'tag' ? null : 'tag')}
                className="flex items-center gap-2 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1.5"
              >
                <Tag className="h-4 w-4 text-slate-500" />
                <span>{selectedTag === 'all' ? 'All tags' : selectedTag}</span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
              {openDropdown === 'tag' && (
                <div className="absolute left-0 mt-1.5 w-44 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTag('all');
                      setOpenDropdown(null);
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span>All tags</span>
                    {selectedTag === 'all' && <Check className="h-3.5 w-3.5 text-blue-600" />}
                  </button>
                  {availableTags.length === 0 ? (
                    <div className="px-3.5 py-2 text-xs text-slate-400">No tags yet</div>
                  ) : (
                    availableTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setSelectedTag(tag);
                          setOpenDropdown(null);
                        }}
                        className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                      >
                        <span>{tag}</span>
                        {selectedTag === tag && <Check className="h-3.5 w-3.5 text-blue-600" />}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Action Row */}
        {creationError && <p role="alert" className="mb-3 text-sm text-rose-700">{creationError}</p>}
        <section className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Campaign settings"
              onClick={() => {
                setDraftLimit(defaultDailyLimit);
                setSettingsOpen(true);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            >
              <Settings className="h-5 w-5" />
            </button>

            <button
              type="button"
              disabled={creating}
              onClick={() => onCreateCampaign('Email Sequence')}
              className="flex h-10 items-center gap-2 rounded-lg bg-[#007BFF] px-4 text-sm font-medium text-white shadow-sm hover:bg-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4 stroke-[2.25]" />
              <span>{creating ? 'Creating…' : 'Create New'}</span>
            </button>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => {
                  onDeleteCampaigns(selectedIds);
                  setSelectedIds([]);
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete selected</span>
              </button>
            </div>
          )}
        </section>

        {/* Empty State or Populated Campaigns Table */}
        {campaigns.length === 0 ? (
          <section className="relative" data-purpose="table-and-empty-state">
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-xs font-medium uppercase tracking-wider text-slate-500">
                    <th className="w-14 border-r border-slate-200 px-4 py-3 text-center">
                      <input
                        disabled
                        type="checkbox"
                        aria-label="Select all"
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </th>
                    <th className="w-[22%] border-r border-slate-200 px-4 py-3">NAME</th>
                    <th className="w-[20%] border-r border-slate-200 px-4 py-3">TYPE</th>
                    <th className="w-[20%] border-r border-slate-200 px-4 py-3">STATUS</th>
                    <th className="w-[20%] border-r border-slate-200 px-4 py-3">ACTIVITY</th>
                    <th className="px-4 py-3">OUTCOME</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Array.from({length: 6}).map((_, idx) => (
                    <tr key={idx}>
                      <td className="border-r border-slate-100 px-4 py-3.5 text-center">
                        <input
                          disabled
                          type="checkbox"
                          aria-label={`Placeholder row ${idx + 1}`}
                          className="h-4 w-4 rounded border-slate-200"
                        />
                      </td>
                      <td className="border-r border-slate-100 px-4 py-3.5">
                        <div className="h-4 w-4/5 rounded-md bg-slate-100" />
                      </td>
                      <td className="border-r border-slate-100 px-4 py-3.5">
                        <div className="h-4 w-4/5 rounded-md bg-slate-100" />
                      </td>
                      <td className="border-r border-slate-100 px-4 py-3.5">
                        <div className="h-4 w-4/5 rounded-md bg-slate-100" />
                      </td>
                      <td className="border-r border-slate-100 px-4 py-3.5">
                        <div className="h-4 w-4/5 rounded-md bg-slate-100" />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="h-4 w-4/5 rounded-md bg-slate-100" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="table-fade-overlay pointer-events-none absolute inset-x-0 bottom-0 top-1/3" />

            <div className="relative z-10 -mt-28 flex flex-col items-center justify-center pb-6 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-b from-[#3b82f6] via-[#5ea8a7] to-[#a3d977] shadow-lg">
                <Target className="h-9 w-9 text-white stroke-[1.75]" />
              </div>

              <h2 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
                No Campaigns Yet
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">Create your first campaign</p>

              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => onCreateCampaign('Email Sequence')}
                  className="flex h-10 items-center gap-2 rounded-lg bg-[#007BFF] px-4 text-sm font-medium text-white shadow-sm hover:bg-blue-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4 stroke-[2.25]" />
                  <span>{creating ? 'Creating…' : 'Create New'}</span>
                </button>
              </div>
            </div>
          </section>
        ) : filteredCampaigns.length === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
            <p className="text-base font-semibold text-slate-900">No campaigns match your filters</p>
            <p className="mt-1 text-sm text-slate-500">
              Try adjusting your search query or filter selections.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedType('all');
                setSelectedStatus('all');
                setSelectedTag('all');
              }}
              className="mt-4 inline-flex items-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Clear filters
            </button>
          </section>
        ) : (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto table-scroll">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-xs font-medium uppercase tracking-wider text-slate-500">
                    <th className="w-14 border-r border-slate-200 px-4 py-3.5 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all campaigns"
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                      />
                    </th>
                    <th className="w-[24%] border-r border-slate-200 px-4 py-3.5">NAME</th>
                    <th className="w-[18%] border-r border-slate-200 px-4 py-3.5">TYPE</th>
                    <th className="w-[16%] border-r border-slate-200 px-4 py-3.5">STATUS</th>
                    <th className="w-[20%] border-r border-slate-200 px-4 py-3.5">ACTIVITY</th>
                    <th className="px-4 py-3.5">OUTCOME</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm text-slate-800">
                  {filteredCampaigns.map((campaign) => {
                    const leadCount = campaign.leads.filter(l => !l.csvValues).length + (campaign.savedLeadCount ?? 0);
                    const checked = selectedIds.includes(campaign.id);
                    const totalVariants = campaign.steps.reduce(
                      (sum, s) => sum + s.variants.length,
                      0,
                    );
                    return (
                      <tr
                        key={campaign.id}
                        className="group hover:bg-slate-50/90 transition-colors"
                      >
                        <td className="border-r border-slate-100 px-4 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(campaign.id)}
                            aria-label={`Select ${campaign.name}`}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        </td>
                        <td className="border-r border-slate-100 px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => onOpenCampaign(campaign.id)}
                            className="font-semibold text-slate-900 hover:text-blue-600 transition-colors text-left"
                          >
                            {campaign.name}
                          </button>
                          {campaign.tags.length > 0 && (
                            <div className="mt-0.5 text-xs text-slate-400">
                              {campaign.tags.join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="border-r border-slate-100 px-4 py-3.5 text-slate-600">
                          {campaign.type}
                        </td>
                        <td className="border-r border-slate-100 px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-2 font-medium ${statusTextColor(
                              campaign.status,
                            )}`}
                          >
                            <span className={`h-2 w-2 rounded-full ${statusDotColor(campaign.status)}`} />
                            {campaign.status}
                          </span>
                        </td>
                        <td className="border-r border-slate-100 px-4 py-3.5 text-slate-600 tabular-nums">
                          {leadCount} {leadCount === 1 ? 'lead' : 'leads'} ·{' '}
                          {campaign.steps.length} {campaign.steps.length === 1 ? 'step' : 'steps'} ·{' '}
                          {totalVariants} {totalVariants === 1 ? 'variant' : 'variants'}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-600 tabular-nums">
                              {campaign.simulation
                                ? `${campaign.simulation.openRate.toFixed(1)}% open · ${campaign.simulation.replyRate.toFixed(1)}% reply`
                                : 'Not simulated yet'}
                            </span>
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => onToggleStatus(campaign.id)}
                                title={campaign.status === 'Active' ? 'Pause campaign' : 'Activate campaign'}
                                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
                              >
                                {campaign.status === 'Active' ? (
                                  <Pause className="h-4 w-4" />
                                ) : (
                                  <Play className="h-4 w-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateCampaign(campaign.id)}
                                title="Duplicate campaign"
                                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteCampaigns([campaign.id]);
                                  setSelectedIds((prev) => prev.filter((id) => id !== campaign.id));
                                }}
                                title="Delete campaign"
                                className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Workspace Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspace-settings-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="workspace-settings-title" className="text-base font-semibold text-slate-900">
                Campaign Workspace Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="default-daily-limit"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Default Daily Send Limit per Campaign
                </label>
                <input
                  id="default-daily-limit"
                  type="number"
                  min={5}
                  max={1000}
                  value={draftLimit}
                  onChange={(e) => setDraftLimit(Math.min(1000, Math.max(5, Math.trunc(Number(e.target.value)) || 50)))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Applied automatically when creating new outreach sequences.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateDefaultDailyLimit(draftLimit);
                  setSettingsOpen(false);
                }}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Save Defaults
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
