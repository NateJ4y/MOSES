'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import PrivateWorkspaceDirectory from './PrivateWorkspaceDirectory';
import { parseQueue, decisionConfirmed, type WorkspaceRequest } from './queue-state';

import { parseMembershipLists, type Member, type Workspace, type Creator } from './membership-state';

async function call(method: string, url: string, body?: unknown, signal?: AbortSignal) {
  const response = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || 'Request failed (' + response.status + ').');
  return data;
}

export default function AdminPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [error, setError] = useState('');
  const [membershipAdmin, setMembershipAdmin] = useState<string | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(true);
  const [membershipSaving, setMembershipSaving] = useState(false);
  const membershipBusy = useRef(false);
  const [email, setEmail] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [role, setRole] = useState('member');
  const [creatorEmail, setCreatorEmail] = useState('');
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const [requests, setRequests] = useState<WorkspaceRequest[]>([]);
  const [requestError, setRequestError] = useState('');
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [queueAdmin, setQueueAdmin] = useState<string | null>(null);
  const [hasMoreRequests, setHasMoreRequests] = useState(false);
  const [queueLoading, setQueueLoading] = useState(true);
  const [decisionNote, setDecisionNote] = useState('');
  const queueBusy = useRef(false);
  const [deciding, setDeciding] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (membershipBusy.current) return;
    membershipBusy.current = true;
    setMembershipLoading(true); setMembershipAdmin(null); setError('');
    setMembers([]); setWorkspaces([]); setCreators([]);
    try {
      const signal = AbortSignal.timeout(15000);
      const [m, c] = await Promise.all([call('GET', '/api/admin/members', undefined, signal), call('GET', '/api/admin/creators', undefined, signal)]);
      const snapshot = parseMembershipLists(m, c);
      if (!snapshot) throw new Error('Could not verify admin access lists.');
      setMembers(snapshot.members); setWorkspaces(snapshot.workspaces); setCreators(snapshot.creators);
      setWorkspaceId(current => snapshot.workspaces.some(w => w.id === current) ? current : '');
      setMembershipAdmin(snapshot.adminId);
    } catch {
      setError('Could not verify admin membership and owner lists. Refresh before making changes.');
    } finally { membershipBusy.current = false; setMembershipLoading(false); }
  }, []);
  const loadRequests = useCallback(async () => {
    if (queueBusy.current) return;
    queueBusy.current = true;
    setQueueLoading(true);
    setQueueLoaded(false); setQueueAdmin(null); setRequests([]); setHasMoreRequests(false);
    setRequestError('');
    try {
      const r = parseQueue(await call('GET', '/api/admin/workspace-requests', undefined, AbortSignal.timeout(15000)));
      if (!r) throw new Error('The workspace request list could not be verified.');
      setRequests(r.requests); setQueueAdmin(r.adminId); setHasMoreRequests(r.hasMore);
      setQueueLoaded(true);
    } catch (err) {
      setQueueLoaded(false);
      setRequestError(err instanceof Error ? err.message : 'Could not load workspace requests.');
    } finally {
      queueBusy.current = false;
      setQueueLoading(false);
    }
  }, []);
  useEffect(() => { void loadRequests(); void load(); }, [loadRequests, load]);

  async function run(action: (adminId: string) => Promise<unknown>) {
    if (!membershipAdmin || membershipBusy.current) return;
    const adminId = membershipAdmin;
    membershipBusy.current = true; setMembershipSaving(true); setError('');
    let confirmed = false;
    try {
      await action(adminId);
      confirmed = true;
    } catch {
      setMembershipAdmin(null);
      setError('Could not confirm the change. It may already have been saved. Refresh admin access before trying again.');
    } finally {
      membershipBusy.current = false; setMembershipSaving(false);
    }
    if (confirmed) await load();
  }
  const setStatus = (m: Member, status: string) => run(async expectedAdminId => {
    const result = await call('PATCH', '/api/admin/members', { expectedAdminId, workspaceId: m.workspaceId, userId: m.userId, status }, AbortSignal.timeout(15000));
    if (result.ok !== true) throw new Error();
    setDirectoryRevision(n => n + 1);
  });
  const addMember = (e: FormEvent) => { e.preventDefault(); void run(async expectedAdminId => {
    const result = await call('POST', '/api/admin/members', { expectedAdminId, email, workspaceId, role }, AbortSignal.timeout(15000));
    if (result.ok !== true) throw new Error();
    setEmail('');
  }); };
  const setCreator = (e: FormEvent, approved: boolean, target = creatorEmail) => { e.preventDefault(); void run(async expectedAdminId => {
    const result = await call('PUT', '/api/admin/creators', { expectedAdminId, email: target, approved }, AbortSignal.timeout(15000));
    if (result.ok !== true) throw new Error();
    setCreatorEmail('');
  }); };

  async function decide(r: WorkspaceRequest, decision: 'approve' | 'reject') {
    if (queueBusy.current || !queueLoaded || !queueAdmin || !requests.some(row => row.userId === r.userId)) return;
    queueBusy.current = true;
    setDeciding(r.userId); setRequestError(''); setDecisionNote('');
    try {
      const result = await call('POST', '/api/admin/workspace-requests', { expectedAdminId: queueAdmin, userId: r.userId, decision }, AbortSignal.timeout(15000));
      const confirmed = decisionConfirmed(result, queueAdmin, r.userId, decision);
      if (!confirmed) throw new Error('Could not confirm the decision. Refresh requests before trying again.');
      setRequests(current => current.filter(row => row.userId !== r.userId));
      setDecisionNote(decision === 'approve'
        ? `${r.name} is ready. The requester can sign in as its owner.`
        : `Declined the request for ${r.name}.`);
      if (decision === 'approve') setDirectoryRevision(n => n + 1);
      if (hasMoreRequests) setQueueLoaded(false);
      void load();
    } catch (err) {
      setQueueLoaded(false); setQueueAdmin(null);
      setRequestError('Could not confirm the decision. It may already have been saved. Refresh requests before trying again.');
    } finally {
      queueBusy.current = false;
      setDeciding(null);
    }
  }

  const membershipDisabled = membershipLoading || membershipSaving || !membershipAdmin;
  const btn = 'px-2.5 py-1 rounded-full border border-zinc-300 text-[11px] font-semibold hover:bg-zinc-100';
  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 p-6 md:p-10">
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="flex items-center justify-between">
          <h1 className="text-xl font-bold">Platform administration</h1>
          <a href="/" className="text-xs underline">Back to MOSES</a>
        </header>
        {error && <p className="text-sm text-red-600 border border-red-200 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

        <section className="space-y-3" aria-labelledby="workspace-requests-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="workspace-requests-title" className="text-sm font-bold uppercase tracking-wider">Private workspace requests</h2>
            <button type="button" disabled={queueLoading || deciding !== null} className={btn + ' disabled:opacity-50'} onClick={() => void loadRequests()}>Refresh requests</button>
          </div>
          <p className="text-xs text-zinc-600">Approval creates a separate private workspace and makes the requester its owner. It does not grant access to a shared workspace.</p>
          {queueLoading && <p role="status" className="text-sm text-zinc-500">Loading workspace requests…</p>}
          {requestError && <p role="alert" className="text-sm text-red-700">{requestError} Use Refresh requests to check the current queue.</p>}
          {decisionNote && <p role="status" className="text-sm text-zinc-800">{decisionNote}</p>}
          {!queueLoading && queueLoaded && <p className="text-sm text-zinc-500">
            {requests.length === 0 ? 'No pending requests.' : `${requests.length} pending ${requests.length === 1 ? 'request' : 'requests'} shown.`}
            {hasMoreRequests && ' More requests remain; refresh after deciding one.'}
          </p>}
          {!queueLoading && !queueLoaded && !requestError && hasMoreRequests && <p role="status" className="text-sm text-zinc-500">Refresh requests to show the next pending request.</p>}
          <ul className="space-y-2">
            {requests.map((r) => <li key={r.userId} className="flex flex-wrap items-center gap-2 bg-white rounded-lg border p-3">
              <span className="flex-1 text-sm"><strong>{r.name}</strong> · {r.email || r.userId}</span>
              <button type="button" disabled={queueLoading || !queueLoaded || deciding !== null} className={btn + ' disabled:opacity-50'} onClick={() => void decide(r, 'approve')}>{deciding === r.userId ? 'Saving decision…' : 'Approve and create'}</button>
              <button type="button" disabled={queueLoading || !queueLoaded || deciding !== null} className={btn + ' disabled:opacity-50'} onClick={() => {
                if (window.confirm(`Decline the private workspace request for ${r.name}?`)) void decide(r, 'reject');
              }}>Decline</button>
            </li>)}
          </ul>
        </section>

        <PrivateWorkspaceDirectory revision={directoryRevision} />

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider">Add shared workspace access</h2>
            <button type="button" disabled={membershipLoading || membershipSaving} className={btn + ' disabled:opacity-50'} onClick={() => void load()}>Refresh admin access</button>
          </div>
          {membershipLoading && <p role="status" className="text-sm text-zinc-500">Loading membership and owner lists…</p>}
          {membershipSaving && <p role="status" className="text-sm text-zinc-500">Saving access change…</p>}
          <p className="text-xs text-zinc-600">Adds access to an existing shared workspace. It does not replace the person's private workspace or move their records.</p>
          <form onSubmit={addMember} className="flex flex-wrap gap-2">
            <input disabled={membershipDisabled} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Account email" type="email" required className="border border-zinc-300 rounded-lg px-3 py-2 text-sm flex-1 min-w-[200px]" />
            <select disabled={membershipDisabled} required aria-label="Shared workspace" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} className="border border-zinc-300 rounded-lg px-3 py-2 text-sm">
              <option value="">Choose a shared workspace</option>
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select disabled={membershipDisabled} aria-label="Shared workspace role" value={role} onChange={(e) => setRole(e.target.value)} className="border border-zinc-300 rounded-lg px-3 py-2 text-sm">
              {['owner', 'admin', 'member', 'viewer'].map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="submit" disabled={membershipDisabled} className="px-4 py-2 rounded-lg bg-black text-white text-sm font-semibold disabled:opacity-50">Add shared access</button>
          </form>
          <p className="text-[11px] text-zinc-500">The person must already have created an account. Access is active immediately.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider">Memberships</h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="text-left text-[10px] uppercase tracking-wider text-zinc-500"><tr><th className="p-3">User</th><th className="p-3">Workspace</th><th className="p-3">Role</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.workspaceId + m.userId} className="border-t border-zinc-100">
                    <td className="p-3">{m.email || m.userId}</td><td className="p-3">{m.workspaceName}</td><td className="p-3">{m.role}</td><td className="p-3 font-semibold">{m.status}</td>
                    <td className="p-3 flex flex-wrap gap-1.5">
                      {m.status !== 'active' && <button disabled={membershipDisabled} className={btn + ' disabled:opacity-50'} onClick={() => setStatus(m, 'active')}>Approve</button>}
                      {m.status === 'pending' && <button disabled={membershipDisabled} className={btn + ' disabled:opacity-50'} onClick={() => setStatus(m, 'rejected')}>Reject</button>}
                      {m.status === 'active' && <button disabled={membershipDisabled} className={btn + ' disabled:opacity-50'} onClick={() => setStatus(m, 'suspended')}>Suspend</button>}
                    </td>
                  </tr>
                ))}
                {!membershipDisabled && !members.length && <tr><td className="p-3 text-zinc-500" colSpan={5}>No memberships yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider">Approved workspace owners</h2>
          <form onSubmit={(e) => setCreator(e, true)} className="flex gap-2">
            <input disabled={membershipDisabled} value={creatorEmail} onChange={(e) => setCreatorEmail(e.target.value)} placeholder="Account email" type="email" required className="border border-zinc-300 rounded-lg px-3 py-2 text-sm flex-1" />
            <button type="submit" disabled={membershipDisabled} className="px-4 py-2 rounded-lg bg-black text-white text-sm font-semibold disabled:opacity-50">Approve owner</button>
          </form>
          <ul className="text-sm space-y-1">
            {creators.map((c) => (
              <li key={c.userId} className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2">
                <span>{c.email || c.userId}</span>
                <button disabled={membershipDisabled || !c.email} className={btn + ' disabled:opacity-50'} onClick={(e) => c.email && setCreator(e as unknown as FormEvent, false, c.email)}>Revoke</button>
              </li>
            ))}
            {!membershipDisabled && !creators.length && <li className="text-zinc-500">None approved.</li>}
          </ul>
        </section>
      </div>
    </main>
  );
}
