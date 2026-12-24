const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {change,prompt,status}=require('./course-batch.cjs');
const { auditReportPath, releaseEvidence }=require('./course-release.cjs');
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
const browserPassed=()=>stagedProof.artifactHash;
test('接手摘要指出首次缺證據的關卡，同時保留後續已通過的稽核',()=>{
  const releaseVersion='c'.repeat(64);
  const ids=[1,2].map(i=>url(i).split('/').at(-1));
  const readyReport=edition=>({edition,version:releaseVersion,issues:[],verifiedOnlineLessons:2,checks:{catalog:2,lessons:2}});
  let local=readyReport('local'), online=readyReport('online'), lessonVersion='a'.repeat(64);
  let artifact=stagedProof.artifactHash;
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>artifact,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true,
    release:()=>({version:releaseVersion,ids}), offlineMatches:()=>true,
    browserAudit:edition=>edition==='local'?local:online};
  const {s,act,send}=fixture(2,evidence);
  const read=()=>status(s,48,evidence).workflow;
  assert.equal(read().step,5);
  for(const id of [1,2]) {
    send(id);
    act('result',{id,result:'complete',branch:'1'});
  }
  assert.equal(read().state,'unknown');
  assert.deepEqual(read().stepRange,[7,15]);
  for(const id of [1,2]) {
    act('stage',{...stagedProof,id});
    act('verify',{id,lessonVersion});
  }
  artifact='d'.repeat(64);
  assert.equal(read().step,18);
  assert.deepEqual(read().pendingUnits,[1,2]);
  assert.throws(()=>act('deliver',{releaseVersion}),/對帳候選/);
  artifact=stagedProof.artifactHash;
  local=null;
  assert.equal(read().audits.local.state,'missing');
  assert.equal(read().step,21);
  local=readyReport('local');
  online={...readyReport('online'),version:'d'.repeat(64)};
  assert.equal(read().audits.online.state,'stale');
  assert.throws(()=>act('deliver',{releaseVersion}),/公開站/);
  online=readyReport('online');
  assert.equal(read().state,'ready_to_deliver');
  assert.throws(()=>act('finish',{releaseVersion,userApproval:'驗收通過'}),/交付/);
  act('deliver',{releaseVersion});
  assert.equal(read().state,'waiting_user');
  assert.throws(()=>act('deliver',{releaseVersion}),/已交付/);
  assert.throws(()=>act('accept',{releaseVersion:'d'.repeat(64),userApproval:'驗收通過'}),/版本/);
  act('accept',{releaseVersion,userApproval:'驗收通過'});
  assert.equal(read().state,'ready_to_finish');
  lessonVersion='b'.repeat(64);
  assert.equal(read().step,22);
  assert.deepEqual(read().pendingUnits,[1,2]);
  assert.equal(read().audits.online.state,'passed');
  assert.throws(()=>act('finish',{releaseVersion}),/驗證/);
  lessonVersion='a'.repeat(64);
  act('withdraw',{releaseVersion,proof:'使用者指出 U1 仍有缺陷'});
  assert.equal(read().state,'needs_revision');
  assert.throws(()=>act('finish',{releaseVersion}),/修正/);
});

test('恢復較早交付版本時，交付與退回紀錄仍屬於原版本',()=>{
  const first='a'.repeat(64), second='b'.repeat(64);
  let releaseVersion=first;
  const lessonVersion='c'.repeat(64);
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true,
    release:()=>({version:releaseVersion,ids:[url(1).split('/').at(-1)]})};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'}); act('stage',stagedProof);
  act('verify',{edition:'private',lessonVersion});
  act('deliver',{releaseVersion}); act('withdraw',{releaseVersion});
  releaseVersion=second;
  act('deliver',{releaseVersion});
  releaseVersion=first;
  assert.equal(status(s,48,evidence).workflow.state,'needs_revision');
  assert.throws(()=>act('deliver',{releaseVersion}),/修正/);
});

