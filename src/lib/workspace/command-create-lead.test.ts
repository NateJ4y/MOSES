import {expect,it} from 'vitest';
import {planLeadCreate,readLeadCreateRequest} from './command-create-lead';

it('recognizes leads and prospects as one record type without inventing lead data',()=>{
  const input=readLeadCreateRequest('Add a prospect named “Fictional Maple” with website “https://example.com”');
  expect(input).toEqual({business:'Fictional Maple',website:'https://example.com/'});
  expect(planLeadCreate(input!,[],'lead-qa')).toMatchObject({kind:'create',lead:{
    id:'lead-qa',business:'Fictional Maple',status:'NEW',scoreTier:'UNSCORED',problem:'',nextAction:'',signals:[],
  }});
});

it('does not plan a second copy when there is an active or archived match',()=>{
  const input=readLeadCreateRequest('Create a lead "Fictional Maple"')!;
  const archive={id:'existing',business:'fictional  maple',archivedAt:'2026-12-13'};
  expect(planLeadCreate(input,[archive],'new')).toEqual({kind:'name-already-used',active:0,archived:1});
  expect(planLeadCreate(input,[{...archive,archivedAt:undefined}],'new')).toEqual({kind:'name-already-used',active:1,archived:0});
});

it('does not accept compound actions or unsupported website schemes',()=>{
  expect(readLeadCreateRequest('Create a lead "Maple" and send them a message')).toBeNull();
  expect(readLeadCreateRequest('Create a lead "Maple" with website "file:///etc/hosts"')).toBeNull();
  expect(readLeadCreateRequest('What if we create a lead "Maple"?')).toBeNull();
});
