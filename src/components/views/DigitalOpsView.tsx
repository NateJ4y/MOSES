import React, { useMemo, useState } from 'react';
import {
  Briefcase, Globe, Bot, Instagram, Palette, Clock, CheckCircle2,
  AlertTriangle, ShieldAlert, Plus, Pencil, Trash2, ChevronDown,
  ChevronUp, X, CalendarDays, ListTodo, ArrowRight, Save
} from 'lucide-react';
import { FollowUpQueue } from '../follow-ups/FollowUps';
import { DigitalOpsProject } from '../../types';
import { isManagedDeliveryTask } from '../../lib/workspace/delivery-flow';
import { playCyberSound } from '../../utils/audio';

const SERVICE_ICONS: Record<string, React.ElementType> = {
  WEBSITES: Globe,
  AUTOMATION: Bot,
  SOCIAL_MEDIA: Instagram,
  GRAPHIC_DESIGN: Palette,
  BRANDING: Palette,
  CLIENT_PROJECTS: Briefcase
};

type ProjectTask = DigitalOpsProject['tasks'][number];
type ProjectStatus = DigitalOpsProject['status'];

interface DigitalOpsViewProps {
  projects: DigitalOpsProject[];
  initialProjectId?: string | null;
  onAddProject: (project: DigitalOpsProject) => Promise<boolean>;
  onUpdateProject: (project: DigitalOpsProject) => Promise<boolean>;
  onToggleProjectArchive: (project: DigitalOpsProject) => Promise<boolean>;
  writeError?: string | null;
  saveStatus?: 'idle' | 'saving' | 'saved' | 'error';
  onReload?: () => void;
}

const emptyDraft = () => ({
  client: '', serviceName: '', serviceCategory: 'WEBSITES' as DigitalOpsProject['serviceCategory'],
  status: 'DISCOVERY' as ProjectStatus, deadline: '', progress: 0,
  monthlyRetainer: '', notes: '', nextAction: '', capacityImpact: 'LOW' as DigitalOpsProject['capacityImpact']
});

const dateValue = (value?: string) => {
  if (!value || value === 'NOT SET') return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
};

