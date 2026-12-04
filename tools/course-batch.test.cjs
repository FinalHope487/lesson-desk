const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {change,prompt,status}=require('./course-batch.cjs');
const project='g-p-'+'a'.repeat(32);
const url=n=>'https://chatgpt.com/g/'+project+'-test/c/00000000-0000-0000-0000-00000000000'+n;
const start={action:'start',scope:'物理 $&',project,proof:'example',rev:0};
const range=i=>'### '+i+'. 名稱\n簡介\n涵蓋內容：\n- 測量 $&';
const plan=n=>({outline:'## 物理\n'+Array.from({length:n},(_,i)=>range(i+1)).join('\n\n'),targets:Array(n).fill({project})});
function fixture(n, evidence) {
  let s=change(null,start),now=0;
  const act=(action,p={})=>change(s,{action,proof:'example',id:1,...p},now+=61000,30000,evidence);
  const text=prompt(s);
  act('outline-send',{text}); act('outline-link',{text,url:url(0)});
  act('plan',plan(n)); act('approve');
  const send=id=>{
    const p={id,url:url(id),anchor:'user1',text:prompt(s,s.units[id-1])};
    act('send',p);act('link',p);return p;
  };
  return {s,act,send};
}
const stagedProof={branch:'1',run:'test-candidate',artifactHash:'a'.repeat(64)};
test('stage 阻擋缺證據、不同分支或候選被改的狀態',()=>{
  const artifactHash='a'.repeat(64);
  const run='candidate-1';
  const {s,act,send}=fixture(1,{stageAudit:()=>({branch:'1',artifactHash,issues:[]})});
  send(1);
  act('result',{result:'complete',branch:'1'});
  assert.throws(()=>act('stage',{branch:'1'}),/對帳/);
  assert.throws(()=>act('stage',{branch:'2',artifactHash}),/分支/);
  assert.throws(()=>act('stage',{branch:'1',run,artifactHash:'b'.repeat(64)}),/版本/);
  act('stage',{branch:'1',run,artifactHash});
  assert.equal(s.units[0].state,'staged');
});
test('教材改版、過時瀏覽器報告及缺少使用者驗收都阻擋結案',()=>{
  let lessonVersion='a'.repeat(64);
  const releaseVersion='c'.repeat(64);
  let onlineVersion='d'.repeat(64);
  let offlineMatches=false;
  const evidence={
    stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,
    lessonVersion:()=>lessonVersion,
    release:()=>({version:releaseVersion, ids:[url(1).split('/').at(-1)]}),
    browserAudit:edition=>({edition,version:edition==='online'?onlineVersion:releaseVersion,issues:[],
      verifiedOnlineLessons:1,checks:{catalog:1,lessons:1}}),
    offlineMatches:()=>offlineMatches
  };
  const {s,act,send}=fixture(1,evidence);
  send(1);
  act('result',{result:'complete',branch:'1'});
  act('stage',stagedProof);
  act('verify',{lessonVersion});
  lessonVersion='b'.repeat(64);
  assert.equal(status(s,1,evidence).counts.stale,1);
  const finish={releaseVersion,userApproval:'驗收通過'};
  assert.throws(()=>act('finish',finish),/驗證/);
  assert.throws(()=>act('verify',{lessonVersion:'a'.repeat(64)}),/版本/);
  act('verify',{lessonVersion});
  assert.throws(()=>act('finish',{releaseVersion}),/使用者/);
  assert.throws(()=>act('finish',{...finish,releaseVersion:onlineVersion}),/版本/);
  assert.throws(()=>act('finish',finish),/離線入口/);
  offlineMatches=true;
  assert.throws(()=>act('finish',finish),/公開站/);
  onlineVersion=releaseVersion;
  act('finish',finish);
  assert.equal(s.phase,'done');
});
test('首輪、網址、原訊息、模板與分支都符合才可重生',()=>{
  const {s,act,send}=fixture(2,{stageAudit:(_,run)=>({branch:run,artifactHash:stagedProof.artifactHash,issues:[]})});
  const p={...send(1),branch:'1'};
  assert.ok(p.text.endsWith(range(1)));
  act('result',{result:'partial',branch:'1'});
  assert.throws(()=>act('regenerate',p));
  send(2);
  assert.throws(()=>act('regenerate',p));
  act('result',{id:2,result:'complete',branch:'2'});
  for (const k of ['url','text','anchor','branch']) assert.throws(()=>act('regenerate',{...p,[k]:'wrong'}));
  act('regenerate',p);
  assert.throws(()=>act('regenerate',p));
  assert.throws(()=>act('clicked',{clicked:false}));
  assert.throws(()=>act('clicked',{...p,clicked:true}));
  assert.throws(()=>act('clicked',{...p,clicked:true,branch:'unknown'}));
  act('clicked',{...p,clicked:true,branch:'3'});
  assert.throws(()=>act('result',{result:'complete',branch:'1'}));
  act('result',{result:'complete',branch:'3'});
  assert.throws(()=>act('stage',{branch:'1'}));
  for(const u of s.units) act('stage',{...stagedProof,id:u.id,branch:u.branch,run:u.branch});
  assert.throws(()=>act('finish'),/驗證/);
});
test('讀取錯誤不觸發重生，人工處理不重置三次上限',()=>{
  const {s,act,send}=fixture(1),p=send(1);
  for(let i=0;i<3;i++)act('read-error');
  assert.throws(()=>act('regenerate',p));
  act('resolve',{confirmed:true});
  for(let i=0;i<3;i++){
    act('result',{result:'failed',branch:String(i+1)});
    act('regenerate',{...p,branch:String(i+1)});
    act('clicked',{...p,clicked:true,branch:String(i+2)});
  }
  act('result',{result:'partial',branch:'4'});
  act('resolve',{confirmed:true});
  act('result',{result:'failed',branch:'4'});
  assert.equal(s.units[0].tries,3);
  assert.throws(()=>act('regenerate',{...p,branch:'4'}));
  assert.throws(()=>act('finish'));
});
test('中止須附使用者原話，中止後才能開新批次',()=>{
  const {s}=fixture(1);
  const abort=p=>change(s,{action:'abort',proof:'example',...p});
  const restart=()=>change(s,{...start,scope:'數學'});
  assert.throws(restart,/已有未完成批次/);
  assert.throws(()=>abort({userApproval:'停掉'}));
  assert.throws(()=>abort({confirmed:true}));
  assert.equal(s.phase,'batch');
  abort({confirmed:true,userApproval:'停掉'});
  assert.equal(s.phase,'done');
  assert.equal(s.aborted,'batch');
  assert.throws(()=>abort({confirmed:true,userApproval:'停掉'}));
  assert.equal(restart().phase,'draft');
});
test('獨立 CLI 程序跨次恢復點擊意圖、拒絕舊版本與損壞資料',t=>{
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'batch-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true}));
  for(const folder of ['docs','tools'])fs.mkdirSync(path.join(tmp,folder));
  for(const f of ['docs/course-prompts.json','tools/course-batch.cjs','tools/course-release.cjs','tools/course-quality.cjs',
    'tools/course-requirements.json','reader.js','lesson-legacy-widgets.js','marked.umd.js'])
    fs.copyFileSync(path.join(__dirname,'..',f),path.join(tmp,f));
  const run=(...args)=>{
    const r=spawnSync(process.execPath,['tools/course-batch.cjs',...args],{cwd:tmp,encoding:'utf8'});
    if(r.status!==0) throw Error(r.stderr||String(r.error));
    return r.stdout;
  };
  let rev=0;
  const apply=(action,p={})=>{
    fs.writeFileSync(path.join(tmp,'input'),JSON.stringify({rev,action,proof:'test',...p}));
    rev=JSON.parse(run('apply','input')).rev;
  };
  fs.writeFileSync(path.join(tmp,'input'),JSON.stringify(start));
  const missing=spawnSync(process.execPath,['--no-experimental-sqlite','tools/course-batch.cjs','apply','input'],{cwd:tmp,encoding:'utf8'});
  assert.equal(missing.status,1);
  assert.equal(fs.existsSync(path.join(tmp,'.course-batch')),false);
  assert.match(missing.stderr,/Node 24/);
  apply('start',start);
  const text=run('prompt','A');
  assert.ok(text.includes(start.scope));
  apply('outline-send',{text});
  assert.throws(()=>apply('unsent',{confirmed:true}));
  assert.throws(()=>apply('outline-link',{rev:1,text,url:url(0)}),/進度已變動/);
  apply('outline-link',{text,url:url(0)});
  apply('plan',plan(1));apply('approve');
  const p={id:1,text:run('prompt','1'),url:url(1),anchor:'user1',branch:'1'};
  apply('send',p);apply('link',p);
  apply('result',{...p,result:'partial'});apply('regenerate',p);
  assert.equal(spawnSync('git',['init','-q'],{cwd:tmp}).status,0);
  const config=require('../.codex/hooks.json').hooks.SessionStart;
  const entry=config.find(x=>x.matcher.includes('compact'));
  const hook=entry.hooks.find(x=>x.command.includes('course-batch'));
  const reminder=spawnSync(hook.command,{cwd:path.join(tmp,'tools'),shell:true,encoding:'utf8'});
  assert.equal(reminder.status,0,reminder.stderr);
  assert.match(reminder.stdout,/重試=1\/3.*勿再按/);
  for(let i=0;i<3;i++){
    const {item}=JSON.parse(run('status'));
    assert.equal(item.state,'clicking');assert.equal(item.tries,1);assert.equal(item.url,p.url);
  }
  assert.throws(()=>apply('regenerate',p));
  apply('clicked',{...p,branch:'2',clicked:true});
  apply('result',{result:'complete',branch:'2',id:1});
  const privateRoot=path.join(tmp,'local-handouts');
  const id=url(1).split('/').at(-1);
  const catalog=JSON.stringify({conversations:[{conversationId:id}]});
  fs.mkdirSync(path.join(privateRoot,'course-content'),{recursive:true});
  fs.writeFileSync(path.join(privateRoot,'library.html'),`<script id="course-catalog" type="application/json">${catalog}</script>`);
  for(const name of ['reader.js','reader.css','lesson-markdown.js','lesson-visualization.js','marked.umd.js','katex.min.js'])
    fs.writeFileSync(path.join(privateRoot,name),'fixture');
  const artifact=path.join(privateRoot,'course-content',id+'.js');
  const dir=path.join(tmp,'.course-batch','imports',id,'capture-2');
  fs.mkdirSync(dir,{recursive:true});
  const source=JSON.stringify({conversationId:id,branch:'2',assistantId:'message',messages:[{id:'message',role:'assistant',
    blocks:[{assets:[],controls:[{role:'button'}]}]}]});
  fs.writeFileSync(path.join(dir,'source-capture.json'),source);
  const digest=text=>createHash('sha256').update(text).digest('hex');
  function buildCandidate(text, rows) {
    const record={conversationId:id,messages:[{id:'message',role:'assistant',text}]};
    const js=`document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});\n`;
    const artifactHash=digest(js);
    fs.writeFileSync(path.join(dir,'candidate.js'),js);
    fs.writeFileSync(path.join(dir,'reconciliation.json'),JSON.stringify({branch:'2',sourceHash:digest(source),artifact:'candidate.js',artifactHash,rows}));
    return {js,stage:{branch:'2',id:1,run:'capture-2',artifactHash}};
  }
  const rows=[{key:'message:0:control:0',classification:'decorative-excluded',proof:'原頁宿主控制'}];
  const incomplete=buildCandidate('初版',[]);
  assert.throws(()=>apply('stage',incomplete.stage),/source-unmapped/);
  const initial=buildCandidate('初版',rows);
  apply('stage',initial.stage);
  fs.writeFileSync(artifact,initial.js);
  const lessonVersion=()=>JSON.parse(run('status','1','private')).currentLessonVersion;
  const old=lessonVersion();
  apply('verify',{edition:'private',id:1,lessonVersion:old});
  assert.equal(JSON.parse(run('status')).counts.verified,1);
  const runtime=path.join(privateRoot,'reader.js');
  fs.writeFileSync(runtime,'new renderer');
  assert.notEqual(lessonVersion(),old);
  assert.equal(JSON.parse(run('status')).counts.stale,1);
  fs.writeFileSync(runtime,'fixture');
  const releaseBefore=JSON.parse(run('release','private')).releaseVersion;
  fs.writeFileSync(artifact,initial.js.replace(/\n/g,'\r\n'));
  assert.equal(lessonVersion(),old);
  assert.equal(JSON.parse(run('release','private')).releaseVersion,releaseBefore);
  const changed=buildCandidate('後版',rows);
  fs.writeFileSync(artifact,changed.js);
  assert.equal(JSON.parse(run('status')).counts.stale,1);
  assert.notEqual(lessonVersion(),old);
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:old}),/教材版本/);
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:lessonVersion()}),/對帳候選版本/);
  apply('stage',changed.stage);
  apply('verify',{edition:'private',id:1,lessonVersion:lessonVersion()});
  const {releaseVersion}=JSON.parse(run('release','private'));
  apply('finish',{edition:'private',releaseVersion,userApproval:'驗收通過'});
  assert.equal(JSON.parse(run('status')).phase,'done');
  fs.writeFileSync(path.join(tmp,'.course-batch','checkpoint.sqlite'),'bad');
  assert.throws(()=>run('status'));
  fs.unlinkSync(path.join(tmp,'.course-batch','checkpoint.sqlite'));
  assert.throws(()=>run('resume'),/找不到進度/);
});
