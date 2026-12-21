// 独立索引实验。复用现有探针两端定位点，模拟侧边栏重建，不调用浏览器存储。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const reviewC=vm.runInNewContext(
  readFileSync(new URL('probe/review.js',import.meta.url),'utf8')+';reviewC',
  {URL,crypto,TextEncoder}
);
const endpoint=async (site,path,id,answer)=>point({id},{question:'合成题',answer},
  (site==='db'?'https://www.doubao.com/chat/':'https://gemini.google.com/app/')+path);
const {point}=reviewC;
const {key,rebuild}=vm.runInNewContext(readFileSync(new URL('probe/index.js',import.meta.url),'utf8')+';indexC',{reviewC});
const a=await endpoint('db',1,'a','原回答');
const b=await endpoint('gem',2,'b','第一轮检视');
const c=await endpoint('db',3,'c','第二轮检视');
const d=await endpoint('gem',4,'d','第一轮检视');
const a2=await endpoint('db',1,'a2','原回答');
const b2=await endpoint('gem',2,'b2','第一轮检视');
const first={id:'r1',parent:null,from:a,to:b};
const follow={id:'r2',parent:'r1',from:b,to:c};
const parallel={id:'r3',parent:null,from:a,to:d};
const serialized=JSON.stringify([follow,parallel,first]);
assert.doesNotMatch(serialized,/合成题|原回答|检视/);
const rows=rebuild(JSON.parse(serialized));
assert.deepEqual(Array.from(rows).map(r=>r.depth),[2,1,1]);
assert.equal(new Set(rows.map(r=>r.group)).size,1);
assert.notEqual(rebuild([{...first,from:a2}])[0].group,rows[0].group);
assert.throws(()=>rebuild([first,{...follow,from:b2}]),/版本不符/);
assert.throws(()=>rebuild([follow]),/缺少父轮/);
assert.throws(()=>rebuild([first,first]),/重复记录/);
assert.throws(()=>rebuild([{...first,parent:'r1'}]),/循环引用/);
// 仅第二站的旧版不可见，索引仍保留该轮，后续检视直接打开自己的目标。
const available=new Set([a,b2,c,d].map(key));
assert.deepEqual(Array.from(rows).map(r=>available.has(key(r.target))),[true,true,false]);
console.log('索引模拟通过：分支、接续、乱序恢复、换版隔离、缺失父轮、重复与循环、旧版不可见。');
