import React, { useState } from 'react';
import { Archive, BookOpen, Brain, Search, Tag, Plus, Check, Copy, Pencil, ArchiveRestore } from 'lucide-react';
import { reviseKnowledge, setKnowledgeArchived } from '../../lib/knowledge-document';
import { KnowledgeDoc } from '../../types';
import { mutateVaultRecord } from '@/lib/db/record-mutation';
import { playCyberSound } from '../../utils/audio';

export const KnowledgeView: React.FC = () => {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<KnowledgeDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<KnowledgeDoc['category']>('OPERATIONS');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<KnowledgeDoc | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [notice, setNotice] = useState('');
  const titleInput = React.useRef<HTMLInputElement>(null);
  const archivedCount = docs.filter(doc => doc.archivedAt).length;

  const resetForm = () => {
    setEditing(null); setNewTitle(''); setNewContent(''); setNewCategory('OPERATIONS');
  };

  const startEdit = (doc: KnowledgeDoc) => {
    setEditing(doc); setNewTitle(doc.title); setNewContent(doc.content); setNewCategory(doc.category);
    setNotice(''); setLoadError(null); titleInput.current?.focus();
  };

  const categories = ['ALL', 'BRAND', 'PRICING', 'SCRIPTS', 'OPERATIONS', 'DECISIONS', 'CLIENT_HISTORY'];

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/data?collection=knowledge', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error || 'Knowledge could not be loaded from the database.');
        if (!Array.isArray(body.records)) throw new Error('Knowledge database response was invalid.');
        if (!cancelled) {
          setDocs(body.records);
          setSelectedDoc(body.records.find((doc: KnowledgeDoc) => !doc.archivedAt) || null);
          setLoadError(null);
          setHydrated(true);
        }
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Knowledge could not be loaded.');
      });
    return () => { cancelled = true; };
  }, []);

  const handleAddDoc = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!hydrated || saving || !newTitle.trim() || !newContent.trim()) return;
    const doc: KnowledgeDoc = editing ? reviseKnowledge(editing, { title: newTitle, content: newContent, category: newCategory }) : {
      id: 'knowledge-' + crypto.randomUUID(),
      title: newTitle.trim(),
      category: newCategory,
      content: newContent.trim(),
      tags: [],
      lastUpdated: new Date().toISOString().slice(0, 10)
    };
    setSaving(true);
    setNotice('');
    setLoadError(null);
    try {
      await mutateVaultRecord('knowledge', { method: 'POST', record: doc });
      setDocs(current => editing ? current.map(item => item.id === doc.id ? doc : item) : [doc, ...current]);
      setSelectedDoc(doc);
      setShowArchived(Boolean(doc.archivedAt));
      setSearchQuery('');
      setSelectedCategory('ALL');
      setNotice(editing ? 'Document changes saved.' : 'Document added.');
      resetForm();
      playCyberSound('response');
    } catch {
      setLoadError('Knowledge was not confirmed saved. Your draft is still here. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (doc: KnowledgeDoc) => {
    if (!hydrated || saving || editing) return;
    setSaving(true); setLoadError(null); setNotice('');
    const changed = setKnowledgeArchived(doc, !doc.archivedAt);
    try {
      await mutateVaultRecord('knowledge', { method: 'POST', record: changed });
      setDocs(current => current.map(item => item.id === changed.id ? changed : item));
      setSelectedDoc(current => current?.id === changed.id ? null : current);
      setNotice(changed.archivedAt ? 'Document archived. Command will not use it.' : 'Document restored to active Knowledge.');
    } catch {
      setLoadError('The archive change was not confirmed. Please try again.');
    } finally { setSaving(false); }
  };

  const safeDocs = docs || [];
  const filteredDocs = safeDocs.filter((doc) => {
    if (Boolean(doc.archivedAt) !== showArchived) return false;
    const matchesCat = selectedCategory === 'ALL' || doc.category === selectedCategory;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (doc.title || '').toLowerCase().includes(q) ||
      (doc.content || '').toLowerCase().includes(q) ||
      (doc.tags || []).some(t => (t || '').toLowerCase().includes(q));
    return matchesCat && matchesSearch;
  });

  const displayedDoc = filteredDocs.find(doc => doc.id === selectedDoc?.id) || filteredDocs[0] || null;

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      playCyberSound('click');
      setTimeout(() => setCopied(false), 2000);
    } catch { setLoadError('Copy failed. You can select and copy the text manually.'); }
  };

  return (
    <div className="h-full flex flex-col p-4 sm:p-8 max-w-7xl mx-auto font-sans overflow-y-auto scrollbar-thin space-y-6 bg-white text-zinc-900">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-zinc-100 text-zinc-900 border border-zinc-200">
              <BookOpen size={18} strokeWidth={1.75} />
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
              Knowledge &amp; Memory Vault
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1 font-normal">
            Verified business knowledge and approved operating documentation
          </p>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-xs text-zinc-800 font-semibold">
          <Brain size={14} className="text-zinc-900" />
          <span>{hydrated ? `${docs.length - archivedCount} active · ${archivedCount} archived` : loadError ? "Could not load documents" : "Loading documents…"}</span>
        </div>
      </div>

      {notice && <p role="status" className="text-sm text-zinc-700">{notice}</p>}
      {loadError && <div role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700">{loadError}</div>}

      <form onSubmit={handleAddDoc} className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-2xl border border-zinc-200 bg-white">
        <input ref={titleInput} aria-label="Document title" maxLength={200} disabled={saving} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required placeholder="Document title" className="sm:col-span-2 p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900" />
        <select aria-label="Document category" disabled={saving} value={newCategory} onChange={(e) => setNewCategory(e.target.value as KnowledgeDoc['category'])} className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900">
          {categories.filter((category) => category !== 'ALL').map((category) => <option key={category} value={category}>{category.replace('_', ' ')}</option>)}
        </select>
        <button type="submit" disabled={!hydrated || saving} className="px-4 py-2 rounded-xl bg-black text-white text-xs font-semibold disabled:opacity-40"><Plus size={13} className="inline mr-1" />{saving ? 'Saving…' : editing ? 'Save changes' : 'Add knowledge'}</button>
        <textarea aria-label="Document content" disabled={saving} value={newContent} onChange={(e) => setNewContent(e.target.value)} required placeholder="Add verified business knowledge, decisions, processes, or approved playbooks..." rows={3} className="sm:col-span-4 p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900" />
        {editing && <button type="button" disabled={saving} onClick={resetForm} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm">Cancel edit</button>}
      </form>

      <div className="flex flex-wrap gap-2 text-sm">
        <button type="button" aria-pressed={!showArchived} onClick={() => { setShowArchived(false); setSelectedDoc(null); }} className="rounded-xl border px-3 py-2 aria-pressed:bg-zinc-950 aria-pressed:text-white">Active documents</button>
        <button type="button" aria-pressed={showArchived} onClick={() => { setShowArchived(true); setSelectedDoc(null); }} className="rounded-xl border px-3 py-2 aria-pressed:bg-zinc-950 aria-pressed:text-white">Archived documents</button>
      </div>
      {/* Search & Category Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-zinc-50 p-3.5 rounded-2xl border border-zinc-200">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search knowledge docs, playbooks, scripts, pricing models..."
            className="w-full pl-10 pr-3.5 py-2 rounded-xl bg-white border border-zinc-200 text-xs sm:text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 font-sans shadow-2xs"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => {
                playCyberSound('click');
                setSelectedCategory(c);
              }}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                selectedCategory === c
                  ? 'bg-black text-white shadow-xs'
                  : 'bg-white text-zinc-600 hover:text-zinc-900 border border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              {c.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Main Grid: Docs List & Document Reader */}
      <div className="grid grid-cols-1 @4xl:grid-cols-12 gap-5 flex-1">
        {/* Left: Document Cards */}
        <div className="@4xl:col-span-5 space-y-2.5">
          <div className="text-xs font-bold text-zinc-900 px-1 flex items-center justify-between">
            <span>VAULT ENTRIES</span>
            <span className="text-[10px] text-zinc-400 font-normal">{filteredDocs.length} Documents</span>
          </div>

          <div className="space-y-2 max-h-[550px] overflow-y-auto pr-1 scrollbar-thin">
            {hydrated && filteredDocs.length === 0 && <div className="p-6 rounded-xl border border-dashed border-zinc-300 text-center text-xs text-zinc-500">No knowledge records found. Add approved information above.</div>}
            {filteredDocs.map((doc) => {
              const isSelected = displayedDoc?.id === doc.id;

              return (
                <button
                  type="button"
                  key={doc.id}
                  aria-pressed={isSelected}
                  onClick={() => {
                    playCyberSound('click');
                    setSelectedDoc(doc);
                  }}
                  className={`block w-full p-4 text-left rounded-2xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-zinc-50 border-black shadow-xs'
                      : 'bg-white border-zinc-200 hover:border-zinc-300 shadow-2xs'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-bold border border-zinc-200">
                      {doc.category.replace('_', ' ')}
                    </span>
                    <span>Updated: {doc.lastUpdated}</span>
                  </div>

                  <h4 className="text-xs font-bold text-zinc-900 mb-1">{doc.title}</h4>
                  <p className="text-[11px] text-zinc-600 line-clamp-2">{doc.content}</p>

                  <div className="flex flex-wrap gap-1 mt-2.5">
                    {(doc.tags || []).map((tag, i) => (
                      <span key={i} className="text-[9px] text-zinc-400 font-medium">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Document Inspector & Reading View */}
        <div className="@4xl:col-span-7">
          {displayedDoc ? (
            <div className="rounded-2xl bg-white border border-zinc-200 p-6 relative shadow-xs space-y-4">
              {/* Doc Header */}
              <div className="flex items-center justify-between border-b border-zinc-200 pb-4">
                <div>
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200 font-bold uppercase">
                    {displayedDoc.category.replace('_', ' ')}
                  </span>
                  <h3 className="font-display text-lg font-bold text-zinc-900 mt-2 tracking-tight">
                    {displayedDoc.title}
                  </h3>
                </div>

                <button
                  onClick={() => handleCopy(displayedDoc.content)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-xs text-zinc-800 transition-colors font-semibold cursor-pointer"
                >
                  {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy Content'}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={saving || Boolean(editing)} onClick={() => startEdit(displayedDoc)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm disabled:opacity-50"><Pencil size={14} /> Edit document</button>
                <button type="button" disabled={saving || Boolean(editing)} onClick={() => void toggleArchive(displayedDoc)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm disabled:opacity-50">{displayedDoc.archivedAt ? <ArchiveRestore size={14} /> : <Archive size={14} />}{displayedDoc.archivedAt ? 'Restore document' : 'Archive document'}</button>
              </div>
              {/* Content Box */}
              <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 text-xs sm:text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed max-h-[460px] overflow-y-auto font-sans scrollbar-thin">
                {displayedDoc.content}
              </div>

              {!!displayedDoc.revisions?.length && <details className="rounded-lg border border-zinc-200 p-3 text-sm">
                <summary className="cursor-pointer font-semibold">Revision history ({displayedDoc.revisions.length})</summary>
                <div className="mt-2 space-y-3">
                  {displayedDoc.revisions.map((revision, index) => <article key={revision.capturedAt + index} className="rounded-lg bg-zinc-50 p-3">
                    <p className="text-xs text-zinc-600">Replaced on {revision.capturedAt.slice(0,10)} · {revision.category.replace('_',' ')}</p>
                    <h4 className="font-semibold">{revision.title}</h4>
                    <p className="mt-1 whitespace-pre-wrap break-words text-xs">{revision.content}</p>
                  </article>)}
                </div>
              </details>}
              {/* Tags and Meta */}
              <div className="pt-3 border-t border-zinc-200 flex items-center justify-between text-[10px] text-zinc-400">
                <div className="flex items-center gap-1.5">
                  <Tag size={12} className="text-zinc-500" />
                  <span>Tags: {(displayedDoc.tags || []).join(', ')}</span>
                </div>
                <span>Knowledge record: {displayedDoc.id}</span>
              </div>
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-zinc-50 border border-zinc-200 text-center text-zinc-400 text-xs">
              No knowledge records have been added yet. MOSES will not invent or preload business documentation.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
