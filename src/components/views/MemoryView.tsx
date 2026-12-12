import React, { useState } from 'react';
import { 
  Brain, 
  Database, 
  Sparkles, 
  ShieldCheck, 
  Plus, 
  Trash2, 
  Save, 
  Bot,
  Zap,
  Check
} from 'lucide-react';
import { mutateVaultRecord } from '@/lib/db/record-mutation';
import { playCyberSound } from '../../utils/audio';

interface MemoryRule {
  id: string;
  category: 'PREFERENCE' | 'BUSINESS_CONSTRAINT' | 'CLIENT_HISTORY' | 'TACTICAL_HEURISTIC';
  rule: string;
  confidence: number;
  dateAdded: string;
}

const INITIAL_RULES: MemoryRule[] = [];

export const MemoryView: React.FC = () => {
  const [rules, setRules] = useState<MemoryRule[]>(INITIAL_RULES);
  const [saving, setSaving] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newRule, setNewRule] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryRule['category']>('TACTICAL_HEURISTIC');

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/data?collection=memory', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error || 'Memory could not be loaded from the database.');
        if (!Array.isArray(body.records)) throw new Error('Memory database response was invalid.');
        if (!cancelled) {
          setRules(body.records);
          setLoadError(null);
          setHydrated(true);
        }
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Memory could not be loaded.');
      });
    return () => { cancelled = true; };
  }, []);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hydrated || saving || !newRule.trim()) return;

    const item: MemoryRule = {
      id: `mem-${crypto.randomUUID()}`,
      category: newCategory,
      rule: newRule.trim(),
      confidence: 100,
      dateAdded: new Date().toISOString().split('T')[0]
    };

    setSaving(true);
    setLoadError(null);
    try {
      await mutateVaultRecord('memory', { method: 'POST', record: item });
      setRules((current) => [item, ...current]);
      setNewRule('');
      playCyberSound('response');
    } catch {
      setLoadError('Memory was not confirmed saved. Your draft is still here. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!hydrated || saving) return;
    setSaving(true);
    setLoadError(null);
    try {
      await mutateVaultRecord('memory', { method: 'DELETE', id });
      setRules((current) => current.filter((rule) => rule.id !== id));
      playCyberSound('click');
    } catch {
      setLoadError('The deletion was not confirmed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full flex flex-col p-4 sm:p-8 max-w-7xl mx-auto font-sans overflow-y-auto scrollbar-thin space-y-6 bg-white text-zinc-900">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-zinc-100 text-zinc-900 border border-zinc-200">
              <Brain size={18} strokeWidth={1.75} />
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
              Moses Long-Term Memory Engine
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1 font-normal">
            Learned heuristics, client context, operating constraints, and strategic rules
          </p>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-xs text-zinc-800 font-semibold">
          <Database size={13} className="text-zinc-900" />
          <span>{hydrated ? "Supabase Memory" : "Connecting to Memory"}</span>
        </div>
      </div>

      {/* Memory Ingestion Form */}
      <div className="p-5 rounded-2xl bg-white border border-zinc-200 shadow-xs">
        <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider mb-3 flex items-center gap-2">
          <Plus size={14} className="text-zinc-700" />
          Inject New Strategic Memory &bull; Operating Heuristic
        </h3>

        <form onSubmit={handleAddRule} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-1">
              <label className="block text-[10px] text-zinc-400 mb-1 font-semibold uppercase">MEMORY CATEGORY</label>
              <select
                disabled={saving} value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as any)}
                className="w-full p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-400 font-medium"
              >
                <option value="TACTICAL_HEURISTIC">Tactical Heuristic</option>
                <option value="BUSINESS_CONSTRAINT">Business Constraint</option>
                <option value="PREFERENCE">Preference / Tone</option>
                <option value="CLIENT_HISTORY">Client History</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[10px] text-zinc-400 mb-1 font-semibold uppercase">STRATEGIC RULE CONTENT</label>
              <input
                type="text"
                required
                disabled={saving} value={newRule}
                onChange={(e) => setNewRule(e.target.value)}
                placeholder="e.g. Always qualify leads for technical feasibility before discussing retainers..."
                className="w-full p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-400 font-medium"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={!hydrated || saving}
              className="px-5 py-2 rounded-full bg-black disabled:opacity-40 hover:bg-zinc-800 text-white text-xs font-semibold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Save size={13} />
              <span>{saving ? 'Saving…' : 'Commit to Moses Memory'}</span>
            </button>
          </div>
        </form>
      </div>

      {loadError && <div role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700">{loadError}</div>}

      {/* Rules Registry List */}
      <div className="space-y-3">
        <div className="text-xs font-bold text-zinc-900 flex items-center justify-between">
          <span>ACTIVE MEMORY NODES</span>
          <span className="text-[10px] text-zinc-400 font-normal">{rules.length} Rules Active</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {hydrated && rules.length === 0 && <div className="md:col-span-2 p-8 rounded-2xl border border-dashed border-zinc-300 text-center text-xs text-zinc-500">No verified memory records yet. Add an approved rule above.</div>}
          {rules.map((r) => (
            <div
              key={r.id}
              className="p-5 rounded-2xl bg-white border border-zinc-200 hover:border-zinc-300 shadow-xs transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-2.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-bold border border-zinc-200">
                    {r.category.replace('_', ' ')}
                  </span>
                  <span>Confidence: {r.confidence}%</span>
                </div>
                <p className="text-xs text-zinc-800 leading-relaxed font-sans font-medium">
                  "{r.rule}"
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 mt-3 border-t border-zinc-100 text-[10px] text-zinc-400">
                <span>Indexed: {r.dateAdded}</span>
                <button
                  type="button" disabled={saving} onClick={() => handleDelete(r.id)}
                  className="text-zinc-400 hover:text-red-600 transition-colors cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