test('選定的候選仍有效時，新開的同分支重匯也要顯示並阻擋交付',()=>{
  const releaseVersion='a'.repeat(64), lessonVersion='b'.repeat(64);
  let imports=[];
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true,importAttempts:()=>imports,
    release:()=>({version:releaseVersion,ids:[url(1).split('/').at(-1)]})};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'}); act('stage',stagedProof);
  act('verify',{edition:'private',lessonVersion});
  imports=[{run:stagedProof.run,branch:'1',stage:'browser',startedAt:Infinity},
    {run:'wrong-branch',branch:'2',stage:'build',startedAt:Infinity}];
  assert.equal(status(s,48,evidence).workflow.state,'ready_to_deliver');
  imports.push({run:'redo',branch:'1',stage:'build',startedAt:Infinity});
  const workflow=status(s,48,evidence).workflow;
  assert.equal(workflow.state,'pending_reimport');
  assert.equal(workflow.imports[0].matches[0].run,'redo');
  assert.throws(()=>act('deliver',{releaseVersion}),/重匯/);
});

test('剛開、還沒有來源或讀不出分支的重匯也阻擋交付',()=>{
  const releaseVersion='a'.repeat(64), lessonVersion='b'.repeat(64);
  let imports=[];
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true,
    importAttempts:()=>imports,release:()=>({version:releaseVersion,ids:[url(1).split('/').at(-1)]})};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'}); act('stage',stagedProof);
  act('verify',{edition:'private',lessonVersion});
  for(const stage of ['waiting-source','blocked']) {
    imports=[{run:'redo',stage,startedAt:Infinity}];
    assert.equal(status(s,48,evidence).workflow.state,'pending_reimport',stage);
    assert.throws(()=>act('deliver',{releaseVersion}),/重匯/);
  }
});

test('同一候選沒有瀏覽器驗收紀錄時不能登記 verify',()=>{
  const lessonVersion='b'.repeat(64);
  let accepted=null, parity=false;
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:()=>accepted,sourceParity:()=>parity};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'}); act('stage',stagedProof);
  assert.throws(()=>act('verify',{edition:'private',lessonVersion}),/瀏覽器/);
  accepted='c'.repeat(64);
  assert.throws(()=>act('verify',{edition:'private',lessonVersion}),/瀏覽器/);
  accepted=stagedProof.artifactHash;
  assert.throws(()=>act('verify',{edition:'private',lessonVersion}),/和原頁比對通過/);
  parity=true;
  act('verify',{edition:'private',lessonVersion});
  assert.equal(s.units[0].state,'verified');
});

test('換掉該篇引用的圖片會讓單篇版本改變，無關圖片不影響',t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'batch-media-'));
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const id=url(1).split('/').at(-1);
  const write=(name,data)=>{
    fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
    fs.writeFileSync(path.join(root,name),data);
  };
  write('index.html',`<script id="course-catalog" type="application/json">${JSON.stringify({conversations:[{conversationId:id}]})}</script>`);
  const record=JSON.stringify({conversationId:id,messages:[{text:`![圖](course-media/${id}/1.png)\n\n\`\`\`lesson-image\n{"src":"course-media/${id}/2.png"}\n\`\`\``}]});
  write(`course-content/${id}.js`,`document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(record)});\n`);
  for(const name of ['1.png','2.png','other.png']) write(`course-media/${id}/${name}`,'old');
  const version=()=>releaseEvidence(root).lessonVersion('pages',id);
  const first=version();
  write(`course-media/${id}/other.png`,'new');
  assert.equal(version(),first);
  for(const name of ['1.png','2.png']) {
    const before=version();
    write(`course-media/${id}/${name}`,'new');
    assert.notEqual(version(),before,name);
  }
});

