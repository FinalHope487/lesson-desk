'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomInt } = require('node:crypto');
const { releaseEvidence, versionHash } = require('./course-release.cjs');
const root = path.resolve(__dirname, '..');
const templates = require('../docs/course-prompts.json');
const hash = s => createHash('sha256').update(s).digest('hex');
const version = 'deb7b6c4bc98e2548bd33ee35cb35e9346b325af6854a91e6e1d8098f6596e78';
const dir = path.join(root, '.course-batch');
const file = path.join(dir, 'checkpoint.sqlite');
const hints = {
  draft:'核對 A → outline-send', sendingA:'查原課綱對話，勿重送 → outline-link',
  outline:'等使用者確認完整課綱 → plan', plan:'預覽 B、確認清單 → approve',
  ready:'核對 B → send', sending:'查原對話，勿重送 → link',
  waiting:'讀取原對話 → result', retry:'首輪結束後核對原訊息 → regenerate',
  clicking:'核對原分支與點擊結果，勿再按 → clicked',
  blocked:'人工處理 → resolve', complete:'核對匯出與分支 → stage',
  staged:'逐篇畫面驗收 → verify', stale:'教材版本已變或缺少版本證據，重新驗收 → verify',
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
  return unit.lessonVersion && unit.lessonVersion===evidence?.lessonVersion(unit.edition,unit.cid) ? 'verified' : 'stale';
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
      Object.assign(u,{state:'staged',stageArtifactHash:e.artifactHash,stageRun:e.run});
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
      Object.assign(u,{state:'verified',edition,lessonVersion:e.lessonVersion});
      break;
    }
    case 'finish': {
      phase('batch');
      const edition=e.edition??'pages';
      check(['pages','private'].includes(edition),'交付類型不符');
      check(s.units.every(v=>v.state==='reuse'||(v.edition===edition&&currentState(v,evidence)==='verified')),
        '仍有篇目缺少本次交付版本的驗證');
      check(typeof e.userApproval==='string' && e.userApproval.trim(),'需要使用者驗收原話');
      const release=evidence?.release(edition);
      const releaseIds=new Set(release?.ids);
      check(release && e.releaseVersion===release.version && s.units.every(v=>releaseIds.has(v.cid)),
        '交付版本與使用者驗收版本不符，或正式目錄缺少篇目');
      if (edition==='pages') {
        for (const target of ['local','online']) {
          const report=evidence.browserAudit(target);
          check(report?.edition===target && report.version===release.version && Array.isArray(report.issues) &&
            !report.issues.length && report.checks?.catalog===releaseIds.size && report.checks?.lessons===releaseIds.size &&
            (target==='online'?report.verifiedOnlineLessons===releaseIds.size:evidence.offlineMatches()),
          '需要相同版本、涵蓋全站且通過的'+(target==='online'?'公開站':'離線入口')+'稽核');
        }
      }
      s.phase='done';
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
function status(s,rev,evidence) {
  if(!s) return {rev,next:'無批次；續跑時勿重新 start'};
  const counts={};
  const active=s.phase==='batch';
  const units=s.units.map(u=>brief(u,evidence,active));
  for(const u of units) counts[u.state]=(counts[u.state]||0)+1;
  const order=['sending','clicking','ready','waiting','retry','complete','staged','stale','blocked'];
  const item=active ? order.map(p=>units.find(u=>u.state===p)).find(Boolean) : undefined;
  return {rev,phase:s.phase,scope:s.scope.slice(0,80),project:s.project,url:s.url,counts,
    nextSend:s.nextSend,next:hints[item?.state||s.phase]||hints.finish,item};
}
function main([cmd,arg,editionArg]) {
  if(cmd==='resume'&&!fs.existsSync(dir)) return;
  const DatabaseSync=process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  check(DatabaseSync && Number(process.versions.node.split('.')[0])>=24,'需要 Node 24 以上並啟用內建 SQLite');
  check(hash(JSON.stringify(templates))===version,'模板變動，停止送出');
  const write=cmd==='apply';
  const e=write?JSON.parse(fs.readFileSync(arg,'utf8')):null;
  const evidence=releaseEvidence(root);
  const print=x=>console.log(JSON.stringify(x));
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
        const {next,item}=status(s,rev,evidence);
        console.log('講義批次 rev='+rev+' 單元='+(item?.id??'-')+' 重試='+(item?.tries??0)+'/3。'+next+'。先讀 docs/course-batch.md 並跑 node tools/course-batch.cjs status；勿自動重送。');
      }
      return;
    }
    if(cmd==='status'&&!arg) return print(status(s,rev,evidence));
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
    throw Error('用法：status [id [pages或private]] | release [pages或private] | list | prompt A或id | event rev | apply JSON檔');
  } finally { db.close(); }
}
module.exports={change,prompt,status};
if(require.main===module) {
  try { main(process.argv.slice(2)); }
  catch(err) { console.error(err.message); process.exitCode=1; }
}
