import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect,it } from 'vitest';
import { AccessContext } from './AccessContext';
import { Sidebar } from './Sidebar';

it('shows the verified workspace name, not the product brand as a workspace',()=>{
  const html=renderToStaticMarkup(<AccessContext.Provider value={{isPlatformAdmin:false,activeWorkspaceName:'Fictional Private Studio'}}><Sidebar /></AccessContext.Provider>);
  expect(html).toContain('Workspace: Fictional Private Studio');
  expect(html).not.toContain('COALESCE DIGITAL');
});
it('does not guess a workspace label when the name is unavailable',()=>{
  expect(renderToStaticMarkup(<Sidebar />)).toContain('Workspace name unavailable');
});
