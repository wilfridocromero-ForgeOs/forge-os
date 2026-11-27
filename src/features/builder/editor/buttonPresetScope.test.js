import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPresetScope, presetStorage, subscribePresetChanges } from './buttonPresetScope.js';
import { BUTTON_PRESET_STORAGE_KEY, BUTTON_PRESET_EVENT, readButtonPresets, saveButtonPreset, deleteButtonPreset } from './buttonPresetLibrary.js';

const uid = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const auth = (actor, org) => ({authStatus:'authenticated', identityStatus:'authorized', user:{id:actor}, profile:{id:actor}, organization:{id:org}, membership:{user_id:actor, organization_id:org}});
test('preset scope checks actor, loaded membership, active organization and asset ownership together', () => {
  const a=auth(uid(1),uid(2));
  assert.ok(getPresetScope(a,uid(2)));
  for (const change of [{loading:true},{authStatus:'anonymous'},{identityStatus:'resolving'}, {user:null},{user:{id:uid(5)}},{profile:{id:uid(5)}},{membership:null},{membership:{organization_id:uid(2),user_id:uid(7)}}]) assert.equal(getPresetScope({...a,...change},uid(2)),null);
  assert.equal(getPresetScope(a,uid(7)),null);
  assert.equal(presetStorage(null,()=>assert.fail('unauthorized storage read')),null);
  assert.equal(presetStorage(BUTTON_PRESET_STORAGE_KEY,()=>assert.fail('legacy storage read')),null);
});
test('presets survive in their own scope; other actors and organizations cannot read, replace or delete them through the editor adapter', () => {
  const legacy='[{"id":"unowned","name":"histórico"}]';
  const values=new Map([[BUTTON_PRESET_STORAGE_KEY,legacy]]), touched=[];
  const open=()=>({getItem(k){touched.push(k);return values.get(k)??null;},setItem(k,v){touched.push(k);values.set(k,v);}});
  const scope=(actor,org)=>getPresetScope(auth(uid(actor),uid(org)),uid(org));
  const storage=(actor,org)=>()=>presetStorage(scope(actor,org),open);
  const one=storage(1,2),two=storage(1,3),other=storage(4,2);
  const r=saveButtonPreset({storage:one,name:'Solo A',style:{label:'Corte',href:'#',variant:'primary',size:'md',width:'auto'},createId:()=>uid(9)});
  assert.ok(r.ok);
  for(const next of [two,other,()=>presetStorage(null,open)]){
    assert.deepEqual(readButtonPresets({storage:next}).presets,[]);
    assert.equal(deleteButtonPreset({storage:next,id:uid(9)}).ok,false);
  }
  assert.equal(readButtonPresets({storage:one}).presets[0].name,'Solo A');
  assert.equal(deleteButtonPreset({storage:one,id:uid(9)}).ok,true);
  assert.ok(!touched.includes(BUTTON_PRESET_STORAGE_KEY));
  assert.equal(values.get(BUTTON_PRESET_STORAGE_KEY),legacy);
});
test('change events refresh only the current organization and browser storage, and unsubscribe on logout', () => {
  const area={},target=Object.assign(new EventTarget(),{localStorage:area});
  const a=getPresetScope(auth(uid(1),uid(2)),uid(2)),b=getPresetScope(auth(uid(1),uid(3)),uid(3));
  const storage=(key,storageArea)=>target.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea}));
  let reads=0;const stop=subscribePresetChanges(a,()=>reads++,target);
  target.dispatchEvent(new Event(BUTTON_PRESET_EVENT+':'+b));storage(b,area);storage(a,{});storage(BUTTON_PRESET_STORAGE_KEY,area);assert.equal(reads,0);
  target.dispatchEvent(new Event(BUTTON_PRESET_EVENT+':'+a));storage(a,area);storage(null,area);assert.equal(reads,3);
  stop();storage(a,area);assert.equal(reads,3);
});
