import { afterEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ generate:vi.fn() }));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models={ generateContent:h.generate }; } }));
vi.mock('@/lib/db/server', () => ({
  dbConfigured:true, getAuthenticatedUser:async()=>({id:'qa'}), resolveWorkspaceForUser:async()=> 'qa-workspace',
  getWorkspaceMembership:async()=>({role:'OWNER'}), isSameOriginRequest:()=>true, WorkspaceAuthorizationError:class extends Error {},
}));
import { POST } from './route';
const call = async (replacement: unknown) => {
  vi.stubEnv('GEMINI_API_KEY', 'fictional-fixture-only');
  h.generate.mockResolvedValue(replacement);
  const response = await POST(new Request('https://moses.example.test/api/research',{method:'POST',body:JSON.stringify({topic:'Fictional sample'})}));
  return { status:response.status, body:await response.json() };
};
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks()});
it('does not advertise a provider reply containing no text as a result',async()=>{
  expect(await call({text:''})).toMatchObject({status:502,body:{status:'ERROR'}});
});
it('does not advertise a whitespace-only reply as a result',async()=>{
  expect(await call({text:'  \n  '})).toMatchObject({status:502,body:{status:'ERROR'}});
});
it('preserves a nonempty result and matching source metadata',async()=>{
  const groundingMetadata={ groundingChunks:[{web:{uri:'https://example.test/source'}}] };
  expect(await call({text:'Fictional result',candidates:[{groundingMetadata}]}))
    .toMatchObject({status:200,body:{status:'ONLINE',reply:'Fictional result',groundingMetadata}});
});

it('keeps provider text aligned to its source spans', async () => {
  const prefix = '  ';
  const segment = 'Café research';
  const reply = prefix + segment + '\n';
  const span = { partIndex:0, startIndex:Buffer.byteLength(prefix), endIndex:Buffer.byteLength(prefix + segment), text:segment };
  const groundingMetadata = { groundingSupports:[{segment:span, groundingChunkIndices:[0]}] };
  const result = await call({ text:reply, candidates:[{groundingMetadata}] });
  expect(result.body.reply).toBe(reply);
  expect(result.body.groundingMetadata).toEqual(groundingMetadata);
  expect(Buffer.from(result.body.reply).subarray(span.startIndex, span.endIndex).toString()).toBe(segment);
});