test('公開與私有入口的 HTML 呈現改變使單篇版本失效，新增無關目錄資料不影響',t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'batch-template-'));
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const id=url(1).split('/').at(-1), other=url(2).split('/').at(-1);
  const item={conversationId:id,title:'原教材'};
  const template='<meta name="viewport" content="width=device-width"><nav>導覽</nav><form>註記</form><button>匯出</button>';
  const html=(body,conversations)=>body+'<script id="course-catalog" type="application/json">'+
    JSON.stringify({expected:conversations.length,projects:[],conversations,deferred:true})+'</script>\n';
  for(const [edition,folder,page] of [['pages',root,'index.html'],['private',path.join(root,'local-handouts'),'library.html']]) {
    const entry=path.join(folder,page);
    fs.mkdirSync(path.join(folder,'course-content'),{recursive:true});
    fs.writeFileSync(path.join(folder,'course-content',id+'.js'),'fixture');
    fs.writeFileSync(entry,html(template,[item]));
    const version=()=>releaseEvidence(root).lessonVersion(edition,id);
    const first=version();
    assert.match(first,/^[a-f0-9]{64}$/);
    const expanded=[item,{conversationId:other,title:'新增教材'}];
    fs.writeFileSync(entry,html(template,expanded));
    assert.equal(version(),first,edition);
    fs.writeFileSync(entry,html(template,expanded).replace(/\n/g,'\r\n'));
    assert.equal(version(),first,edition);
    for(const [before,after] of [['width=device-width','width=800'],['導覽','新版導覽'],['註記','新版註記'],['匯出','新版匯出']]) {
      fs.writeFileSync(entry,html(template.replace(before,after),expanded));
      assert.notEqual(version(),first,edition+': '+before);
    }
    fs.writeFileSync(entry,html(template,[{...item,title:'修改原教材'}]));
    assert.notEqual(version(),first,edition);
    fs.writeFileSync(entry,html(template,[item]));
    assert.equal(version(),first,edition);
  }
});

test('重跑舊候選不能清掉未處理的重匯，改採用更新的候選才解除',()=>{
  const lessonVersion='b'.repeat(64);
  let imports=[];
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true,
    importAttempts:()=>imports};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'}); act('stage',stagedProof);
  const adopted=s.units[0].stageAt;
  imports=[{run:stagedProof.run,branch:'1',stage:'browser',startedAt:adopted-2},
    {run:'older',branch:'1',stage:'browser',startedAt:adopted-1},
    {run:'redo',stage:'waiting-source',startedAt:adopted+1}];
  const pending=()=>{ act('verify',{edition:'private',lessonVersion}); return status(s,48,evidence).workflow.state; };
  for(const run of [stagedProof.run,'older']) {
    act('stage',{...stagedProof,run});
    assert.equal(pending(),'pending_reimport',run);
  }
  imports.push({run:'newer',branch:'1',stage:'browser',startedAt:adopted+2});
  act('stage',{...stagedProof,run:'newer'});
  assert.notEqual(pending(),'pending_reimport');
});

test('沒有對帳 run 的舊紀錄可讀，但不能充當本輪驗收',()=>{
  const lessonVersion='b'.repeat(64);
  const evidence={stageAudit:()=>({branch:'1',artifactHash:stagedProof.artifactHash,issues:[]}),
    artifactHash:()=>stagedProof.artifactHash,lessonVersion:()=>lessonVersion,browserArtifactHash:browserPassed,sourceParity:()=>true};
  const {s,act,send}=fixture(1,evidence);
  send(1); act('result',{result:'complete',branch:'1'});
  Object.assign(s.units[0],{state:'verified',edition:'private',lessonVersion});
  assert.equal(status(s,48,evidence).counts.stale,1);
  assert.throws(()=>act('verify',{edition:'private',lessonVersion}),/瀏覽器/);
});

test('摘要分辨生成恢復以及仍需等待的讀取重試',()=>{
  const {s}=fixture(1);
  s.units[0].state='clicking';
  assert.equal(status(s,48).workflow.step,5);
  assert.match(status(s,48).workflow.next,/勿再按/);
  s.units[0].state='waiting';
  s.units[0].after=Date.now()+60000;
  assert.equal(status(s,48).workflow.state,'waiting_time');
  assert.equal(status(s,48).workflow.retryAt,s.units[0].after);
});

