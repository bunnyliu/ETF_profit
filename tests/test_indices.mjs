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
test('one failed public request does not discard successful indices or send private data', async () => {
  const requests=[];
  const results=await fetchIndices(async (url,options)=>{
    requests.push({url,options});
    if (url===INDICES[1].url) throw Error('network unavailable');
    return {ok:true,json:async()=>response};
  });
  assert.deepEqual(results.map(result=>[result.id,Boolean(result.item)]),[['KOSPI',true],['KOSDAQ',false],['SP500',true]]);
  assert.equal(requests.length,3);
  for (const {url,options} of requests) {
    assert.ok(INDICES.some(item=>item.url===url));
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    assert.equal(options.body,undefined);
  }
});
test('HTTP and malformed-data failures leave no fabricated quote', async () => {
  const http=await fetchIndices(async()=>({ok:false}));
  const malformed=await fetchIndices(async()=>({ok:true,json:async()=>({})}));
  assert.ok([...http,...malformed].every(result=>result.item===null));
});
