type RecoveryAuth = {
  updateUser: (attributes: { password: string }) => Promise<{ error: unknown }>;
  signOut: (options: { scope: 'local' }) => Promise<{ error: unknown }>;
};

export async function finishRecoverySession(auth: Pick<RecoveryAuth, 'signOut'>) {
  try {
    return !(await auth.signOut({ scope: 'local' })).error;
  } catch {
    return false;
  }
}

export async function resetRecoveryPassword(auth: RecoveryAuth, password: string, onChanged: () => void) {
  try {
    if ((await auth.updateUser({ password })).error) return 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }

  onChanged();
  return await finishRecoverySession(auth) ? 'complete' : 'cleanup-needed';
}
