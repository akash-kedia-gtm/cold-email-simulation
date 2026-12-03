import React, {useMemo, useRef, useState, useEffect} from 'react';
import {
  Upload,
  Plus,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  Users,
  ThumbsUp,
  HeartOff,
  Frown,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  User,
  Briefcase,
  Building2,
  MapPin,
  Pencil,
  Trash2,
  Download,
  X,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type {Lead, LeadStatus} from '../types/campaign';
import {parseLeadsCsv, leadsToCsv} from '../utils/csv';
import {SAMPLE_LEADS} from '../data/sampleLeads';

interface LeadsStepProps {
  leads: Lead[];
  onUpdateLeads: (leads: Lead[]) => void;
}

type SortField = 'order' | 'firstName' | 'lastName' | 'jobTitle' | 'company' | 'location';
type LeadFilter = 'all' | 'verified' | 'interested' | 'unsubscribed' | 'negative';

export const LeadsStep: React.FC<LeadsStepProps> = ({leads, onUpdateLeads}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const splitMenuRef = useRef<HTMLDivElement>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMessage, setProcessingMessage] = useState(
    'We are validating emails and importing your CSV. This will only take a moment.',
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<LeadFilter>('all');
  const [sortField, setSortField] = useState<SortField>('order');
  const [sortAsc, setSortAsc] = useState(true);

  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [splitMenuOpen, setSplitMenuOpen] = useState(false);

  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState({
    firstName: '',
    lastName: '',
    email: '',
    jobTitle: '',
    company: '',
    location: '',
  });

  const [isEnriching, setIsEnriching] = useState(false);
  const [isGeneratingLookalikes, setIsGeneratingLookalikes] = useState(false);
  const [actionNotice, setActionNotice] = useState<{type: 'success' | 'error'; text: string} | null>(
    null,
  );

  useEffect(() => {
    setSelectedLeadIds((prev) => prev.filter((id) => leads.some((l) => l.id === id)));
  }, [leads]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (splitMenuRef.current && !splitMenuRef.current.contains(e.target as Node)) {
        setSplitMenuOpen(false);
      }
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const stats = useMemo(() => {
    return {
      total: leads.length,
      interested: leads.filter((l) => l.status === 'interested').length,
      unsubscribed: leads.filter((l) => l.status === 'unsubscribed').length,
      negative: leads.filter((l) => l.status === 'negative').length,
      verified: leads.filter((l) => l.verified).length,
    };
  }, [leads]);

  const filteredAndSortedLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = leads.filter((l) => {
      if (activeFilter === 'verified' && !l.verified) return false;
      if (activeFilter === 'interested' && l.status !== 'interested') return false;
      if (activeFilter === 'unsubscribed' && l.status !== 'unsubscribed') return false;
      if (activeFilter === 'negative' && l.status !== 'negative') return false;

      if (!q) return true;
      return (
        l.firstName.toLowerCase().includes(q) ||
        l.lastName.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.jobTitle.toLowerCase().includes(q) ||
        l.company.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q)
      );
    });

    if (sortField === 'order') {
      return sortAsc ? list : [...list].reverse();
    }

    return [...list].sort((a, b) => {
      const av = (a[sortField] || '').toLowerCase();
      const bv = (b[sortField] || '').toLowerCase();
      const cmp = av.localeCompare(bv);
      return sortAsc ? cmp : -cmp;
    });
  }, [leads, searchQuery, activeFilter, sortField, sortAsc]);

  const handleFiles = async (file: File | undefined, append = false) => {
    if (!file) return;
    setUploadError(null);
    setActionNotice(null);

    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setUploadError('Please upload a valid .csv file.');
      return;
    }

    const text = await file.text();
    const result = parseLeadsCsv(text);
    if (result.error) {
      setUploadError(result.error);
      return;
    }

    setProcessingMessage('We are validating emails and importing your CSV. This will only take a moment.');
    setIsProcessing(true);

    setTimeout(() => {
      const nextLeads = append ? [...leads, ...result.leads] : result.leads;
      onUpdateLeads(nextLeads);
      setIsProcessing(false);
      setActionNotice({
        type: 'success',
        text: `Imported ${result.leads.length} ${result.leads.length === 1 ? 'lead' : 'leads'} from ${file.name}.`,
      });
    }, 950);
  };

  const handleLoadSampleLeads = () => {
    setUploadError(null);
    setActionNotice(null);
    setProcessingMessage('Loading 29 sample B2B revenue operations leads...');
    setIsProcessing(true);

    setTimeout(() => {
      onUpdateLeads(SAMPLE_LEADS.map((l) => ({...l, id: `${l.id}_${Date.now()}`})));
      setIsProcessing(false);
    }, 850);
  };

  const handleEnrichLeads = async () => {
    if (isEnriching || leads.length === 0) return;
    setIsEnriching(true);
    setActionNotice(null);

    const targetLeads =
      selectedLeadIds.length > 0
        ? leads.filter((l) => selectedLeadIds.includes(l.id))
        : leads;

    try {
      const res = await fetch('/api/leads/enrich', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({leads: targetLeads}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to enrich leads.');
      }

      const enrichMap = new Map<
        string,
        {verified: boolean; personaSegment: string; painPoint: string}
      >();
      (data.enrichments || []).forEach(
        (item: {id: string; verified: boolean; personaSegment: string; painPoint: string}) => {
          enrichMap.set(item.id, item);
        },
      );

      const updated = leads.map((lead) => {
        const enriched = enrichMap.get(lead.id);
        if (!enriched) return lead;
        return {
          ...lead,
          verified: enriched.verified,
          personaSegment: enriched.personaSegment,
          painPoint: enriched.painPoint,
        };
      });

      onUpdateLeads(updated);
      setActionNotice({
        type: 'success',
        text: `AI Enrichment completed for ${enrichMap.size} ${enrichMap.size === 1 ? 'lead' : 'leads'}.`,
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to enrich leads.',
      });
    } finally {
      setIsEnriching(false);
    }
  };

  const handleAddLookalikes = async () => {
    if (isGeneratingLookalikes || leads.length === 0) return;
    setIsGeneratingLookalikes(true);
    setActionNotice(null);

    try {
      const res = await fetch('/api/leads/lookalikes', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({sampleLeads: leads.slice(0, 6), count: 5}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to find lookalike leads.');
      }

      const newLeads: Lead[] = (data.leads || []).map(
        (
          l: {
            firstName: string;
            lastName: string;
            email: string;
            jobTitle: string;
            company: string;
            location: string;
          },
          i: number,
        ) => ({
          id: `lookalike_${Date.now()}_${i}`,
          firstName: l.firstName,
          lastName: l.lastName,
          email: l.email,
          jobTitle: l.jobTitle,
          company: l.company,
          location: l.location,
          status: 'default',
          verified: true,
        }),
      );

      onUpdateLeads([...leads, ...newLeads]);
      setActionNotice({
        type: 'success',
        text: `Added ${newLeads.length} lookalike leads matching your prospect profile.`,
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate lookalike leads.',
      });
    } finally {
      setIsGeneratingLookalikes(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = leadsToCsv(leads);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'campaign_leads.csv';
    link.click();
    URL.revokeObjectURL(url);
    setSplitMenuOpen(false);
  };

  const toggleHeaderSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const renderSortIcon = (field: SortField) => (
    <ChevronDown
      className={`w-3.5 h-3.5 transition-transform ${
        sortField === field
          ? `text-blue-600 ${sortAsc ? '' : 'rotate-180'}`
          : 'text-slate-400'
      }`}
    />
  );

  const allSelected =
    filteredAndSortedLeads.length > 0 &&
    filteredAndSortedLeads.every((l) => selectedLeadIds.includes(l.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(filteredAndSortedLeads.map((l) => l.id));
    }
  };

  const toggleSelectLead = (id: string) => {
    setSelectedLeadIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAddManualLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualDraft.email.trim()) return;
    const created: Lead = {
      id: `manual_${Date.now()}`,
      firstName: manualDraft.firstName.trim() || 'Prospect',
      lastName: manualDraft.lastName.trim(),
      email: manualDraft.email.trim(),
      jobTitle: manualDraft.jobTitle.trim(),
      company: manualDraft.company.trim(),
      location: manualDraft.location.trim(),
      status: 'default',
      verified: false,
    };
    onUpdateLeads([...leads, created]);
    setManualDraft({
      firstName: '',
      lastName: '',
      email: '',
      jobTitle: '',
      company: '',
      location: '',
    });
    setManualModalOpen(false);
  };

  // Hidden file input shared across upload & table states
  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".csv,text/csv"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        void handleFiles(file, leads.length > 0);
        e.target.value = '';
      }}
    />
  );

  // Processing state
  if (isProcessing) {
    return (
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center bg-slate-50">
        {hiddenInput}
        <section
          aria-labelledby="leads-processing-heading"
          className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8"
        >
          <div className="py-16 flex flex-col items-center justify-center text-center">
            <div
              role="status"
              aria-label="Loading"
              className="w-12 h-12 rounded-full border-4 border-blue-100 border-t-blue-600 animate-spin mb-5"
            />
            <h2 id="leads-processing-heading" className="text-lg font-semibold text-slate-900">
              Processing your leads...
            </h2>
            <p className="text-sm text-slate-500 mt-2 max-w-sm">{processingMessage}</p>
          </div>
        </section>
      </main>
    );
  }

  // Empty Upload Dropzone State
  if (leads.length === 0) {
    return (
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center bg-slate-50">
        {hiddenInput}
        <section
          aria-labelledby="leads-import-heading"
          className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8"
        >
          <div className="mb-6">
            <h2 id="leads-import-heading" className="text-lg font-semibold text-slate-900">
              Import Leads
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Upload a CSV file containing your prospects to get started with this campaign.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              void handleFiles(file, false);
            }}
            className={`rounded-xl border-2 border-dashed transition-colors px-6 py-14 flex flex-col items-center justify-center text-center ${
              isDragging
                ? 'border-blue-600 bg-blue-100/70'
                : 'border-blue-500/40 bg-blue-50/60 hover:bg-blue-50'
            }`}
          >
            <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-sm mb-4">
              <Upload className="w-6 h-6" />
            </div>

            <h3 className="text-base font-semibold text-slate-900">
              Drag and drop your CSV file here
            </h3>
            <p className="text-sm text-slate-500 mt-1 mb-6 max-w-sm">
              Make sure your file includes an email column. Supported format:{' '}
              <span className="font-medium text-slate-700">.csv</span>
            </p>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 mr-2" />
              Upload CSV
            </button>

            {uploadError && (
              <div className="mt-4 inline-flex items-center gap-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-500">
            <button
              type="button"
              onClick={handleLoadSampleLeads}
              className="font-medium text-blue-600 hover:text-blue-700 hover:underline"
            >
              Load 29 sample B2B leads
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              Add a lead manually
            </button>
          </div>
        </section>

        {manualModalOpen && (
          <ManualLeadModal
            draft={manualDraft}
            onChange={setManualDraft}
            onClose={() => setManualModalOpen(false)}
            onSubmit={handleAddManualLead}
          />
        )}
      </main>
    );
  }

  // Populated Leads Table State
  return (
    <div className="flex-1 w-full bg-[#fcfcfd]">
      <main className="px-4 sm:px-6 py-4 sm:py-5 max-w-[1600px] w-full mx-auto flex flex-col gap-4">
        {hiddenInput}

        {/* Leads Toolbar */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            {/* Search Input */}
            <div className="relative w-full sm:w-64 lg:w-72">
            <span className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search leads..."
              aria-label="Search leads"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          {/* Filter Button */}
          <div ref={filterMenuRef} className="relative">
            <button
              type="button"
              title="Filter leads"
              onClick={() => setFilterMenuOpen((v) => !v)}
              className={`p-2.5 border rounded-lg transition-colors ${
                activeFilter !== 'all'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            {filterMenuOpen && (
              <div className="absolute left-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                {(
                  [
                    {id: 'all', label: 'All leads'},
                    {id: 'verified', label: 'Verified only'},
                    {id: 'interested', label: 'Interested'},
                    {id: 'unsubscribed', label: 'Unsubscribed'},
                    {id: 'negative', label: 'Negative'},
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setActiveFilter(opt.id);
                      setFilterMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2 text-left text-sm hover:bg-slate-50 flex items-center justify-between ${
                      activeFilter === opt.id ? 'font-semibold text-blue-600' : 'text-slate-700'
                    }`}
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sort Button */}
          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              title="Sort leads"
              onClick={() => setSortMenuOpen((v) => !v)}
              className={`p-2.5 border rounded-lg transition-colors ${
                sortField !== 'order'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
            {sortMenuOpen && (
              <div className="absolute left-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                {(
                  [
                    {id: 'order', label: 'Import order'},
                    {id: 'firstName', label: 'First name'},
                    {id: 'lastName', label: 'Last name'},
                    {id: 'jobTitle', label: 'Job title'},
                    {id: 'company', label: 'Company'},
                    {id: 'location', label: 'Location'},
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      toggleHeaderSort(opt.id);
                      setSortMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2 text-left text-sm hover:bg-slate-50 flex items-center justify-between ${
                      sortField === opt.id ? 'font-semibold text-blue-600' : 'text-slate-700'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {sortField === opt.id && (
                      <span className="text-xs text-slate-400">{sortAsc ? 'A–Z' : 'Z–A'}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Segmented Stats Summary Bar */}
          <div className="flex items-center bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-800 divide-x divide-slate-200 tabular-nums">
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              title="Total leads"
              className={`flex items-center gap-1.5 pr-3 hover:text-blue-600 transition-colors ${
                activeFilter === 'all' ? 'text-slate-900' : 'text-slate-600'
              }`}
            >
              <Users className="w-4 h-4 text-slate-500" />
              <span>{stats.total}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter(activeFilter === 'interested' ? 'all' : 'interested')}
              title="Interested leads"
              className={`flex items-center gap-1.5 px-3 hover:text-blue-600 transition-colors ${
                activeFilter === 'interested' ? 'text-blue-600 font-semibold' : ''
              }`}
            >
              <ThumbsUp className="w-4 h-4 text-slate-500" />
              <span>{stats.interested}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveFilter(activeFilter === 'unsubscribed' ? 'all' : 'unsubscribed')
              }
              title="Unsubscribed leads"
              className={`flex items-center gap-1.5 px-3 hover:text-blue-600 transition-colors ${
                activeFilter === 'unsubscribed' ? 'text-blue-600 font-semibold' : ''
              }`}
            >
              <HeartOff className="w-4 h-4 text-slate-500" />
              <span>{stats.unsubscribed}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter(activeFilter === 'negative' ? 'all' : 'negative')}
              title="Negative leads"
              className={`flex items-center gap-1.5 px-3 hover:text-blue-600 transition-colors ${
                activeFilter === 'negative' ? 'text-blue-600 font-semibold' : ''
              }`}
            >
              <Frown className="w-4 h-4 text-slate-500" />
              <span>{stats.negative}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter(activeFilter === 'verified' ? 'all' : 'verified')}
              title="Verified leads"
              className={`flex items-center gap-1.5 pl-3 hover:text-blue-600 transition-colors ${
                activeFilter === 'verified' ? 'text-blue-600 font-semibold' : ''
              }`}
            >
              <CheckCircle2 className="w-4 h-4 text-slate-500" />
              <span>{stats.verified}</span>
            </button>
          </div>
        </div>

        {/* Right Actions: AI Enrichment & Add more like these */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={isEnriching}
            onClick={handleEnrichLeads}
            className="flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-sm font-medium px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isEnriching ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            ) : (
              <Sparkles className="w-4 h-4 text-slate-700" />
            )}
            <span>{isEnriching ? 'Enriching...' : 'AI Enrichment'}</span>
          </button>

          <div ref={splitMenuRef} className="relative inline-flex rounded-lg shadow-sm">
            <button
              type="button"
              disabled={isGeneratingLookalikes}
              onClick={handleAddLookalikes}
              className="flex items-center gap-1.5 bg-[#007bff] hover:bg-blue-600 disabled:opacity-70 text-white text-sm font-medium px-3.5 py-2 rounded-l-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isGeneratingLookalikes ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>{isGeneratingLookalikes ? 'Finding leads...' : 'Add more like these'}</span>
            </button>
            <button
              type="button"
              aria-label="More lead actions"
              onClick={() => setSplitMenuOpen((v) => !v)}
              className="bg-[#007bff] hover:bg-blue-600 text-white px-2.5 py-2 border-l border-blue-400/50 rounded-r-lg transition-colors"
            >
              <ChevronDown className="w-4 h-4" />
            </button>

            {splitMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-52 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setSplitMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span>Import CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMenuOpen(false);
                    setManualModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Plus className="w-4 h-4 text-slate-400" />
                  <span>Add lead manually</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Download className="w-4 h-4 text-slate-400" />
                  <span>Export CSV</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    setSplitMenuOpen(false);
                    setSelectedLeadIds([]);
                    onUpdateLeads([]);
                  }}
                  className="w-full px-3.5 py-2 text-left text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear all leads</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Action feedback or bulk selection bar */}
      {actionNotice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            actionNotice.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-blue-200 bg-blue-50/70 text-slate-800'
          }`}
        >
          <span>{actionNotice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {selectedLeadIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-2 text-sm">
          <span className="font-medium text-slate-800 tabular-nums">
            {selectedLeadIds.length} {selectedLeadIds.length === 1 ? 'lead' : 'leads'} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onUpdateLeads(
                  leads.map((l) =>
                    selectedLeadIds.includes(l.id) ? {...l, status: 'interested'} : l,
                  ),
                );
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Mark Interested
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateLeads(
                  leads.map((l) => (selectedLeadIds.includes(l.id) ? {...l, verified: true} : l)),
                );
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Mark Verified
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateLeads(leads.filter((l) => !selectedLeadIds.includes(l.id)));
                setSelectedLeadIds([]);
              }}
              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {/* Leads Data Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex-1 flex flex-col">
        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-white text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                <th className="w-16 sm:w-20 px-3 sm:px-4 py-3 border-r border-slate-200">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all leads"
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                </th>
                <th className="px-3 sm:px-4 py-3 border-r border-slate-200 min-w-[110px] lg:min-w-[145px]">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('firstName')}
                    className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>FIRST NAME</span>
                    </div>
                    {renderSortIcon('firstName')}
                  </button>
                </th>
                <th className="px-3 sm:px-4 py-3 border-r border-slate-200 min-w-[110px] lg:min-w-[140px]">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('lastName')}
                    className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>LAST NAME</span>
                    </div>
                    {renderSortIcon('lastName')}
                  </button>
                </th>
                <th className="px-3 sm:px-4 py-3 border-r border-slate-200 min-w-[160px] lg:min-w-[200px]">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('jobTitle')}
                    className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                      <span>JOB TITLE</span>
                    </div>
                    {renderSortIcon('jobTitle')}
                  </button>
                </th>
                <th className="px-3 sm:px-4 py-3 border-r border-slate-200 min-w-[130px] lg:min-w-[170px]">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('company')}
                    className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>COMPANY</span>
                    </div>
                    {renderSortIcon('company')}
                  </button>
                </th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:min-w-[180px]">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('location')}
                    className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>LOCATION</span>
                    </div>
                    {renderSortIcon('location')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-800">
              {filteredAndSortedLeads.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                    <div>No leads match your current search or filter.</div>
                    {(searchQuery.trim() || activeFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setActiveFilter('all');
                        }}
                        className="mt-3 inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Clear search &amp; filter
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAndSortedLeads.map((lead, idx) => {
                  const isSelected = selectedLeadIds.includes(lead.id);
                  return (
                    <tr
                      key={lead.id}
                      className={`group transition-colors ${
                        isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3 border-r border-slate-200 text-slate-600 tabular-nums">
                        <div className="flex items-center gap-2 min-h-[20px]">
                          <span
                            className={`${
                              isSelected ? 'hidden' : 'group-hover:hidden'
                            } inline-block w-5`}
                          >
                            {idx + 1}
                          </span>
                          <div
                            className={`${
                              isSelected ? 'flex' : 'hidden group-hover:flex'
                            } items-center gap-2`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectLead(lead.id)}
                              aria-label={`Select ${lead.firstName} ${lead.lastName}`}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <button
                              type="button"
                              title="Edit lead"
                              onClick={() => setEditingLead({...lead})}
                              className="text-slate-500 hover:text-slate-900"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 border-r border-slate-200">
                        <div className="flex items-center gap-1.5">
                          <span>{lead.firstName}</span>
                          {lead.verified && (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                              aria-label="Verified"
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 border-r border-slate-200">{lead.lastName}</td>
                      <td
                        className="px-4 py-3 border-r border-slate-200 truncate max-w-[240px]"
                        title={lead.jobTitle}
                      >
                        {lead.jobTitle || '—'}
                      </td>
                      <td
                        className="px-4 py-3 border-r border-slate-200 truncate max-w-[200px]"
                        title={lead.company}
                      >
                        {lead.company || '—'}
                      </td>
                      <td
                        className="px-4 py-3 truncate max-w-[220px]"
                        title={lead.location}
                      >
                        {lead.location || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Lead Modal */}
      {editingLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Lead Details</h2>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={editingLead.firstName}
                    onChange={(e) => setEditingLead({...editingLead, firstName: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={editingLead.lastName}
                    onChange={(e) => setEditingLead({...editingLead, lastName: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={editingLead.email}
                  onChange={(e) => setEditingLead({...editingLead, email: e.target.value})}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Job Title
                  </label>
                  <input
                    type="text"
                    value={editingLead.jobTitle}
                    onChange={(e) => setEditingLead({...editingLead, jobTitle: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Company
                  </label>
                  <input
                    type="text"
                    value={editingLead.company}
                    onChange={(e) => setEditingLead({...editingLead, company: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={editingLead.location}
                    onChange={(e) => setEditingLead({...editingLead, location: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Lead Status
                  </label>
                  <select
                    value={editingLead.status}
                    onChange={(e) =>
                      setEditingLead({...editingLead, status: e.target.value as LeadStatus})
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
                  >
                    <option value="default">Default</option>
                    <option value="interested">Interested</option>
                    <option value="unsubscribed">Unsubscribed</option>
                    <option value="negative">Negative</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingLead.verified}
                  onChange={(e) => setEditingLead({...editingLead, verified: e.target.checked})}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                <span>Email verified for outreach</span>
              </label>

              {(editingLead.personaSegment || editingLead.painPoint) && (
                <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-xs text-slate-700 space-y-1">
                  {editingLead.personaSegment && (
                    <div>
                      <span className="font-semibold text-slate-900">Persona Segment:</span>{' '}
                      {editingLead.personaSegment}
                    </div>
                  )}
                  {editingLead.painPoint && (
                    <div>
                      <span className="font-semibold text-slate-900">Likely Pain Point:</span>{' '}
                      {editingLead.painPoint}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => {
                  onUpdateLeads(leads.filter((l) => l.id !== editingLead.id));
                  setEditingLead(null);
                }}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700"
              >
                Delete lead
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateLeads(leads.map((l) => (l.id === editingLead.id ? editingLead : l)));
                    setEditingLead(null);
                  }}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {manualModalOpen && (
        <ManualLeadModal
          draft={manualDraft}
          onChange={setManualDraft}
          onClose={() => setManualModalOpen(false)}
          onSubmit={handleAddManualLead}
        />
      )}
      </main>
    </div>
  );
};

interface ManualLeadModalProps {
  draft: {
    firstName: string;
    lastName: string;
    email: string;
    jobTitle: string;
    company: string;
    location: string;
  };
  onChange: React.Dispatch<
    React.SetStateAction<{
      firstName: string;
      lastName: string;
      email: string;
      jobTitle: string;
      company: string;
      location: string;
    }>
  >;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

const ManualLeadModal: React.FC<ManualLeadModalProps> = ({draft, onChange, onClose, onSubmit}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Add Lead Manually</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                First Name
              </label>
              <input
                type="text"
                required
                value={draft.firstName}
                onChange={(e) => onChange({...draft, firstName: e.target.value})}
                placeholder="Kasib"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Last Name
              </label>
              <input
                type="text"
                value={draft.lastName}
                onChange={(e) => onChange({...draft, lastName: e.target.value})}
                placeholder="Khan"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              value={draft.email}
              onChange={(e) => onChange({...draft, email: e.target.value})}
              placeholder="kasib@company.com"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Job Title
              </label>
              <input
                type="text"
                value={draft.jobTitle}
                onChange={(e) => onChange({...draft, jobTitle: e.target.value})}
                placeholder="Head of Sales Ops"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Company
              </label>
              <input
                type="text"
                value={draft.company}
                onChange={(e) => onChange({...draft, company: e.target.value})}
                placeholder="Acme Corp"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Location
            </label>
            <input
              type="text"
              value={draft.location}
              onChange={(e) => onChange({...draft, location: e.target.value})}
              placeholder="Bengaluru, Karnataka"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Add Lead
          </button>
        </div>
      </form>
    </div>
  );
};
