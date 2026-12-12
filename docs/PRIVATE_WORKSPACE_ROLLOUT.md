# Private workspace rollout

New registrations verify identity, then request one private workspace. Email signup
reuses the MOSES name entered at signup; first-time Google users choose a name when
opening the request form. Only platform admins can approve. Approval creates the
workspace and the named user's active owner membership in one transaction. Repeating
an approval returns the same workspace. Platform admins can separately assign an
existing shared workspace, but cannot add a different person to a private workspace.

## Before production

1. Inventory the live schema and the current Coalesce membership roster read-only.
   Confirm which existing workspace must remain shared, who should retain access,
   and the exact desired names of existing users. Do not move business records
   between workspaces. Confirm the owner's verified auth UUID already belongs to
   the platform-admin table; never authorize via a browser-supplied email or metadata.
2. In an isolated Supabase branch, apply the migration to the actual production
   schema baseline (the historical standalone schema and migration chain differ).
   Verify the app's service role can still perform its existing operations. The
   listed core tables and the new requests table use RLS plus no direct browser
   grants. The service role bypasses RLS, so app reads and writes must still
   resolve the authenticated user's active membership on the server.
3. Review any older tables left by Phase 2 and other exposed schemas, views,
   functions and storage policies; the new migration deliberately does not apply
   blanket changes to unknown live dependencies. This query lists the public
   tables, their RLS state and effective ordinary-role grants, without reading
   records:

   ```sql
   select c.relname as table_name, c.relrowsecurity as rls,
          has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') as anon_access,
          has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') as authenticated_access
   from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind in ('r','p')
   order by c.relname;
   ```

4. Stage the app and verify sign-in, email confirmation, Google first-time flow,
   pending and rejected requests, admin approval, switching, and isolation using
   two test identities. Check that users cannot open or write the other workspace
   using its ID, non-admins cannot approve or list requests, a repeated approval
   does not create extras, and a protected table rejects direct anon/authenticated
   access. Verify existing Coalesce access still works for the designated owner.
   Reconcile with the separate workspace record-persistence fix before production.
5. After an approved migration, invite existing users to request their own
   workspace or confirm their desired names via the admin. Create and verify the
   personal workspaces first. Then review each shared Coalesce membership before
   suspending only the memberships that should no longer have access. Preserve
   the last active owner, workspace records and audit history. No automatic
   membership removal or copying is included.
