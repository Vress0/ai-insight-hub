const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {run}=require('../scripts/challenge-batch'),{month,cap}=require('../scripts/lesson-batch');
const {reserve}=require('../scripts/lesson-openai');
const q=structuredClone(Object.values(require('../guides/pilot.json'))[0]);
delete q.challenges;
const quizzes=['引入新商品後，有哪些資料該先查證？','改變掃描速度後，為什麼結果反而變差？','要判斷發生了哪一種問題，下一步要做什麼？']
  .map(question=>({question,right:'比較送進的總數',wrong:'比較掃描時間',third:'比較成功件數',why:'總數是計算比例的分母。',whyWrong:'單一時間無法算出總數。',whyThird:'成功數沒有包含漏掃數。'}));
test('recovery probe leaves the budget and disabled state intact and never repurchases a validated script',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quiz-budget-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dir,'cards'));
  const file=path.join(dir,'ledger.json'),m=month(Date.now());
  const ledger={version:1,enabled:false,published:{[q.id]:q.key},retryAfter:Date.now()+1800000,months:{[m]:cap}};
  const write=()=>fs.writeFileSync(file,JSON.stringify(ledger));
  const read=()=>JSON.parse(fs.readFileSync(file));
  fs.writeFileSync(path.join(dir,'cards',q.id+'.json'),JSON.stringify(q));
  let calls=0;
  const attempt=async(limit)=>run(dir,'mock',()=> 'b'.repeat(40),async()=>{
    assert.equal(read().months[m],cap);calls++;return {cost:200,quizzes};
  },limit);
  write();await attempt(5);
  ledger.enabled=true;write();await attempt(5);assert.equal(calls,0);
  ledger.months[m]-=reserve;write();await attempt(192);assert.equal(calls,0);
  if(month(Date.now()+32*60000)!==m)return;
  await attempt(5);assert.equal(read().months[m],cap-reserve+200);assert.equal(read().retryAfter,undefined);
  await attempt(5);assert.equal(calls,1);
});