export const DigitalOpsView: React.FC<DigitalOpsViewProps> = ({
  projects, initialProjectId, onAddProject, onUpdateProject, onToggleProjectArchive,
  writeError, saveStatus = 'idle', onReload
}) => {
  const saving = saveStatus === 'saving';
  const [createId, setCreateId] = useState('');
  const [showArchived, setShowArchived] = useState(() => Boolean(projects.find(p => p.id === initialProjectId)?.archivedAt));
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(initialProjectId || null);
  const [editingProject, setEditingProject] = useState<DigitalOpsProject | null>(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [taskDrafts, setTaskDrafts] = useState<Map<string, { title: string; date: string }>>(() => new Map());
  const [isCreating, setIsCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DigitalOpsProject | null>(null);

  const activeCount = projects.filter(p => !p.archivedAt && ['DISCOVERY', 'IN_PROGRESS', 'REVIEW'].includes(p.status)).length;
  const filteredProjects = useMemo(
    () => projects.filter(p => Boolean(p.archivedAt) === showArchived && (selectedCategory === 'ALL' || p.serviceCategory === selectedCategory)),
    [projects, selectedCategory, showArchived]
  );

  const openCreate = () => {
    setCreateId('project-' + crypto.randomUUID());
    setDraft(emptyDraft());
    setEditingProject(null);
    setIsCreating(true);
  };

  const openEdit = (project: DigitalOpsProject) => {
    setDraft({
      client: project.client || '',
      serviceName: project.serviceName || '',
      serviceCategory: project.serviceCategory || 'WEBSITES',
      status: project.status || 'DISCOVERY',
      deadline: dateValue(project.deadline),
      progress: Math.max(0, Math.min(100, Number(project.progress) || 0)),
      monthlyRetainer: project.monthlyRetainer == null ? '' : String(project.monthlyRetainer),
      notes: project.notes === 'NO NOTES' ? '' : (project.notes || ''),
      nextAction: project.nextAction === 'RESEARCH REQUIRED' ? '' : (project.nextAction || ''),
      capacityImpact: project.capacityImpact
    });
    setEditingProject(project);
    setIsCreating(false);
  };

  const saveProject = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !draft.client.trim() || !draft.serviceName.trim()) return;
    const base = editingProject;
    const project: DigitalOpsProject = {
      ...base,
      id: base?.id || createId,
      client: draft.client.trim(),
      serviceName: draft.serviceName.trim(),
      serviceCategory: draft.serviceCategory,
      status: draft.status,
      progress: Math.max(0, Math.min(100, Number(draft.progress) || 0)),
      deadline: draft.deadline || 'NOT SET',
      monthlyRetainer: draft.monthlyRetainer.trim() ? Number(draft.monthlyRetainer) : undefined,
      tasks: base?.tasks || [],
      assetsCount: base?.assetsCount || 0,
      notes: draft.notes.trim(),
      nextAction: draft.nextAction.trim(),
      capacityImpact: draft.capacityImpact
    };
    const saved = await (base ? onUpdateProject(project) : onAddProject(project));
    if (!saved) return;
    setIsCreating(false);
    setEditingProject(null);
    playCyberSound('boot');
  };

  const updateProject = (project: DigitalOpsProject, patch: Partial<DigitalOpsProject>) => {
    return onUpdateProject({ ...project, ...patch });
  };

  const toggleTask = (project: DigitalOpsProject, taskId: string) => {
    const tasks = (project.tasks || []).map(task => task.id === taskId ? { ...task, completed: !task.completed } : task);
    const progress = project.sourceLeadId ? project.progress : tasks.length ? Math.round(tasks.filter(task => task.completed).length / tasks.length * 100) : project.progress;
    void updateProject(project, { tasks, progress });
  };

  const updateTaskDraft = (projectId: string, patch: { title?: string; date?: string }) => {
    setTaskDrafts(previous => new Map(previous).set(projectId, {
      title: '', date: '', ...previous.get(projectId), ...patch
    }));
  };

  const addTask = async (project: DigitalOpsProject) => {
    const draft = taskDrafts.get(project.id);
    if (saving || !draft?.title.trim()) return;
    const task: ProjectTask = {
      id: 'task-' + crypto.randomUUID(),
      title: draft.title.trim(),
      completed: false,
      dueDate: draft.date || undefined
    };
    if (!await updateProject(project, { tasks: [...(project.tasks || []), task] })) return;
    setTaskDrafts(previous => {
      if (previous.get(project.id) !== draft) return previous;
      const next = new Map(previous);
      next.delete(project.id);
      return next;
    });
  };

  const removeTask = (project: DigitalOpsProject, taskId: string) => {
    const tasks = (project.tasks || []).filter(task => task.id !== taskId);
    const progress = project.sourceLeadId ? project.progress : tasks.length ? Math.round(tasks.filter(task => task.completed).length / tasks.length * 100) : 0;
    void updateProject(project, { tasks, progress });
  };

  const overdue = (deadline?: string) => {
    if (!deadline || deadline === 'NOT SET') return false;
    const parsed = new Date(deadline + 'T23:59:59');
    return !Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now();
  };

  return (
    <div className="h-full flex flex-col p-4 sm:p-8 max-w-7xl mx-auto font-sans overflow-y-auto scrollbar-thin space-y-6 bg-white text-zinc-900">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-zinc-100 text-zinc-900 border border-zinc-200"><Briefcase size={18} /></div>
            <h2 className="font-display text-xl font-bold tracking-tight">Digital Operations &amp; Delivery</h2>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1">Project records, delivery tasks, deadlines and next actions</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-600 font-semibold">{activeCount} active / {projects.length} total</span>
          <button type="button" onClick={openCreate} disabled={saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black text-white text-xs font-semibold">
            <Plus size={14} /> New Project
          </button>
        </div>
      </div>

      <FollowUpQueue />
      {writeError && (
        <div role="alert" className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex flex-wrap items-center justify-between gap-3">
          <span><strong>PROJECT CHANGES NOT SAVED TO SUPABASE.</strong> {writeError} The project list still shows the last confirmed version.</span>
          <div className="flex gap-3 shrink-0">
            <button type="button" onClick={onReload} className="underline font-bold">Reload projects</button>
          </div>
        </div>
      )}
      {!writeError && saveStatus === 'saving' && <p role="status" className="text-[11px] text-amber-700">Saving project changes to Supabase…</p>}
      {!writeError && saveStatus === 'saved' && <p role="status" className="text-[11px] text-emerald-700">Project records synced with Supabase.</p>}

      <div className="flex flex-wrap gap-2 text-xs">
        <button type="button" aria-pressed={!showArchived} onClick={() => setShowArchived(false)} className="px-3 py-2 rounded-lg border aria-pressed:bg-zinc-900 aria-pressed:text-white">Active projects</button>
        <button type="button" aria-pressed={showArchived} onClick={() => setShowArchived(true)} className="px-3 py-2 rounded-lg border aria-pressed:bg-zinc-900 aria-pressed:text-white">Archived projects ({projects.filter(project => project.archivedAt).length})</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { id: 'WEBSITES', name: 'Websites & Dev', icon: Globe },
          { id: 'AUTOMATION', name: 'Automation & AI', icon: Bot },
          { id: 'SOCIAL_MEDIA', name: 'Social Systems', icon: Instagram },
          { id: 'GRAPHIC_DESIGN', name: 'Design & Branding', icon: Palette }
        ].map(pillar => {
          const Icon = pillar.icon;
          const count = projects.filter(project => project.serviceCategory === pillar.id).length;
          const selected = selectedCategory === pillar.id;
          return (
            <button key={pillar.id} type="button" onClick={() => setSelectedCategory(selected ? 'ALL' : pillar.id)}
              className={'p-4 rounded-2xl border text-left transition-all ' + (selected ? 'bg-black border-black text-white' : 'bg-white border-zinc-200 hover:bg-zinc-50')}>
              <div className="flex items-center justify-between"><Icon size={18} /><span className="text-xs font-bold">{count}</span></div>
              <div className="text-xs font-bold mt-2.5">{pillar.name}</div>
            </button>
          );
        })}
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between text-xs font-bold">
          <span>PROJECT DELIVERY PIPELINE</span>
          <span className="text-[10px] text-zinc-400 font-normal">{filteredProjects.length} projects</span>
        </div>
        {filteredProjects.length ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
            {filteredProjects.map(project => {
              const Icon = SERVICE_ICONS[project.serviceCategory] || Briefcase;
              const tasks = project.tasks || [];
              const completed = tasks.filter(task => task.completed).length;
              const expanded = expandedProjectId === project.id;
              const taskDraft = taskDrafts.get(project.id);
              const isOverdue = overdue(project.deadline);
              return (
                <article key={project.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-start gap-2"><span className="shrink-0 p-1.5 rounded-lg bg-zinc-100"><Icon size={14} /></span><h3 className="font-display text-sm font-bold break-words [overflow-wrap:anywhere]">{project.client}</h3></div>
                      <p className="text-[11px] text-zinc-500 mt-1">{project.serviceName}</p>
                    </div>
                    <span className="text-[9px] px-2 py-1 rounded-full bg-zinc-100 border border-zinc-200 font-bold whitespace-nowrap">{project.status.replace('_', ' ')}</span>
                  </div>
                  <div className="mt-3">
                    <div className="flex justify-between text-[10px] mb-1"><span className="text-zinc-500">Progress</span><strong>{project.progress || 0}%</strong></div>
                    <div className="h-1.5 bg-zinc-100 rounded-full overflow-hidden"><div className="h-full bg-black rounded-full" style={{ width: String(Math.max(0, Math.min(100, project.progress || 0))) + '%' }} /></div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[10px]">
                    <span className={isOverdue ? 'text-rose-700 font-bold flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                      {isOverdue ? <AlertTriangle size={12} /> : <CalendarDays size={12} />}
                      {project.deadline && project.deadline !== 'NOT SET' ? 'Due ' + project.deadline : 'No deadline set'}
                    </span>
                    <span className="text-zinc-500">{completed}/{tasks.length} tasks</span>
                  </div>
                  {project.nextAction && <p className="mt-2 text-[11px] text-zinc-700"><strong>Next:</strong> {project.nextAction}</p>}
                  <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setExpandedProjectId(expanded ? null : project.id)} className="text-[11px] font-semibold text-zinc-700 flex items-center gap-1">
                      {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{expanded ? 'Hide details' : 'Project details'}
                    </button>
                    <div className="flex gap-1.5">
                      <button type="button" disabled={saving} onClick={() => openEdit(project)} className="p-2 rounded-full border border-zinc-200 hover:bg-zinc-100" aria-label={'Edit ' + project.client}><Pencil size={13} /></button>
                      <button type="button" disabled={saving} onClick={() => setDeleteTarget(project)} className="p-2 rounded-full border border-zinc-200 text-rose-600 hover:bg-rose-50" aria-label={(project.archivedAt ? 'Restore ' : 'Archive ') + project.client}><Trash2 size={13} /></button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="mt-3 pt-3 border-t border-zinc-100 space-y-4">
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl bg-zinc-50 p-3"><span className="block text-[9px] text-zinc-400 uppercase font-bold">Service</span><strong>{project.serviceCategory.replace('_', ' ')}</strong></div>
                        <div className="rounded-xl bg-zinc-50 p-3"><span className="block text-[9px] text-zinc-400 uppercase font-bold">Retainer</span><strong>{project.monthlyRetainer == null ? 'Not recorded' : 'R' + project.monthlyRetainer.toLocaleString() + ' / mo'}</strong></div>
                        <div className="rounded-xl bg-zinc-50 p-3"><span className="block text-[9px] text-zinc-400 uppercase font-bold">Capacity impact</span><strong>{project.capacityImpact || 'Not assessed'}</strong></div>
                        <div className="rounded-xl bg-zinc-50 p-3"><span className="block text-[9px] text-zinc-400 uppercase font-bold">Assets</span><strong>{project.assetsCount || 0}</strong></div>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-2"><h4 className="text-[11px] font-bold flex items-center gap-1"><ListTodo size={13} /> Delivery tasks</h4><span className="text-[10px] text-zinc-500">{completed} completed</span></div>
                        <div className="space-y-2">
                          {tasks.map(task => (
                            <div key={task.id} className="flex items-start gap-2 text-[11px]">
                              <input type="checkbox" checked={task.completed} disabled={saving} onChange={() => toggleTask(project, task.id)} className="mt-0.5 accent-black" aria-label={'Mark ' + task.title + ' complete'} />
                              <div className="min-w-0 flex-1"><span className={task.completed ? 'line-through text-zinc-400' : 'text-zinc-800'}>{task.title}</span>{task.ownerName && <span className="block text-[10px] text-zinc-500">Owner: {task.ownerName}</span>}{task.dueDate && <span className="block text-[9px] text-zinc-400">Due {task.dueDate}</span>}</div>
                              {!(project.sourceLeadId && isManagedDeliveryTask(task.id)) && <button type="button" disabled={saving} onClick={() => removeTask(project, task.id)} className="text-zinc-400 hover:text-rose-600" aria-label={'Remove task ' + task.title}><X size={12} /></button>}
                            </div>
                          ))}
                          {!tasks.length && <p className="text-[10px] text-zinc-400">No delivery tasks recorded yet.</p>}
                        </div>
                        <div className="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                          <input value={taskDraft?.title ?? ''} disabled={saving} onChange={event => updateTaskDraft(project.id, { title: event.target.value })} placeholder="Add a delivery task…" className="min-w-0 p-2.5 rounded-lg border border-zinc-200 text-xs" />
                          <input type="date" value={taskDraft?.date ?? ''} disabled={saving} onChange={event => updateTaskDraft(project.id, { date: event.target.value })} className="p-2 rounded-lg border border-zinc-200 text-xs" aria-label="Task deadline" />
                        </div>
                        <button type="button" onClick={() => addTask(project)} disabled={saving || !taskDraft?.title.trim()} className="mt-2 px-3 py-2 rounded-lg bg-black text-white text-[10px] font-semibold disabled:opacity-40">Add task</button>
                      </div>
                      {project.notes && <div className="rounded-xl bg-zinc-50 p-3"><span className="block text-[9px] text-zinc-400 uppercase font-bold mb-1">Project notes</span><p className="text-[11px] text-zinc-700 whitespace-pre-wrap">{project.notes}</p></div>}
                      <button type="button" disabled={saving} onClick={() => openEdit(project)} className="w-full py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold hover:bg-zinc-50">Edit full project record</button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="p-12 rounded-3xl bg-zinc-50 border border-dashed border-zinc-200 text-center">
            <Briefcase size={22} className="mx-auto text-zinc-400 mb-3" />
            <h3 className="font-display text-base font-bold">No project records</h3>
            <p className="text-xs text-zinc-500 mt-1">This pipeline is empty. Create a project when there is a real client engagement to track.</p>
            {selectedCategory !== 'ALL' && <button type="button" onClick={() => setSelectedCategory('ALL')} className="mt-3 text-xs underline">Clear category filter</button>}
          </div>
        )}
      </section>

      {(isCreating || editingProject) && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={saveProject} className="w-full max-w-xl bg-white rounded-3xl border border-zinc-200 p-6 shadow-2xl space-y-3 my-auto">
            <fieldset disabled={saving} className="space-y-3">
            {writeError && <p role="alert" className="text-xs text-rose-800">{writeError}</p>}
            <div className="flex items-center justify-between"><div><h3 className="font-bold text-base">{editingProject ? 'Edit project' : 'New client project'}</h3><p className="text-[11px] text-zinc-500">Changes are saved to the project record in Supabase.</p></div><button type="button" onClick={() => { setIsCreating(false); setEditingProject(null); }} aria-label="Close"><X size={17} /></button></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-[10px] font-semibold text-zinc-500">Client / organisation<input required value={draft.client} onChange={e => setDraft(v => ({ ...v, client: e.target.value }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
              <label className="text-[10px] font-semibold text-zinc-500">Project / service name<input required value={draft.serviceName} onChange={e => setDraft(v => ({ ...v, serviceName: e.target.value }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
              <label className="text-[10px] font-semibold text-zinc-500">Service category<select value={draft.serviceCategory} onChange={e => setDraft(v => ({ ...v, serviceCategory: e.target.value as DigitalOpsProject['serviceCategory'] }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900"><option value="WEBSITES">Websites</option><option value="AUTOMATION">Automation &amp; AI</option><option value="SOCIAL_MEDIA">Social media</option><option value="GRAPHIC_DESIGN">Graphic design</option><option value="CLIENT_PROJECTS">Other client project</option></select></label>
              <label className="text-[10px] font-semibold text-zinc-500">Status<select value={draft.status} onChange={e => setDraft(v => ({ ...v, status: e.target.value as ProjectStatus }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900"><option value="DISCOVERY">Discovery</option><option value="IN_PROGRESS">In progress</option><option value="REVIEW">Review</option><option value="DELIVERED">Delivered</option><option value="MAINTENANCE">Maintenance</option></select></label>
              <label className="text-[10px] font-semibold text-zinc-500">Deadline<input type="date" value={draft.deadline} onChange={e => setDraft(v => ({ ...v, deadline: e.target.value }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
              <label className="text-[10px] font-semibold text-zinc-500">Progress ({draft.progress}%)<input type="range" min="0" max="100" value={draft.progress} onChange={e => setDraft(v => ({ ...v, progress: Number(e.target.value) }))} className="mt-3 w-full accent-black" /></label>
              <label className="text-[10px] font-semibold text-zinc-500">Monthly retainer (optional)<input type="number" min="0" value={draft.monthlyRetainer} onChange={e => setDraft(v => ({ ...v, monthlyRetainer: e.target.value }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
              <label className="text-[10px] font-semibold text-zinc-500">Capacity impact<select value={draft.capacityImpact || ''} onChange={e => setDraft(v => ({ ...v, capacityImpact: (e.target.value || undefined) as DigitalOpsProject['capacityImpact'] }))} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900"><option value="">Not assessed</option><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></label>
            </div>
            <label className="block text-[10px] font-semibold text-zinc-500">Next action<textarea value={draft.nextAction} onChange={e => setDraft(v => ({ ...v, nextAction: e.target.value }))} rows={2} placeholder="The next concrete step for this project" className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
            <label className="block text-[10px] font-semibold text-zinc-500">Project notes<textarea value={draft.notes} onChange={e => setDraft(v => ({ ...v, notes: e.target.value }))} rows={3} className="mt-1 w-full p-3 rounded-xl border border-zinc-200 text-xs text-zinc-900" /></label>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => { setIsCreating(false); setEditingProject(null); }} className="px-4 py-2.5 rounded-xl border border-zinc-200 text-xs">Cancel</button><button type="submit" className="px-4 py-2.5 rounded-xl bg-black text-white text-xs font-semibold flex items-center gap-2"><Save size={13} />{saving ? 'Saving…' : editingProject ? 'Save changes' : 'Create project'}</button></div>
            </fieldset>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-zinc-200 p-5 shadow-2xl space-y-3">
            {writeError && <p role="alert" className="text-xs text-rose-800">{writeError}</p>}
            <h3 className="font-bold">{deleteTarget.archivedAt ? "Restore project?" : "Archive project?"}</h3>
            <p className="text-xs text-zinc-600">“{deleteTarget.client} — {deleteTarget.serviceName}” will {deleteTarget.archivedAt ? "return to active projects" : "move to Archived projects without losing its history"}.</p>
            <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setDeleteTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button><button type="button" disabled={saving} onClick={async () => { if (await onToggleProjectArchive(deleteTarget)) setDeleteTarget(null); }} className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold">{deleteTarget.archivedAt ? "Restore project" : "Archive project"}</button></div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DigitalOpsView;
