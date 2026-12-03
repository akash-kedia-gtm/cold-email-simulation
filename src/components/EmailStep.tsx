import React, {useRef, useState, useEffect} from 'react';
import {
  Zap,
  Plus,
  Check,
  Link2,
  Image as ImageIcon,
  Rocket,
  User,
  Trash2,
  Sparkles,
  Monitor,
  Smartphone,
  Pencil,
  Code2,
  Eye,
  X,
  Send,
} from 'lucide-react';
import type {EmailStep as EmailStepType, EmailVariant, Lead} from '../types/campaign';
import {interpolateTemplate} from '../utils/csv';

interface EmailStepProps {
  steps: EmailStepType[];
  leads: Lead[];
  onUpdateSteps: (steps: EmailStepType[]) => void;
  onSaveDraft: (stepId: string, variant: EmailVariant) => Promise<void>;
  onSaveToast: (message: string) => void;
}

const TEMPLATE_VARIABLES = [
  {token: '{{firstName}}', label: 'First Name'},
  {token: '{{lastName}}', label: 'Last Name'},
  {token: '{{companyName}}', label: 'Company'},
  {token: '{{jobTitle}}', label: 'Job Title'},
  {token: '{{location}}', label: 'Location'},
];

export const EmailStep: React.FC<EmailStepProps> = ({
  steps,
  leads,
  onUpdateSteps,
  onSaveToast,
  onSaveDraft,
}) => {
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [editorMode, setEditorMode] = useState<'visual' | 'code'>('visual');

  const [subjectVarOpen, setSubjectVarOpen] = useState(false);
  const [bodyVarOpen, setBodyVarOpen] = useState(false);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);

  const [linkText, setLinkText] = useState('Book a 10-min call');
  const [linkUrl, setLinkUrl] = useState('https://cal.com/demo');

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [testSent, setTestSent] = useState(false);
  const [selectedPreviewLeadIdx, setSelectedPreviewLeadIdx] = useState(0);

  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const subjectVarRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const currentStep = steps[activeStepIndex] || steps[0];
  const currentVariant =
    currentStep?.variants.find((v) => v.id === currentStep.activeVariantId) ||
    currentStep?.variants[0];

  const pendingSave = useRef(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    variant: EmailVariant; stepId: string; error?: string;
  } | null>(null);

  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const save = async () => {
    if (pendingSave.current) return;
    pendingSave.current = true;
    setSaving(true);
    setNotice(null);
    const target = {stepId: currentStep.id, variant: currentVariant};
    try {
      await onSaveDraft(target.stepId, target.variant);
      setNotice(target);
    } catch (error) {
      setNotice({...target, error: error instanceof Error ? error.message : 'Save failed. Please retry.'});
    } finally {
      pendingSave.current = false;
      setSaving(false);
    }
  };

  useEffect(() => {
    if (activeStepIndex >= steps.length) {
      setActiveStepIndex(Math.max(0, steps.length - 1));
    }
  }, [steps.length, activeStepIndex]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (subjectVarRef.current && !subjectVarRef.current.contains(e.target as Node)) {
        setSubjectVarOpen(false);
      }
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setBodyVarOpen(false);
        setFormatMenuOpen(false);
        setLinkPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const updateCurrentVariant = (patch: Partial<EmailVariant>) => {
    const updated = steps.map((step, idx) => {
      if (idx !== activeStepIndex) return step;
      return {
        ...step,
        variants: step.variants.map((v) =>
          v.id === currentVariant.id ? {...v, ...patch} : v,
        ),
      };
    });
    onUpdateSteps(updated);
  };

  const insertIntoSubject = (token: string) => {
    const input = subjectInputRef.current;
    const current = currentVariant.subject;
    if (!input) {
      updateCurrentVariant({subject: current + token});
      setSubjectVarOpen(false);
      return;
    }
    const start = input.selectionStart ?? current.length;
    const end = input.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    updateCurrentVariant({subject: next});
    setSubjectVarOpen(false);
    setTimeout(() => {
      input.focus();
      input.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  const insertIntoBody = (snippet: string) => {
    const ta = bodyTextareaRef.current;
    const current = currentVariant.body;
    if (!ta) {
      updateCurrentVariant({body: current + snippet});
      return;
    }
    const start = ta.selectionStart ?? current.length;
    const end = ta.selectionEnd ?? current.length;
    const next = current.slice(0, start) + snippet + current.slice(end);
    updateCurrentVariant({body: next});
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(start + snippet.length, start + snippet.length);
    }, 0);
  };

  const wrapSelection = (before: string, after: string) => {
    const ta = bodyTextareaRef.current;
    const current = currentVariant.body;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;
    const selected = current.slice(start, end) || 'highlighted text';
    const next = current.slice(0, start) + before + selected + after + current.slice(end);
    updateCurrentVariant({body: next});
  };

  const handleAddVariant = () => {
    const nextLetter = String.fromCharCode(65 + currentStep.variants.length);
    const newVar: EmailVariant = {
      id: `var_${Date.now()}_${nextLetter.toLowerCase()}`,
      label: nextLetter,
      subject: currentVariant.subject,
      body: currentVariant.body,
    };
    const updated = steps.map((step, idx) =>
      idx === activeStepIndex
        ? {...step, variants: [...step.variants, newVar], activeVariantId: newVar.id}
        : step,
    );
    onUpdateSteps(updated);
  };

  const handleSelectVariant = (variantId: string) => {
    const updated = steps.map((step, idx) =>
      idx === activeStepIndex ? {...step, activeVariantId: variantId} : step,
    );
    onUpdateSteps(updated);
  };

  const handleDeleteVariant = (variantId: string) => {
    if (currentStep.variants.length <= 1) return;
    const remaining = currentStep.variants.filter((v) => v.id !== variantId);
    const nextActive =
      currentStep.activeVariantId === variantId ? remaining[0].id : currentStep.activeVariantId;
    const updated = steps.map((step, idx) =>
      idx === activeStepIndex ? {...step, variants: remaining, activeVariantId: nextActive} : step,
    );
    onUpdateSteps(updated);
  };

  const handleAddFollowUpStep = () => {
    const nextNum = steps.length + 1;
    const varId = `var_${Date.now()}_a`;
    const newStep: EmailStepType = {
      id: `step_${Date.now()}_${nextNum}`,
      stepNumber: nextNum,
      delayDays: 3,
      activeVariantId: varId,
      variants: [
        {
          id: varId,
          label: 'A',
          subject: currentVariant.subject ? `Re: ${currentVariant.subject}` : '',
          body: 'Hi {{firstName}},\n\nWanted to bump this briefly in case it got buried this week.\n\nBest,\nAlex',
        },
      ],
    };
    onUpdateSteps([...steps, newStep]);
    setActiveStepIndex(steps.length);
  };

  const handleDeleteStep = (stepIdx: number) => {
    if (steps.length <= 1) return;
    const filtered = steps
      .filter((_, i) => i !== stepIdx)
      .map((s, i) => ({...s, stepNumber: i + 1}));
    onUpdateSteps(filtered);
    setActiveStepIndex(Math.max(0, stepIdx - 1));
  };

  const previewLead = leads[selectedPreviewLeadIdx] || leads[0];
  const renderedSubject = interpolateTemplate(
    currentVariant.subject || 'Quick question about {{companyName}}',
    previewLead,
  );
  const renderedBody = interpolateTemplate(
    currentVariant.body || 'Hi {{firstName}},\n\nWrite your email copy to preview it here.',
    previewLead,
  );

  return (
    <div className="flex-1 flex flex-col bg-[#f8fafc] relative">
      <main className="flex-1 flex flex-col items-center px-4 sm:px-6 pt-5 sm:pt-7 pb-24">
        {/* Step Switcher (visible when follow-up steps exist) */}
        {steps.length > 1 && (
          <div className="w-full max-w-[1060px] mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {steps.map((step, idx) => (
                <div
                  key={step.id}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    idx === activeStepIndex
                      ? 'bg-blue-50 border-blue-500 text-blue-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveStepIndex(idx)}
                    className="whitespace-nowrap"
                  >
                    Step {step.stepNumber}
                    {idx > 0 ? ` · Wait ${step.delayDays}d` : ''}
                  </button>
                  {idx > 0 && (
                    <button
                      type="button"
                      aria-label={`Remove step ${step.stepNumber}`}
                      onClick={() => handleDeleteStep(idx)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {activeStepIndex > 0 && currentStep && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                <span>Wait</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={currentStep.delayDays}
                  onChange={(e) => {
                    const days = Math.min(60, Math.max(1, Number(e.target.value) || 1));
                    onUpdateSteps(
                      steps.map((s, idx) => (idx === activeStepIndex ? {...s, delayDays: days} : s)),
                    );
                  }}
                  aria-label="Follow-up delay in days"
                  className="w-12 rounded border border-slate-200 px-1.5 py-0.5 text-center text-xs font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
                />
                <span>days after previous step</span>
              </label>
            )}
          </div>
        )}

        <div
          className={`w-full transition-all duration-150 flex flex-col md:flex-row items-stretch md:items-start gap-5 md:gap-6 ${
            previewDevice === 'mobile' ? 'max-w-[660px]' : 'max-w-[1060px]'
          }`}
        >
          {/* Left/Center Column: Subject Line + Email Body Editor + Add Step Button */}
          <section className="flex-1 flex flex-col min-w-0">
            {/* Subject Line Input */}
            <div ref={subjectVarRef} className="relative mb-4">
              <input
                ref={subjectInputRef}
                type="text"
                value={currentVariant.subject}
                onChange={(e) => updateCurrentVariant({subject: e.target.value})}
                placeholder="Subject line"
                aria-label="Subject line"
                className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 pr-11 text-sm text-slate-800 placeholder:text-slate-400 placeholder:font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              <button
                type="button"
                title="Insert variable"
                onClick={() => setSubjectVarOpen((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
              >
                <Zap className="w-4 h-4" />
              </button>

              {subjectVarOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Insert Variable
                  </div>
                  {TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertIntoSubject(v.token)}
                      className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center justify-between"
                    >
                      <span>{v.label}</span>
                      <span className="font-mono text-[11px] text-slate-400">{v.token}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Email Body Editor Box */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col min-h-[260px] sm:min-h-[320px] xl:min-h-[380px] focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500 transition-all overflow-hidden">
              {editorMode === 'code' && (
                <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-mono text-slate-500 flex items-center justify-between">
                  <span>HTML Source Mode</span>
                  <span>
                    {currentVariant.body.trim()
                      ? `${currentVariant.body.trim().split(/\s+/).length} words`
                      : '0 words'}
                  </span>
                </div>
              )}
              <textarea
                ref={bodyTextareaRef}
                value={currentVariant.body}
                onChange={(e) => updateCurrentVariant({body: e.target.value})}
                placeholder={
                  editorMode === 'code'
                    ? '<p>Hi {{firstName}},</p>\n<p>Write your HTML email...</p>'
                    : 'Write your email...'
                }
                aria-label="Email body"
                className={`w-full flex-1 p-5 text-sm text-slate-800 placeholder:text-slate-400 bg-transparent border-none resize-none focus:ring-0 focus:outline-none leading-relaxed editor-scroll ${
                  editorMode === 'code' ? 'font-mono text-[13px]' : ''
                }`}
              />
            </div>

            {/* Centered "+" Button Below Editor */}
            <div className="flex justify-center mt-6">
              <button
                type="button"
                title="Add follow-up step"
                onClick={handleAddFollowUpStep}
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-600 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50/50 transition-all"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </section>

          {/* Right Side Panel: Variants */}
          <aside className="w-full md:w-[210px] shrink-0 flex flex-col gap-3 pt-0.5">
            <button
              type="button"
              onClick={handleAddVariant}
              className="w-full bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium px-4 py-3 rounded-xl shadow-sm flex items-center gap-2.5 transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-slate-500" />
              <span>Add variant</span>
            </button>

            {currentStep.variants.map((variant) => {
              const isActive = variant.id === currentVariant.id;
              return (
                <div key={variant.id} className="relative flex items-center group">
                  {isActive && <div className="hidden md:block w-6 -ml-6 variant-connector" />}
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectVariant(variant.id)}
                    className={`w-full text-sm px-4 py-3.5 rounded-xl shadow-sm flex items-center justify-between transition-all ${
                      isActive
                        ? 'bg-blue-50/70 border-[1.5px] border-blue-500 text-slate-900 font-semibold'
                        : 'bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-medium'
                    }`}
                  >
                    <span className="truncate">Edit variant {variant.label}</span>
                    {isActive ? (
                      <Check className="w-4 h-4 text-blue-600 shrink-0 stroke-[2.5]" />
                    ) : (
                      currentStep.variants.length > 1 && (
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={`Delete variant ${variant.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteVariant(variant.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.stopPropagation();
                              handleDeleteVariant(variant.id);
                            }
                          }}
                          className="text-slate-400 hover:text-rose-600 opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </span>
                      )
                    )}
                  </button>
                </div>
              );
            })}
          </aside>
        </div>
      </main>

      {/* Fixed Bottom Formatting & Action Toolbar */}
      <footer className="fixed bottom-0 inset-x-0 bg-[#f8fafc]/90 backdrop-blur-sm border-t border-slate-200/80 py-3 px-4 sm:px-6 z-20">
        <div
          ref={toolbarRef}
          className="max-w-[1060px] mx-auto flex flex-wrap items-center justify-between gap-3 sm:gap-4 relative"
        >
          <div className="hidden md:block w-[110px]" />

          {/* Center Toolbar */}
          <div
            role="toolbar"
            aria-label="Email formatting and actions"
            className="flex items-center flex-wrap justify-center gap-2 relative"
          >
            {/* Text Formatting (T) */}
            <div className="relative">
              <button
                type="button"
                title="Text formatting"
                onClick={() => {
                  setFormatMenuOpen((v) => !v);
                  setBodyVarOpen(false);
                  setLinkPopoverOpen(false);
                }}
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors font-serif font-semibold text-base"
              >
                T
              </button>
              {formatMenuOpen && (
                <div className="absolute bottom-full mb-2 left-0 w-44 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      wrapSelection('**', '**');
                      setFormatMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 font-semibold"
                  >
                    Bold selection
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      wrapSelection('_', '_');
                      setFormatMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 italic"
                  >
                    Italic selection
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      insertIntoBody('\n• ');
                      setFormatMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    Insert bullet point
                  </button>
                </div>
              )}
            </div>

            {/* Lightning / Variables */}
            <div className="relative">
              <button
                type="button"
                title="Insert variable"
                onClick={() => {
                  setBodyVarOpen((v) => !v);
                  setFormatMenuOpen(false);
                  setLinkPopoverOpen(false);
                }}
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
              >
                <Zap className="w-4 h-4" />
              </button>
              {bodyVarOpen && (
                <div className="absolute bottom-full mb-2 left-0 w-48 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Insert Variable
                  </div>
                  {TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => {
                        insertIntoBody(v.token);
                        setBodyVarOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center justify-between"
                    >
                      <span>{v.label}</span>
                      <span className="font-mono text-[11px] text-slate-400">{v.token}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Link */}
            <div className="relative">
              <button
                type="button"
                title="Insert link"
                onClick={() => {
                  setLinkPopoverOpen((v) => !v);
                  setFormatMenuOpen(false);
                  setBodyVarOpen(false);
                }}
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
              >
                <Link2 className="w-4 h-4" />
              </button>
              {linkPopoverOpen && (
                <div className="absolute bottom-full mb-2 left-0 w-64 rounded-lg border border-slate-200 bg-white shadow-lg p-3 z-30 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">Insert Link</div>
                  <input
                    type="text"
                    value={linkText}
                    onChange={(e) => setLinkText(e.target.value)}
                    placeholder="Link label"
                    className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const snippet =
                        editorMode === 'code'
                          ? `<a href="${linkUrl}">${linkText}</a>`
                          : `${linkText} (${linkUrl})`;
                      insertIntoBody(snippet);
                      setLinkPopoverOpen(false);
                    }}
                    className="w-full rounded-md bg-blue-600 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Insert into Email
                  </button>
                </div>
              )}
            </div>

            {/* Image */}
            <button
              type="button"
              title="Insert image placeholder"
              onClick={() =>
                insertIntoBody(
                  editorMode === 'code'
                    ? '\n<img src="https://example.com/logo.png" alt="Company logo" width="120" />'
                    : '\n[Company Logo]',
                )
              }
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            {/* Rocket / Send Test */}
            <button
              type="button"
              title="Send test email"
              onClick={() => {
                setTestSent(false);
                setTestModalOpen(true);
              }}
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-rose-500 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <Rocket className="w-4 h-4" />
            </button>

            {/* User / Personalize */}
            <button
              type="button"
              title="Personalize with first name"
              onClick={() => insertIntoBody('{{firstName}}')}
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <User className="w-4 h-4" />
            </button>

            {/* Clear Formatting */}
            <button
              type="button"
              title="Clear formatting"
              onClick={() => {
                const stripped = currentVariant.body
                  .replace(/<[^>]+>/g, '')
                  .replace(/\*\*(.*?)\*\*/g, '$1')
                  .replace(/_(.*?)_/g, '$1');
                updateCurrentVariant({body: stripped});
                onSaveToast('Formatting cleared');
              }}
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            <button
              type="button"
              disabled
              aria-label="AI writing assistant"
              title="AI writing assistant available when the backend is connected"
              className="w-9 h-9 border rounded-lg shadow-sm flex items-center justify-center bg-white border-slate-200 text-slate-400"
            >
              <Sparkles className="w-4 h-4" />
            </button>

            {/* Desktop / Mobile Preview Toggle */}
            <div
              role="group"
              aria-label="Device preview"
              className="bg-white border border-slate-200 rounded-lg shadow-sm flex items-center p-0.5"
            >
              <button
                type="button"
                title="Desktop view"
                onClick={() => setPreviewDevice('desktop')}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                  previewDevice === 'desktop'
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Monitor className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Mobile view"
                onClick={() => setPreviewDevice('mobile')}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                  previewDevice === 'mobile'
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Smartphone className="w-4 h-4" />
              </button>
            </div>

            {/* Edit / Code Toggle */}
            <div
              role="group"
              aria-label="Editor mode"
              className="bg-white border border-slate-200 rounded-lg shadow-sm flex items-center p-0.5"
            >
              <button
                type="button"
                title="Visual editor"
                onClick={() => setEditorMode('visual')}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                  editorMode === 'visual'
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="HTML code view"
                onClick={() => setEditorMode('code')}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                  editorMode === 'code'
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Code2 className="w-4 h-4" />
              </button>
            </div>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            {/* Eye / Preview */}
            <button
              type="button"
              title="Preview email"
              onClick={() => setPreviewModalOpen(true)}
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors"
            >
              <Eye className="w-4 h-4" />
            </button>
          </div>

          {/* Right: Prominent Blue Save Button */}
          <div className="relative flex items-center justify-end">
            {notice && notice.stepId === currentStep.id && notice.variant === currentVariant && (
              <div role={notice.error ? 'alert' : 'status'}
                className="absolute bottom-full right-0 mb-4 flex w-max max-w-[85vw] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
                {notice.error ? <span className="text-rose-300">!</span> :
                  <Check className="h-4 w-4 shrink-0 rounded-full border border-emerald-400 text-emerald-400" />}
                <span>{notice.error || 'Campaign email draft saved'}</span>
                <button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}>
                  <X className="h-3.5 w-3.5 text-slate-400" />
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold px-6 py-2.5 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </footer>

      {/* Live Email Preview Modal */}
      {previewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`w-full rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden transition-all ${
              previewDevice === 'mobile' ? 'max-w-sm' : 'max-w-2xl'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-slate-900">Email Preview</span>
                {leads.length > 0 && (
                  <select
                    value={selectedPreviewLeadIdx}
                    onChange={(e) => setSelectedPreviewLeadIdx(Number(e.target.value))}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                  >
                    {leads.slice(0, 15).map((l, idx) => (
                      <option key={l.id} value={idx}>
                        {l.firstName} {l.lastName} ({l.company || 'Lead'})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs text-slate-400">
                  To: {previewLead ? `${previewLead.firstName} <${previewLead.email}>` : 'prospect@company.com'}
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">{renderedSubject}</div>
              </div>
              <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed min-h-[200px]">
                {renderedBody}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send Test Email Modal */}
      {testModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Send Test Email</h2>
              <button
                type="button"
                onClick={() => setTestModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Test Recipient Email
                </label>
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => {
                    setTestRecipient(e.target.value);
                    setTestSent(false);
                  }}
                  placeholder="you@company.com"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800">{renderedSubject}</div>
                <div className="line-clamp-3 whitespace-pre-wrap">{renderedBody}</div>
              </div>
              {testSent && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  Test preview dispatched for {testRecipient || 'your inbox'}.
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setTestModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => setTestSent(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Test</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
