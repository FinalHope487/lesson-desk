'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash, randomInt } = require('node:crypto');
const { releaseEvidence, versionHash } = require('./course-release.cjs');
const root = path.resolve(__dirname, '..');
const templates = require('../docs/course-prompts.json');
const hash = s => createHash('sha256').update(s).digest('hex');
const version = 'deb7b6c4bc98e2548bd33ee35cb35e9346b325af6854a91e6e1d8098f6596e78';
const hints = {
  draft:'核對 A → outline-send', sendingA:'查原課綱對話，勿重送 → outline-link',
  outline:'等使用者確認完整課綱 → plan', plan:'預覽 B、確認清單 → approve',
  ready:'核對 B → send', sending:'查原對話，勿重送 → link',
  waiting:'讀取原對話 → result', retry:'首輪結束後核對原訊息 → regenerate',
  clicking:'核對原分支與點擊結果，勿再按 → clicked',
  blocked:'人工處理 → resolve', complete:'核對匯出與分支 → stage',
  staged:'逐篇畫面驗收 → verify', stale:'教材版本已變，或缺少版本／瀏覽器驗收證據，重新驗收 → verify',
  verified:'已驗證', reuse:'沿用',
  finish:'對帳、全站稽核與使用者驗收 → finish', done:'已結案'
};
function check(ok, message='步驟、欄位或授權不符；先查 status') {
  if (!ok) throw Error(message);
}
function str(x) { check(typeof x==='string' && x.trim()); return x; }
function url(x, project) {
  const m = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[^/?#\s]+)?\/c\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(str(x));
  check(m && m[1]===project,'對話網址或專案不符');
  return m[2];
}
function project(x) { check(/^g-p-[a-f0-9]{32}$/.test(str(x))); return x; }
function prompt(s,u) {
  return u ? templates.B.replace(/\{科目名稱\}|\{單元範圍\}/g,k=>k==='{科目名稱}'?u.course:u.range)
    : templates.A.replace('{課程範圍}',()=>s.scope);
}
function plan(outline, targets) {
  let course, number;
  const courses = new Set(), units = [];
  for (const block of str(outline).split(/(?=^#{2,3} )/m)) {
    if (!block.trim()) continue;
    const title = block.split(/\r?\n/)[0];
    if (title.startsWith('## ')) {
      check((!course || number>0) && block.trimEnd()===title);
      course=str(title.slice(3));
      check(!courses.has(course));
      courses.add(course);
      number=0;
      continue;
    }
    check(course && title.startsWith('### '+(++number)+'. ') && title.split('. ').slice(1).join('. ').trim());
    const range=block.replace(/(?:\r?\n)+$/,'');
    const parts=range.slice(title.length).split(/^涵蓋內容：[ \t]*\r?$/m);
    check(parts.length===2 && parts[0].trim() && parts[1].trim() &&
      !/^#/m.test(range.slice(title.length)) &&
      parts[1].trim().split(/\r?\n/).every(l=>!l.trim()||/^- \S/.test(l)), '課綱格式不明，請使用者確認完整單元');
    const t=targets[units.length];
    const u={id:units.length+1,course,title,range,project:project(t.project),state:'ready',tries:0,reads:0};
    if (t.reuse!==undefined) {
      u.cid=url(t.reuse,u.project); u.url=t.reuse; u.state='reuse';
    }
    units.push(u);
  }
  check(number && units.length===targets.length);
  return units;
}
const firstPass = s=>s.units.some(u=>['ready','sending'].includes(u.state)||(u.state==='waiting'&&!u.tries));
function currentState(unit,evidence) {
  if (unit.state!=='verified') return unit.state;
  return unit.lessonVersion && unit.lessonVersion===evidence?.lessonVersion(unit.edition,unit.cid) &&
    browserAccepted(unit,evidence,unit.lessonVersion) ? 'verified' : 'stale';
}
// 沒有 stageRun 的舊紀錄只供回查，不能充當本輪驗收。
function browserAccepted(unit,evidence,lessonVersion) {
  return Boolean(unit.stageRun) &&
    evidence.browserArtifactHash(unit.cid,unit.stageRun,lessonVersion)===unit.stageArtifactHash;
}

function deliveryEdition(s) {
  const editions=[...new Set(s.units.map(u=>u.edition).filter(Boolean))];
  return editions.length===1?editions[0]:s.deliveryEdition??'pages';
}

const deliveryKey=(edition,version)=>`${edition}:${version}`;

function releaseChecks(s,edition,evidence) {
  const pendingUnits=s.units.filter(u=>u.state!=='reuse' &&
    (u.edition!==edition || currentState(u,evidence)!=='verified')).map(u=>u.id);
  let release, releaseError;
  try { release=evidence?.release(edition); }
  catch(error) { releaseError=error.code??error.message; }
  const missingUnits=release?s.units.filter(u=>!release.ids.includes(u.cid)).map(u=>u.id):[];
  const mismatchedUnits=release?s.units.filter(u=>u.stageArtifactHash && !missingUnits.includes(u.id) &&
    u.stageArtifactHash!==evidence.artifactHash(edition,u.cid)).map(u=>u.id):[];
  const audits={};
  if (edition==='pages' && release) for (const target of ['local','online']) {
    const filename=`.course-batch/releases/${release.version}/course-browser-audit-${target}.json`;
    let state='missing', detail;
    try {
      const report=evidence.browserAudit(target,release.version);
      if (report) {
        if (report.version!==release.version) state='stale';
        else if (report.edition!==target || !Array.isArray(report.issues)) state='invalid';
        else if (report.issues.length) { state='failed'; detail=`${report.issues.length} 個問題`; }
        else if (report.checks?.catalog!==release.ids.length || report.checks?.lessons!==release.ids.length ||
            target==='online' && report.verifiedOnlineLessons!==release.ids.length) state='incomplete';
        else if (target==='local' && !evidence.offlineMatches()) state='offline_mismatch';
        else state='passed';
      }
    } catch(error) { state='invalid'; detail=error.code??error.message; }
    audits[target]={state,filename,...(state==='passed'?{lessons:release.ids.length}:{}),...(detail?{detail}:{})};
  }
  return {pendingUnits,release,releaseError,missingUnits,mismatchedUnits,audits};
}

// 目前採用的候選登記後才開的重匯。剛開或讀不出的重匯沒有 branch，無法排除屬於本分支。
const reimports=(unit,attempts,adoptedRun)=>attempts.filter(a=>(a.branch??unit.branch)===unit.branch &&
  a.run!==adoptedRun && a.startedAt>unit.stageAt);

function pendingImports(s,evidence) {
  return s.units.filter(u=>u.stageRun && ['staged','verified'].includes(u.state)).flatMap(u=>{
    try {
      const matches=reimports(u,evidence?.importAttempts?.(u.cid)??[],u.stageRun).map(({run,stage})=>({run,stage}));
      return matches.length?[{unit:u.id,branch:u.branch,matches}]:[];
    } catch(error) { return [{unit:u.id,branch:u.branch,invalid:[{error:error.code??error.message}]}]; }
  });
}

function requireDeliveryReady(s,e,evidence) {
  const edition=e.edition??deliveryEdition(s);
  check(['pages','private'].includes(edition),'交付類型不符');
  const {pendingUnits,release,missingUnits,mismatchedUnits,audits}=releaseChecks(s,edition,evidence);
  check(!mismatchedUnits.length,`正式教材與對帳候選不符：${mismatchedUnits.join('、')}`);
  check(!pendingImports(s,evidence).length,'仍有新開或無法確認的重匯，請先核對候選');
  check(!pendingUnits.length,'仍有篇目缺少本次交付版本的驗證');
  check(release && e.releaseVersion===release.version && !missingUnits.length,
    '交付版本不符，或正式目錄缺少篇目');
  if (edition==='pages') for (const [target,audit] of Object.entries(audits)) {
    check(audit.state==='passed',`需要相同版本、涵蓋全站且通過的${target==='local'?'離線入口':'公開站'}稽核（${audit.state}，${audit.filename}）`);
  }
  return edition;
}

function workflowStatus(s,evidence,units,item,edition=deliveryEdition(s)) {
  const gate=(step,state,next,details={})=>({step,totalSteps:23,state,next,...details});
  if (s.phase==='done') return s.aborted?gate(null,'aborted','本批已中止'):gate(23,'done','本批已結案');
  if (s.phase!=='batch') {
    const waiting=s.phase==='outline'||s.phase==='plan';
    return gate(null,waiting?'waiting_user':'unknown',hints[s.phase],{stepRange:[1,4]});
  }
  const pendingSource=units.filter(u=>['ready','sending','waiting','retry','clicking','blocked'].includes(u.state));
  if (pendingSource.length) {
    // The 23-step source workflow puts generation and its recovery in step 5.
    const step=['ready','sending','retry','clicking'].includes(item.state)?5:6;
    const retryAt=item.state==='ready'?s.nextSend:item.state==='waiting'?item.after:undefined;
    const wait=retryAt>Date.now();
    return gate(step,item.state==='blocked'?'blocked':wait?'waiting_time':'pending',
      wait?`等 ${new Date(retryAt).toISOString()} 再${item.state==='ready'?'核對並送出':'讀取原對話'}`:hints[item.state],
      {pendingUnits:pendingSource.map(u=>u.id),unit:item.id,...(wait?{retryAt}:{})});
  }
  const awaitingStage=units.filter(u=>u.state==='complete');
  if (awaitingStage.length) {
    const imports=awaitingStage.map(u=>{
      try {
        const attempts=evidence?.importAttempts?.(u.cid)??[];
        return {unit:u.id,branch:u.branch,
          matches:attempts.filter(a=>a.branch===u.branch).map(({run,stage})=>({run,stage})),
          invalid:attempts.filter(a=>a.stage==='blocked').map(({run,error})=>({run,error}))};
      } catch(error) { return {unit:u.id,branch:u.branch,matches:[],invalid:[{error:error.code??error.message}]}; }
    });
    return gate(null,'unknown',imports.some(u=>u.matches.length===0)
      ? '核對缺少目前分支證據的篇目，再保存或恢復來源擷取'
      : '核對目前分支的來源、匯出與候選，完成後登記 stage',
    {stepRange:[7,15],pendingUnits:awaitingStage.map(u=>u.id),imports});
  }
  const {pendingUnits,release,releaseError,missingUnits,mismatchedUnits,audits}=releaseChecks(s,edition,evidence);
  const details={edition,releaseVersion:release?.version,pendingUnits,audits,
    verifiedUnits:s.units.length-pendingUnits.length,totalUnits:s.units.length};
  const imports=pendingImports(s,evidence);
  if (imports.length) return gate(null,'pending_reimport','核對新開重匯的候選及分支，確認採用後登記 stage',
    {...details,stepRange:[12,15],pendingUnits:imports.map(u=>u.unit),imports});
  if (!release || missingUnits.length) return gate(null,'unknown','核對正式入口與目錄，再確認候選已整合',
    {...details,stepRange:[16,19],missingUnits,blocker:releaseError??'缺正式入口、教材目錄或本批篇目'});
  if (mismatchedUnits.length) return gate(18,'blocked','核對並整合與對帳候選一致的教材',
    {...details,pendingUnits:mismatchedUnits,blocker:'正式教材與對帳候選不符'});
  const local=audits.local;
  if (local?.state==='offline_mismatch') return gate(19,'blocked','同步離線入口，再執行離線稽核',details);
  if (local && local.state!=='passed') return gate(21,'blocked','補做本版本的離線全站稽核',details);
  if (pendingUnits.length) return gate(22,'pending','核對逐篇畫面證據並登記本版 verify',details);
  if (audits.online && audits.online.state!=='passed') return gate(23,'blocked','核對公開部署並補做本版本的全站稽核',details);
  const delivered=s.deliveries?.[deliveryKey(edition,release.version)];
  if (!delivered) return gate(23,'ready_to_deliver','先查是否已交付本版本；尚未交付才送出，並登記 deliver',details);
  if (delivered.withdrawn) return gate(23,'needs_revision','核對使用者指出的缺陷，修正後重新驗證與交付',details);
  if (!delivered.accepted) return gate(23,'waiting_user','等使用者驗收本版本，有回覆才登記 accept',details);
  return gate(23,'ready_to_finish','執行 finish 結案',details);
}
function change(s,e,now,delay,evidence) {
  const a=e.action;
  if(['result','clicked'].includes(a)) {
    check(/^(?:[1-9][0-9]*|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(str(e.branch)),
      '需要回覆 UUID 或正整數分支序號');
  }
  str(e.proof);
  if (a==='start') {
    check(!s||s.phase==='done','已有未完成批次');
    return {version,scope:str(e.scope),project:project(e.project),phase:'draft',units:[],approval:e.proof};
  }
  check(s && s.phase!=='done');
  const u=s.units.find(x=>x.id===e.id);
  const phase=p=>check(s.phase===p);
  const at=p=>check(s.phase==='batch' && u?.state===p);
  const match=unit=>check(e.text===prompt(s,unit),'訊息與固定模板不一致');
  const fresh=cid=>check(cid!==s.cid&&!s.units.some(v=>v.cid===cid),'重複對話');
  switch(a) {
    case 'outline-send': phase('draft'); match(); s.phase='sendingA'; break;
    case 'outline-link':
      phase('sendingA'); match(); s.cid=url(e.url,s.project); s.url=e.url; s.phase='outline'; break;
    case 'plan':
      check(['outline','plan'].includes(s.phase));
      s.units=plan(e.outline,e.targets);
      const ids=[s.cid,...s.units.filter(v=>v.cid).map(v=>v.cid)];
      check(new Set(ids).size===ids.length);
      s.outline=e.outline; s.confirmation=e.proof; s.phase='plan'; break;
    case 'approve': phase('plan'); s.batchApproval=e.proof; s.phase='batch'; break;
    case 'send':
      at('ready'); match(u);
      check(s.units.find(v=>v.state==='ready')===u&&!s.units.some(v=>v.state==='sending')&&now>=(s.nextSend||0));
      u.state='sending'; break;
    case 'link':
      at('sending'); match(u);
      const cid=url(e.url,u.project); fresh(cid);
      Object.assign(u,{cid,url:e.url,anchor:str(e.anchor),state:'waiting'});
      s.nextSend=now+delay; break;
    case 'unsent':
      check(e.confirmed===true && e.evidenceHash && str(e.userApproval));
      if(s.phase==='sendingA') s.phase='draft';
      else { at('sending'); u.state='ready'; }
      break;
    case 'read-error':
      at('waiting'); check(now>=(u.after||0));
      u.after=now+60000;
      if(++u.reads>=3) { u.state='blocked'; u.reason='read'; }
      break;
    case 'result':
      at('waiting'); check(now>=(u.after||0));
      check(!u.branch||u.branch===e.branch,'取回的不是目前分支');
      check(['complete','failed','partial','scope'].includes(e.result));
      u.branch=str(e.branch); u.reason=e.result;
      u.state=e.result==='complete'?'complete':e.result==='scope'||u.tries>=3?'blocked':'retry';
      break;
    case 'regenerate':
      at('retry'); match(u);
      check(!firstPass(s)&&u.tries<3&&e.url===u.url&&e.anchor===u.anchor&&e.branch===u.branch,
        '首輪未結束、次數用盡或原訊息／分支不符');
      u.tries++; u.state='clicking'; break;
    case 'clicked':
      at('clicking'); match(u);
      check(e.url===u.url && e.anchor===u.anchor && typeof e.clicked==='boolean');
      if(e.clicked) {
        check(e.branch.includes('-')===u.branch.includes('-'),'分支識別方式不可變更');
        const seen=u.previous??[];
        check(str(e.branch)!==u.branch&&!seen.includes(e.branch),'未見新分支，先核對畫面');
        u.previous=[...seen,u.branch];
        u.branch=e.branch; u.reads=0; u.state='waiting';
      } else {
        check(e.branch===u.branch&&e.evidenceHash&&str(e.userApproval));
        u.state=u.tries<3?'retry':'blocked';
      }
      break;
    case 'resolve':
      at('blocked'); check(e.confirmed===true);
      u.state='waiting'; break;
    case 'stage': {
      phase('batch');
      check(u && ['complete','staged','verified'].includes(u.state),'篇目尚未取得可對帳的回覆');
      check(e.branch===u.branch,'對帳分支與目前回覆不符');
      check(versionHash.test(e.artifactHash??'') && typeof e.run==='string','需要對帳 run 和候選版本');
      const audit=evidence?.stageAudit(u.cid,e.run);
      check(audit?.branch===u.branch,'對帳分支與目前回覆不符');
      check(audit.artifactHash===e.artifactHash,'對帳與候選版本不符');
      check(!audit.issues.length,`來源對帳未通過：${JSON.stringify(audit.issues.slice(0,5))}（共 ${audit.issues.length} 項）`);
      // 改採用的候選若不比未處理的重匯新，沿用原基準，讓那次重匯繼續待辦。
      const attempts=u.stageRun ? evidence.importAttempts?.(u.cid)??[] : [];
      const adopted=attempts.find(a=>a.run===e.run)?.startedAt;
      const unhandled=reimports(u,attempts,e.run).some(a=>!(a.startedAt<=adopted));
      Object.assign(u,{state:'staged',stageArtifactHash:e.artifactHash,stageRun:e.run,stageAt:unhandled?u.stageAt:now});
      delete u.lessonVersion;
      delete u.edition;
      break;
    }
    case 'verify': {
      phase('batch');
      check(u && ['staged','verified'].includes(u.state),'篇目尚未到可驗證階段');
      const edition=e.edition??'pages';
      check(['pages','private'].includes(edition),'交付類型不符');
      check(versionHash.test(e.lessonVersion??'') && e.lessonVersion===evidence?.lessonVersion(edition,u.cid),
        '教材版本與驗證證據不符；請查單篇 status');
      if (u.stageArtifactHash) check(u.stageArtifactHash===evidence.artifactHash(edition,u.cid),
        '正式教材與對帳候選版本不符；請先更新對帳');
      check(browserAccepted(u,evidence,e.lessonVersion),
        '同一候選缺少本版本的瀏覽器驗收紀錄；請先 stage，並在該次匯入登記 build 與帶 lessonVersion 的 browser');
      check(evidence.sourceParity(edition,u.cid),
        `這個版本還沒有和原頁比對通過；先執行 ${edition==='private'?'node tools/source-parity.cjs --private --record --lesson=':'node tools/finish-lesson.cjs '}${u.cid}`);
      Object.assign(u,{state:'verified',edition,lessonVersion:e.lessonVersion});
      break;
    }
    case 'deliver':
    case 'accept':
    case 'finish': {
      phase('batch');
      const edition=requireDeliveryReady(s,e,evidence);
      const key=deliveryKey(edition,e.releaseVersion);
      const delivered=s.deliveries?.[key];
      check(!delivered?.withdrawn,'這個版本已退回，請先修正並交付新版');
      if (a==='deliver') {
        check(!delivered,'本版本已交付，勿重複送出');
        (s.deliveries??={})[key]={};
        s.deliveryEdition=edition;
      } else {
        check(delivered,'需先登記本版本的交付');
        if (a==='accept') {
          check(!delivered.accepted,'本版本已登記驗收');
          check(typeof e.userApproval==='string' && e.userApproval.trim(),'需要使用者驗收原話');
          delivered.accepted=true;
        } else {
          check(delivered.accepted,'缺少本版本的使用者驗收，先登記 accept');
          s.phase='done';
        }
      }
      break;
    }
    case 'withdraw': {
      phase('batch');
      const delivered=s.deliveries?.[deliveryKey(e.edition??deliveryEdition(s),e.releaseVersion)];
      check(delivered, '缺少可退回的交付版本');
      check(!delivered.withdrawn,'此版本已退回');
      delivered.withdrawn=true;
      break;
    }
    case 'abort':
      check(e.confirmed===true && str(e.userApproval));
      s.aborted=s.phase; s.phase='done'; break;
    default: throw Error('未知操作');
  }
  if(u) u.last=e.proof;
  return s;
}

function brief(u,evidence,active) {
  if(!u) return;
  const {range,...rest}=u;
  const state=active?currentState(u,evidence):u.state;
  return {...rest,state,next:hints[state]};
}
function status(s,rev,evidence,edition) {
  if(!s) return {rev,next:'無批次；續跑時勿重新 start'};
  const counts={};
  const active=s.phase==='batch';
  const units=s.units.map(u=>brief(u,evidence,active));
  for(const u of units) counts[u.state]=(counts[u.state]||0)+1;
  const order=['sending','clicking','ready','waiting','retry','blocked','complete','staged','stale'];
  const item=active ? order.map(p=>units.find(u=>u.state===p)).find(Boolean) : undefined;
  const workflow=workflowStatus(s,evidence,units,item,edition);
  return {rev,phase:s.phase,scope:s.scope.slice(0,80),project:s.project,url:s.url,counts,
    nextSend:s.nextSend,next:workflow.next,item,workflow};
}
function worktreeStatus() {
  const listing=execFileSync('git',['worktree','list','--porcelain','-z'],{cwd:root,encoding:'utf8'});
  const worktrees=[];
  for (const record of listing.split('\0\0')) {
    const [location,...fields]=record.split('\0');
    if (!location || fields.includes('bare')) continue;
    const checkout=location.slice('worktree '.length);
    const branch=fields.find(field=>field.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length)??null;
    worktrees.push(checkoutStatus(checkout,branch));
  }
  const archiveDir=path.join(root,'.course-batch','worktree-archive');
  const manifestPath=path.join(archiveDir,'archive-manifest.json');
  try {
    const entries=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
    const archives=Object.entries(entries).map(([name,entry])=>{
      check(/^[a-z0-9][a-z0-9-]*$/.test(name) && typeof entry?.branch==='string','封存清單項目無效');
      return checkoutStatus(path.join(archiveDir,name),entry.branch);
    });
    return {worktrees,archives};
  } catch (error) {
    if (error.code==='ENOENT' && error.path===manifestPath) return {worktrees,archives:[]};
    return {worktrees,archiveError:error.message};
  }
}

function checkoutStatus(checkout,branch) {
  try {
    check(fs.statSync(checkout).isDirectory(),'工作副本不是目錄');
    const {rev,phase,scope,counts,workflow,next}=main(['status'],checkout,summary=>summary);
    return {path:checkout,branch,rev,phase,scope,counts,workflow:workflow??{state:'no_batch',next}};
  } catch (error) {
    return {path:checkout,branch,workflow:{state:'unavailable',next:'查明該副本的讀取錯誤'},error:error.message};
  }
}

function main([cmd,arg,editionArg],checkout=root,print=x=>console.log(JSON.stringify(x))) {
  if(cmd==='status'&&arg==='all'&&!editionArg) return print(worktreeStatus());
  const dir=path.join(checkout,'.course-batch');
  const file=path.join(dir,'checkpoint.sqlite');
  if(cmd==='resume'&&!fs.existsSync(dir)) return;
  const DatabaseSync=process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  check(DatabaseSync && Number(process.versions.node.split('.')[0])>=24,'需要 Node 24 以上並啟用內建 SQLite');
  check(hash(JSON.stringify(templates))===version,'模板變動，停止送出');
  const write=cmd==='apply';
  const e=write?JSON.parse(fs.readFileSync(arg,'utf8')):null;
  const evidence=releaseEvidence(checkout);
  if(!fs.existsSync(file)) {
    if(cmd==='status'&&!fs.existsSync(dir)) return print(status(null,0));
    check(write&&e.action==='start'&&e.rev===0&&!fs.existsSync(dir),'找不到進度；請確認工作副本或恢復備份');
    change(null,e);
    fs.mkdirSync(dir);
  }
  const db=new DatabaseSync(file,{readOnly:!write,timeout:3000});
  try {
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN');
    if(write&&e.action==='start'&&e.rev===0)
      db.exec('CREATE TABLE events (rev INTEGER PRIMARY KEY, record TEXT NOT NULL); CREATE TABLE head (data TEXT NOT NULL, digest TEXT NOT NULL)');
    const {rev}=db.prepare('SELECT coalesce(max(rev),0) AS rev FROM events').get();
    const row=db.prepare('SELECT * FROM head').get();
    check(rev?row&&hash(rev+row.data)===row.digest:write&&!row,'進度損壞，停止操作');
    const s=row&&JSON.parse(row.data);
    check(!s||s.version===version,'批次模板版本不符');
    if(write) {
      check(e.rev===rev,'進度已變動，重新查 status；不要重放動作');
      if(e.action==='unsent'||(e.action==='clicked'&&e.clicked===false)) {
        check(/^[a-z0-9_-]+\.png$/i.test(str(e.evidence)));
        const screenshot=path.join(dir,e.evidence);
        check(fs.lstatSync(screenshot).isFile());
        const bytes=fs.readFileSync(screenshot);
        check(bytes.length>32&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a');
        e.evidenceHash=hash(bytes);
      }
      const now=Date.now(), next=change(s,e,now,randomInt(30,61)*1000,evidence);
      const data=JSON.stringify(next);
      const summary=status(next,rev+1,evidence);
      const {text,...event}=e;
      db.prepare('INSERT INTO events VALUES (?,?)').run(rev+1,JSON.stringify({...event,now,textHash:text&&hash(text)}));
      db.exec('DELETE FROM head');
      db.prepare('INSERT INTO head VALUES (?,?)').run(data,hash((rev+1)+data));
      db.exec('COMMIT');
      return print(summary);
    }
    const u=s.units.find(v=>String(v.id)===arg);
    if(cmd==='resume') {
      if(s.phase!=='done') {
        const {workflow,item}=status(s,rev,evidence);
        const position=workflow.step?`第 ${workflow.step}/${workflow.totalSteps} 步`:`第 ${workflow.stepRange.join('–')}/${workflow.totalSteps} 步，精確關卡待確認`;
        const pending=workflow.pendingUnits?.length?`待處理 ${workflow.pendingUnits.join('、')}。`:'';
        console.log(`講義批次 rev=${rev}，${position}。${pending}${item?`單元=${item.id} 重試=${item.tries}/3。`:''}${workflow.next}。詳細：node tools/course-batch.cjs status；勿自動重送。`);
      }
      return;
    }
    if(cmd==='status'&&!arg) return print(status(s,rev,evidence));
    if(cmd==='status'&&['pages','private'].includes(arg)&&!editionArg) return print(status(s,rev,evidence,arg));
    if(cmd==='status'&&u) {
      const edition=editionArg??u.edition??'pages';
      check(['pages','private'].includes(edition),'交付類型不符');
      return print({rev,phase:s.phase,...brief(u,evidence,s.phase==='batch'),currentLessonVersion:evidence.lessonVersion(edition,u.cid)});
    }
    if(cmd==='release') {
      const edition=arg??'pages';
      check(['pages','private'].includes(edition),'交付類型不符');
      const release=evidence.release(edition);
      check(release,'缺少交付入口或教材目錄');
      return print({edition,releaseVersion:release.version,lessons:release.ids.length});
    }
    if(cmd==='list') return print(s.units.map(v=>[v.id,v.course,v.title,v.project,brief(v,evidence,s.phase==='batch').state,v.tries]));
    if(cmd==='prompt'&&(arg==='A'||u)) return process.stdout.write(prompt(s,u));
    if(cmd==='event') {
      const found=db.prepare('SELECT record FROM events WHERE rev=?').get(Number(arg));
      check(found); return print(JSON.parse(found.record));
    }
    throw Error('用法：status [all | pages或private | id [pages或private]] | release [pages或private] | list | prompt A或id | event rev | apply JSON檔');
  } finally { db.close(); }
}
module.exports={change,prompt,status};
if(require.main===module) {
  try { main(process.argv.slice(2)); }
  catch(err) { console.error(err.message); process.exitCode=1; }
}