test('只讀取固定版本的完整稽核報告，舊公開報告不充當本次交付證據',t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'batch-report-'));
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const releaseVersion='c'.repeat(64);
  const file=auditReportPath(root,releaseVersion,'online');
  const evidence=releaseEvidence(root);
  fs.mkdirSync(path.join(root,'reports'));
  fs.writeFileSync(path.join(root,'reports','course-browser-audit-online.json'),'{}');
  assert.equal(evidence.browserAudit('online',releaseVersion),null);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const report={edition:'online',version:releaseVersion};
  fs.writeFileSync(file,JSON.stringify(report));
  assert.deepEqual(evidence.browserAudit('online',releaseVersion),report);
  assert.throws(()=>auditReportPath(root,'../reports','online'),/版本/);
});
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
    browserArtifactHash:browserPassed,sourceParity:()=>true,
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
  assert.throws(()=>act('finish',{...finish,releaseVersion:onlineVersion}),/版本/);
  assert.throws(()=>act('finish',finish),/離線入口/);
  offlineMatches=true;
  assert.throws(()=>act('finish',finish),/公開站/);
  onlineVersion=releaseVersion;
  act('deliver',{releaseVersion});
  assert.throws(()=>act('finish',{releaseVersion}),/使用者/);
  assert.throws(()=>act('accept',{releaseVersion}),/使用者/);
  act('accept',finish);
  act('finish',{releaseVersion});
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
  for(const f of ['docs/course-prompts.json','tools/course-batch.cjs','tools/course-release.cjs','tools/course-quality.cjs','tools/course-import.cjs',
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
  const checkpoint=path.join(tmp,'.course-batch','checkpoint.sqlite');
  const draft=fs.readFileSync(checkpoint);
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
  const messageId='00000000-0000-0000-0000-0000000000a2';
  const source=JSON.stringify({conversationId:id,branch:'2',assistantId:messageId,sourceUrl:'https://chatgpt.com/c/'+id,
    observations:[{checklistKey:'section',kind:'text',sourceNeedle:'答'}],
    messages:[{id:'00000000-0000-0000-0000-0000000000a1',role:'user',text:'問',blocks:[]},{id:messageId,role:'assistant',text:'答',
    blocks:[{assets:[],controls:[{role:'button'}]}]}]});
  fs.writeFileSync(path.join(dir,'source-capture.json'),source);
  const digest=text=>createHash('sha256').update(text).digest('hex');
  function buildCandidate(text, rows) {
    const record={conversationId:id,messages:[{id:messageId,role:'assistant',text}]};
    const js=`document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});\n`;
    const artifactHash=digest(js);
    fs.writeFileSync(path.join(dir,'candidate.js'),js);
    fs.writeFileSync(path.join(dir,'reconciliation.json'),JSON.stringify({branch:'2',sourceHash:digest(source),artifact:'candidate.js',artifactHash,rows}));
    return {js,record:JSON.stringify(record),stage:{branch:'2',id:1,run:'capture-2',artifactHash}};
  }
  // 在同一嘗試目錄登記建置與瀏覽器驗收。
  function accept({js,record}) {
    fs.writeFileSync(path.join(dir,'candidate.json'),record);
    const checklist=JSON.stringify({conversationId:id,assistantId:messageId,branch:'2',mode:'new',pending:[],items:[{key:'section',location:'章節',kind:'text',sourceNeedle:'答',expected:'答'}]});
    fs.writeFileSync(path.join(dir,'source-checklist.json'),checklist);
    const observed=[{key:'section',actual:'答'}];
    const proof={checklistHash:digest(checklist),observations:{desktop:observed,narrow:observed},branch:'2',sourceHash:digest(source),candidateHash:digest(record),artifact:'candidate.js',artifactHash:digest(js),proof:'測試證據',
      checks:{sourceMatch:true,desktop:true,narrow:true,interactions:true,savedWork:true},pending:[],lessonVersion:lessonVersion()};
    for(const gate of ['build','browser']) fs.writeFileSync(path.join(dir,gate+'.json'),JSON.stringify(proof));
  }
  // 和原頁比對通過的登記，綁當下的單篇版本
  function matchSource() {
    fs.mkdirSync(path.join(privateRoot,'reports'),{recursive:true});
    fs.writeFileSync(path.join(privateRoot,'reports','source-parity.json'),JSON.stringify({[id]:{lesson:lessonVersion()}}));
  }
  const rows=[{key:messageId+':0:control:0',classification:'decorative-excluded',proof:'原頁宿主控制'}];
  const incomplete=buildCandidate('初版',[]);
  assert.throws(()=>apply('stage',incomplete.stage),/source-unmapped/);
  const initial=buildCandidate('初版',rows);
  apply('stage',initial.stage);
  fs.writeFileSync(artifact,initial.js);
  const lessonVersion=()=>JSON.parse(run('status','1','private')).currentLessonVersion;
  const old=lessonVersion();
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:old}),/瀏覽器/);
  accept(initial);
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:old}),/和原頁比對通過/);
  matchSource();
  apply('verify',{edition:'private',id:1,lessonVersion:old});
  assert.equal(JSON.parse(run('status')).counts.verified,1);
  const runtime=path.join(privateRoot,'reader.js');
  fs.writeFileSync(runtime,'new renderer');
  assert.notEqual(lessonVersion(),old);
  assert.equal(JSON.parse(run('status')).counts.stale,1);
  fs.writeFileSync(runtime,'fixture');
  const privateEntry=path.join(privateRoot,'library.html');
  const originalEntry=fs.readFileSync(privateEntry,'utf8');
  fs.writeFileSync(privateEntry,originalEntry+'<button>新版匯出</button>');
  assert.notEqual(lessonVersion(),old);
  assert.equal(JSON.parse(run('status')).counts.stale,1);
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:lessonVersion()}),/瀏覽器/);
  fs.writeFileSync(privateEntry,originalEntry);
  assert.equal(lessonVersion(),old);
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
  accept(changed);
  matchSource();
  apply('verify',{edition:'private',id:1,lessonVersion:lessonVersion()});
  // 呈現版本改變後，舊的瀏覽器紀錄不能充當新版驗收；補登後新舊版本各自有效。
  const inspected=lessonVersion();
  fs.writeFileSync(runtime,'redesigned renderer');
  const redesigned=lessonVersion();
  assert.throws(()=>apply('verify',{edition:'private',id:1,lessonVersion:redesigned}),/瀏覽器/);
  const proofFile=path.join(tmp,'proof.json');
  fs.writeFileSync(proofFile,JSON.stringify({...JSON.parse(fs.readFileSync(path.join(dir,'browser.json'),'utf8')),lessonVersion:redesigned}));
  const record=()=>spawnSync(process.execPath,['tools/course-import.cjs','record',id,'capture-2','browser',proofFile],{cwd:tmp,encoding:'utf8'});
  assert.equal(record().status,0);
  assert.equal(record().status,1,'同一版本不能重複登記');
  matchSource();
  apply('verify',{edition:'private',id:1,lessonVersion:redesigned});
  fs.writeFileSync(runtime,'fixture');
  assert.equal(lessonVersion(),inspected);
  matchSource();
  apply('verify',{edition:'private',id:1,lessonVersion:inspected});
  const {releaseVersion}=JSON.parse(run('release','private'));
  const before=JSON.parse(run('status'));
  assert.equal(before.workflow.state,'ready_to_deliver');
  assert.equal(JSON.parse(run('status')).rev,before.rev);
  assert.match(run('resume'),/第 23\/23 步.*交付/);
  // 以真實檔案確認：讀不出來的新重匯、事後失效的驗收證據都不能交付。
  const workflowState=()=>JSON.parse(run('status')).workflow.state;
  const redo=path.join(tmp,'.course-batch','imports',id,'capture-3');
  for(const [name,files] of [['尚未取得來源',{}],['來源損壞',{'source-capture.json':'{'}],['候選損壞',{'source-capture.json':source,'candidate.json':'{'}]]) {
    fs.mkdirSync(redo);
    for(const [file,data] of Object.entries(files)) fs.writeFileSync(path.join(redo,file),data);
    assert.equal(workflowState(),'pending_reimport',name);
    assert.throws(()=>apply('deliver',{edition:'private',releaseVersion}),/重匯/,name);
    fs.rmSync(redo,{recursive:true});
  }
  for(const file of ['browser.json','candidate.json']) {
    const target=path.join(dir,file), original=fs.readFileSync(target);
    fs.writeFileSync(target,'{');
    assert.notEqual(workflowState(),'ready_to_deliver',file);
    assert.equal(JSON.parse(run('status')).counts.verified,undefined,file);
    assert.throws(()=>apply('deliver',{edition:'private',releaseVersion}),/驗證/,file);
    fs.writeFileSync(target,original);
  }
  assert.equal(workflowState(),'ready_to_deliver');
  apply('deliver',{edition:'private',releaseVersion});
  assert.equal(JSON.parse(run('status')).workflow.state,'waiting_user');
  apply('accept',{edition:'private',releaseVersion,userApproval:'驗收通過'});
  assert.equal(JSON.parse(run('status')).workflow.state,'ready_to_finish');
  apply('finish',{edition:'private',releaseVersion});
  assert.equal(JSON.parse(run('status')).phase,'done');
  const git=(...args)=>{
    const result=spawnSync('git',args,{cwd:tmp,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr||String(result.error));
  };
  git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false',
    'commit','-q','--allow-empty','-m','fixture');
  const empty=path.join(tmp,'工作區 空白');
  const broken=path.join(tmp,'工作區 損壞');
  git('worktree','add','-q','-b','empty',empty);
  git('worktree','add','-q','-b','broken',broken);
  fs.mkdirSync(path.join(broken,'.course-batch'));
  const bytes=fs.readFileSync(checkpoint);
  const {worktrees}=JSON.parse(run('status','all'));
  assert.equal(worktrees.length,3);
  assert.equal(worktrees.find(entry=>entry.phase==='done').workflow.state,'done');
  assert.equal(worktrees.find(entry=>entry.branch==='empty').workflow.state,'no_batch');
  const unavailable=worktrees.find(entry=>entry.branch==='broken');
  assert.equal(unavailable.workflow.state,'unavailable');
  assert.match(unavailable.error,/找不到進度/);
  assert.deepEqual(fs.readFileSync(checkpoint),bytes);
  assert.equal(fs.existsSync(path.join(empty,'.course-batch')),false);
  fs.mkdirSync(path.join(empty,'.course-batch'));
  fs.writeFileSync(path.join(empty,'.course-batch','checkpoint.sqlite'),draft);
  const other=JSON.parse(run('status','all')).worktrees.find(entry=>entry.branch==='empty');
  assert.equal(other.phase,'draft');
  assert.equal(other.rev,1);
  assert.equal(path.relative(fs.realpathSync(other.path),fs.realpathSync(empty)),'');
  const archives=path.join(tmp,'.course-batch','worktree-archive');
  fs.mkdirSync(path.join(archives,'former','.course-batch'),{recursive:true});
  fs.writeFileSync(path.join(archives,'former','.course-batch','checkpoint.sqlite'),draft);
  const archiveManifest=path.join(archives,'archive-manifest.json');
  fs.writeFileSync(archiveManifest,JSON.stringify({former:{branch:'archived-branch'}}));
  const archived=JSON.parse(run('status','all'));
  assert.equal(archived.worktrees.length,3);
  assert.equal(archived.archives.length,1);
  assert.equal(archived.archives[0].rev,1);
  assert.equal(archived.archives[0].branch,'archived-branch');
  fs.writeFileSync(archiveManifest,'invalid');
  const damagedArchive=JSON.parse(run('status','all'));
  assert.equal(damagedArchive.worktrees.length,3);
  assert.match(damagedArchive.archiveError,/JSON/);
  fs.writeFileSync(path.join(tmp,'.course-batch','checkpoint.sqlite'),'bad');
  assert.throws(()=>run('status'));
  fs.unlinkSync(path.join(tmp,'.course-batch','checkpoint.sqlite'));
  assert.throws(()=>run('resume'),/找不到進度/);
});
