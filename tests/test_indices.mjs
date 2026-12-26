import test from 'node:test';
import assert from 'node:assert/strict';
import {INDICES, normalizeIndex, validateIndices, fetchIndices} from '../docs/indices.mjs';
const timestamp = '2026-11-27T06:30:00Z';
const response = {closePrice:'2,783.45', fluctuationsRatio:'0.67', compareToPreviousPrice:{code:'2'}, localTradedAt:timestamp};
test('public index values normalize commas, provider direction and timestamps', () => {
  assert.deepEqual(normalizeIndex('KOSPI',response,timestamp), {id:'KOSPI',value:2783.45,change_rate:0.67,source_time:timestamp,fetched_at:timestamp});
  assert.equal(normalizeIndex('KOSDAQ',{...response,compareToPreviousPrice:{code:'5'}},timestamp).change_rate,-0.67);
  assert.equal(normalizeIndex('SP500',{...response,compareToPreviousPrice:{code:'3'}},timestamp).change_rate,0);
  assert.equal(normalizeIndex('SP500',{...response,fluctuationsRatio:'-0.5',compareToPreviousPrice:undefined},timestamp).change_rate,-0.5);
  assert.equal(normalizeIndex('SP500',{...response,localTradedAt:undefined},timestamp).source_time,null);
});
test('invalid provider values and unknown indices never become a displayed zero', () => {
  for (const closePrice of ['',null,0,-1,'NaN',Infinity,true]) assert.throws(()=>normalizeIndex('KOSPI',{...response,closePrice},timestamp));
  for (const fluctuationsRatio of ['',null,'NaN',false]) assert.throws(()=>normalizeIndex('KOSPI',{...response,fluctuationsRatio},timestamp));
  assert.throws(()=>normalizeIndex('UNKNOWN',response,timestamp));
  assert.throws(()=>normalizeIndex('KOSPI',response,'invalid'));
});
test('cache accepts partial snapshots but rejects duplicate, malformed and foreign entries', () => {
  const item=normalizeIndex('KOSPI',response,timestamp);
  const snapshot={version:1,items:[item]};
  assert.deepEqual(validateIndices(JSON.parse(JSON.stringify(snapshot))),snapshot);
  assert.deepEqual(validateIndices({version:1,items:[]}),{version:1,items:[]});
  for (const bad of [{version:2,items:[item]},{version:1,items:[item,item]},{version:1,items:[{...item,id:'UNKNOWN'}]},{version:1,items:[{...item,value:null}]},{version:1,items:[{...item,fetched_at:'bad'}]},{version:1,items:[{...item,source_time:'bad'}]}]) assert.throws(()=>validateIndices(bad));
});
test('Pages snapshot preserves partial failures and contains no private request data', async () => {
  const now=new Date().toISOString();
  const snapshot={version:1,collected_at:now,failed:['KOSDAQ'],items:INDICES.map(index=>normalizeIndex(index.id,response,now))};
  const requests=[];
  const results=await fetchIndices(async (url,options)=>{
    requests.push({url,options});
    return {ok:true,json:async()=>snapshot};
  });
  assert.deepEqual(results.map(result=>[result.id,Boolean(result.item),result.stale]),[['KOSPI',true,false],['KOSDAQ',true,true],['SP500',true,false]]);
  assert.equal(requests.length,1);
  const {url,options}=requests[0];
  assert.equal(new URL(url).pathname.endsWith('/indices.json'),true);
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.cache,'no-store');
  assert.equal(options.body,undefined);
});
test('delayed snapshots are marked as old rather than freshly timestamped', async () => {
  const snapshot={version:1,collected_at:timestamp,failed:[],items:[normalizeIndex('KOSPI',response,timestamp)]};
  const results=await fetchIndices(async()=>({ok:true,json:async()=>snapshot}));
  assert.equal(results[0].item.fetched_at,timestamp);
  assert.equal(results[0].item.source_time,timestamp);
  assert.ok(results.every(result=>result.stale));
});
test('HTTP and malformed-data failures leave no fabricated quote', async () => {
  const http=await fetchIndices(async()=>({ok:false}));
  const malformed=await fetchIndices(async()=>({ok:true,json:async()=>({})}));
  assert.ok([...http,...malformed].every(result=>result.item===null));
});
