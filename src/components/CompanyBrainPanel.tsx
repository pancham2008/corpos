import React, { useMemo, useState } from 'react';
import { BookOpen, Pencil, Plus, Save, X } from 'lucide-react';
import { COMPANY_BRAIN_CATEGORIES } from '../core/companyBrain.ts';
import type { CompanyBrainCategory, CompanyBrainEntry } from '../core/types.ts';

interface CompanyBrainPanelProps {
  entries: CompanyBrainEntry[];
  busy: boolean;
  emergencyStopped: boolean;
  onSaveEntry: (input: {
    id?: string;
    category: CompanyBrainCategory;
    title: string;
    content: string;
  }) => Promise<CompanyBrainEntry | null>;
  onNotice: (msg: string) => void;
}

const CATEGORY_META: Record<CompanyBrainCategory, { label: string; color: string }> = {
  SERVICE: { label: 'Services', color: 'text-sky-400' },
  PRICING: { label: 'INR Pricing', color: 'text-emerald-400' },
  CASE_STUDY: { label: 'Case Studies', color: 'text-amber-400' },
  RULE: { label: 'SLA Rules', color: 'text-violet-400' },
  TONE: { label: 'Tone Rules', color: 'text-cyan-400' },
};

export const CompanyBrainPanel: React.FC<CompanyBrainPanelProps> = ({
  entries,
  busy,
  emergencyStopped,
  onSaveEntry,
  onNotice,
}) => {
  const [filter, setFilter] = useState<'ALL' | CompanyBrainCategory>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [category, setCategory] = useState<CompanyBrainCategory>('SERVICE');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const filtered = useMemo(() => {
    if (filter === 'ALL') return entries;
    return entries.filter((e) => e.category === filter);
  }, [entries, filter]);

  const startNew = () => {
    setEditingId(null);
    setCategory(filter === 'ALL' ? 'SERVICE' : filter);
    setTitle('');
    setContent('');
    setShowForm(true);
  };

  const startEdit = (entry: CompanyBrainEntry) => {
    setEditingId(entry.id);
    setCategory(entry.category);
    setTitle(entry.title);
    setContent(entry.content);
    setShowForm(true);
  };

  const cancelEdit = () => {
    setShowForm(false);
    setEditingId(null);
    setTitle('');
    setContent('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const saved = await onSaveEntry({
      id: editingId ?? undefined,
      category,
      title: title.trim(),
      content: content.trim(),
    });
    if (saved) {
      onNotice(
        `Harsh (CDO) saved Company Brain [${saved.category}] "${saved.title}" — synced to Meera, Kabir, Rohan & Nikhil.`,
      );
      cancelEdit();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`min-h-[32px] shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
              filter === 'ALL'
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
            }`}
          >
            All ({entries.length})
          </button>
          {COMPANY_BRAIN_CATEGORIES.map((cat) => {
            const count = entries.filter((e) => e.category === cat).length;
            const active = filter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`min-h-[32px] shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  active
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {CATEGORY_META[cat].label} ({count})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={busy || emergencyStopped}
          onClick={startNew}
          data-testid="company-brain-add-btn"
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Rule</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          data-testid="company-brain-form"
          className="space-y-3 rounded-lg border border-sky-500/40 bg-[#090D16] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
              <BookOpen className="h-3.5 w-3.5" />
              <span>
                {editingId ? 'Edit Company Brain Entry' : 'New Company Brain Entry'}
              </span>
            </div>
            <button
              type="button"
              onClick={cancelEdit}
              aria-label="Cancel editing"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label
                htmlFor="brain-category"
                className="block text-[11px] font-medium text-slate-400"
              >
                Category
              </label>
              <select
                id="brain-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as CompanyBrainCategory)}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {COMPANY_BRAIN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label} ({cat})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-8">
              <label
                htmlFor="brain-title"
                className="block text-[11px] font-medium text-slate-400"
              >
                Title
              </label>
              <input
                id="brain-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Starter Dental Clinic Package (INR 15,000)"
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="brain-content"
              className="block text-[11px] font-medium text-slate-400"
            >
              Knowledge Content (DLP-scanned before SQLite write)
            </label>
            <textarea
              id="brain-content"
              required
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Services, INR pricing tiers, verified case study stats, turnaround rules, or tone guidelines..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F1624] p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={cancelEdit}
              className="min-h-[36px] rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="company-brain-save-btn"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save to Brain</span>
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((entry) => (
          <article
            key={entry.id}
            data-testid="company-brain-card"
            className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-3.5"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase tracking-wider ${
                      CATEGORY_META[entry.category]?.color ?? 'text-sky-400'
                    }`}
                  >
                    {entry.category}
                  </span>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-100">
                    {entry.title}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={busy || emergencyStopped}
                  onClick={() => startEdit(entry)}
                  aria-label={`Edit ${entry.title}`}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-[#0F1624] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-sky-500/60 hover:text-white disabled:opacity-50"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit</span>
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {entry.content}
              </p>
            </div>
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/70 pt-2 font-mono text-[10px] text-slate-500">
              <span>{entry.id}</span>
              <span>Updated {entry.updatedAt.slice(0, 10)}</span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
