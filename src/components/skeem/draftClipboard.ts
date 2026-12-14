export type CopyDraftResult = 'copied' | 'unavailable' | 'blocked';

export async function copyDraftToClipboard({
  body, subject, blocked, clipboard,
}: {
  body: string;
  subject?: string;
  blocked: boolean;
  clipboard?: Pick<Clipboard, 'writeText'>;
}): Promise<CopyDraftResult> {
  if (blocked) return 'blocked';
  if (!clipboard) return 'unavailable';
  try {
    await clipboard.writeText(subject ? 'Subject: ' + subject + '\n\n' + body : body);
    return 'copied';
  } catch {
    return 'unavailable';
  }
}
