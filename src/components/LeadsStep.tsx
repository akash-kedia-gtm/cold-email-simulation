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
  Pencil,
  Trash2,
  Download,
  X,
  AlertCircle,
} from 'lucide-react';
import type {Lead, LeadStatus} from '../types/campaign';
import {leadsToCsv} from '../utils/csv';
import {SAMPLE_LEADS} from '../data/sampleLeads';

import {cellValue, displayLabel, encodeLeadCsv, legacyFields, legacyValue, type CsvColumn} from '../utils/uploadedLeads';

function gridValue(row: Lead, key: string) {
  return row.csvValues ? cellValue(row,key) : legacyValue(row,key);
}

interface LeadsStepProps {
  columns: CsvColumn[];
  busy: boolean;
  onImport: (file: File) => Promise<void>;
  leads: Lead[];
  onUpdateLeads: (leads: Lead[]) => void;
}

type SortField = string | null;
type LeadFilter = 'all' | 'verified' | 'interested' | 'unsubscribed' | 'negative';

export const LeadsStep: React.FC<LeadsStepProps> = ({leads, columns, busy, onImport, onUpdateLeads}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const splitMenuRef = useRef<HTMLDivElement>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<LeadFilter>('all');
  const [sortField, setSortField] = useState<SortField>(null);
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
      return columns.some(c => gridValue(l,c.key).toLowerCase().includes(q));
    });

    if (sortField === null) {
      return sortAsc ? list : [...list].reverse();
    }

    return [...list].sort((a, b) => {
      const av = gridValue(a,sortField).toLowerCase();
      const bv = gridValue(b,sortField).toLowerCase();
      const cmp = av.localeCompare(bv);
      return sortAsc ? cmp : -cmp;
    });
  }, [leads, columns, searchQuery, activeFilter, sortField, sortAsc]);

  const pageCount = Math.max(1,Math.ceil(filteredAndSortedLeads.length / 100));
  const page = Math.min(pageIndex,pageCount-1);
  const pageRows = filteredAndSortedLeads.slice(page * 100, (page + 1) * 100);
  useEffect(() => { setPageIndex(0); }, [searchQuery, activeFilter, sortField, sortAsc]);

  const handleFiles = async (file?: File) => {
    if (!file) return;
    setUploadError(null);
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setUploadError('Please choose a CSV file.');
      return;
    }
    await onImport(file);
  };

  const handleLoadSampleLeads = () =>
    handleFiles(new File([leadsToCsv(SAMPLE_LEADS)], 'sample-leads.csv', {type: 'text/csv'}));

  const handleDownloadCsv = () => {
    const csv = encodeLeadCsv(columns,leads);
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
    void handleFiles(new File([leadsToCsv([created])], 'manual-lead.csv', {type:'text/csv'}));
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
        void handleFiles(file);
        e.target.value = '';
      }}
    />
  );

  // Processing state
  if (busy) {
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
            <p className="text-sm text-slate-500 mt-2 max-w-sm">Saving or fetching campaign leads…</p>
          </div>
        </section>
      </main>
    );
  }

  // Empty Upload Dropzone State
  if (leads.length === 0 && columns.length === 0) {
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
              void handleFiles(file);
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
              Your CSV headers become the table columns. Supported format:{' '}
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

        {uploadError && <p role="alert" className="text-sm text-rose-700">{uploadError}</p>}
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
                sortField !== null
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
            {sortMenuOpen && (
              <div className="absolute left-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                {[{id:null,label:'Import order'}, ...columns.map(c => ({id:c.key,label:displayLabel(c)}))].map((opt) => (
                  <button
                    key={JSON.stringify(opt.id)}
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
            disabled
            title="Available when the backend is connected"
            className="flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-sm font-medium px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 text-slate-700" />
            <span>AI Enrichment</span>
          </button>

          <div ref={splitMenuRef} className="relative inline-flex rounded-lg shadow-sm">
            <button
              type="button"
              disabled
              title="Available when the backend is connected"
              className="flex items-center gap-1.5 bg-[#007bff] hover:bg-blue-600 disabled:opacity-70 text-white text-sm font-medium px-3.5 py-2 rounded-l-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add more like these</span>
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
                {columns.map(col => (
                  <th key={col.key} scope="col" className="px-4 py-3 border-r border-slate-200 min-w-[145px]">
                    <button type="button" onClick={() => toggleHeaderSort(col.key)}
                      className="w-full flex items-center justify-between gap-2 text-left hover:text-slate-800">
                      <span className="normal-case">{displayLabel(col)}</span>{renderSortIcon(col.key)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-800">
              {filteredAndSortedLeads.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + 1} className="px-6 py-12 text-center text-sm text-slate-500">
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
                pageRows.map((lead, idx) => {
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
                            {page * 100 + idx + 1}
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
                      {columns.map(col => (
                        <td key={col.key} className="px-4 py-3 border-r border-slate-200 max-w-[280px] truncate"
                          title={gridValue(lead,col.key)}>{gridValue(lead,col.key)}</td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {pageCount > 1 && <nav aria-label="Lead table pages" className="flex justify-end items-center gap-4 p-3 border-t text-sm">
          <button type="button" disabled={!page} onClick={() => setPageIndex(page-1)}>Previous</button>
          <span>Page {page+1} of {pageCount}</span>
          <button type="button" disabled={page+1 >= pageCount} onClick={() => setPageIndex(page+1)}>Next</button>
        </nav>}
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
              <div className="max-h-[50vh] overflow-auto grid grid-cols-2 gap-3">
                {columns.map(col => (
                  <label key={col.key} className="text-xs font-semibold text-slate-500">
                    {displayLabel(col)}
                    <input value={gridValue(editingLead,col.key)} onChange={e => {
                      if (editingLead.csvValues) {
                        setEditingLead({...editingLead,csvValues:{...editingLead.csvValues,[col.key]:e.target.value}});
                      } else {
                        const field = (Object.keys(legacyFields) as (keyof typeof legacyFields)[])
                          .find(f => legacyFields[f] === col.key);
                        if (field) setEditingLead({...editingLead,[field]:e.target.value});
                      }
                    }} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  </label>
                ))}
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
