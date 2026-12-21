import { expect, it, vi } from 'vitest';
import { finishRecoverySession, resetRecoveryPassword } from './recovery';

const successful = () => ({ updateUser: vi.fn().mockResolvedValue({ error: null }), signOut: vi.fn().mockResolvedValue({ error: null }) });
it('records confirmed update before cleaning up the recovery browser only', async () => {
  const auth = successful();
  const changed = vi.fn();
  auth.signOut.mockImplementation(async () => {
    expect(changed).toHaveBeenCalledTimes(1);
    return { error: null };
  });
  await expect(resetRecoveryPassword(auth, 'fixture-password', changed)).resolves.toBe('complete');
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});
it.each(['returned', 'thrown'])('keeps confirmed update after a %s sign-out error and retries only sign-out', async failure => {
  const auth = successful();
  if (failure === 'returned') auth.signOut.mockResolvedValueOnce({ error: new Error('fixture') });
  else auth.signOut.mockRejectedValueOnce(new Error('fixture'));
  const changed = vi.fn();
  await expect(resetRecoveryPassword(auth, 'fixture-password', changed)).resolves.toBe('cleanup-needed');
  await expect(finishRecoverySession(auth)).resolves.toBe(true);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(auth.signOut).toHaveBeenCalledTimes(2);
});
it.each(['returned', 'thrown'])('does not confirm or sign out after a %s update error', async failure => {
  const auth = successful();
  if (failure === 'returned') auth.updateUser.mockResolvedValueOnce({ error: new Error('fixture') });
  else auth.updateUser.mockRejectedValueOnce(new Error('fixture'));
  const changed = vi.fn();
  await expect(resetRecoveryPassword(auth, 'fixture-password', changed)).resolves.toBe('unconfirmed');
  expect(changed).not.toHaveBeenCalled();
  expect(auth.signOut).not.toHaveBeenCalled();
});
