const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const builder=path.join(__dirname,'..','build-course-library.js');
const id='00000000-0000-4000-8000-000000000001';
const projectId='g-p-'+'b'.repeat(32);
const assets=['reader.css','katex.min.js','marked.umd.js','lesson-markdown.js','lesson-visualization.js','lesson-legacy-widgets.js','reader.js'];
const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};

function site() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'private-build-'));
  fs.copyFileSync(builder,path.join(dir,'build-course-library.js'));
  for(const name of assets) write(path.join(dir,name),'// '+name);
  const tags=assets.map(n=>n.endsWith('.css')?`<link href="${n}">`:`<script src="${n}"></script>`).join('\n');
  write(path.join(dir,'.course-local','index.template.html'),tags+'\n<!-- course-catalog -->\n');
  write(path.join(dir,'index.html'),'PUBLIC');
  const manifest={projects:[{name:'私有物理',projectId,kind:'subject',conversationIds:[id]}]};
  write(path.join(dir,'local-handouts','chatgpt-course-export-manifest.json'),JSON.stringify(manifest));
  write(path.join(dir,'local-handouts','course-exports','數學',`私有物理 [${projectId}]`,`${id}.json`),
    JSON.stringify({conversationId:id,title:'私有講義',messages:[{id:'m1',role:'assistant',text:'內容'}]}));
  return dir;
}
const run=(dir,...args)=>spawnSync(process.execPath,['build-course-library.js',...args],{cwd:dir,encoding:'utf8'});

test('公開候選命令拒絕在正式 checkout 寫檔，即使原始匯出齊全', t=>{
  const dir=site();
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.join(dir,'local-handouts','chatgpt-course-export-manifest.json'),path.join(dir,'chatgpt-course-export-manifest.json'));
  fs.cpSync(path.join(dir,'local-handouts','course-exports'),path.join(dir,'course-exports'),{recursive:true});
  const original='<script id="course-catalog" type="application/json">{"conversations":[]}</script>';
  write(path.join(dir,'index.html'),original);
  const result=run(dir,'--pages');
  assert.notEqual(result.status,0,result.stdout);
  assert.match(result.stderr,/隔離候選/);
  assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),original);
  assert.equal(fs.existsSync(path.join(dir,'course-content')),false);
});

test('公開候選在隔離目錄內可正常建置，從外層誤叫同一支程式會先拒絕', t=>{
  const parent=site();
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const candidate=path.join(parent,'.course-batch','candidate');
  fs.mkdirSync(candidate,{recursive:true});
  for (const name of ['build-course-library.js',...assets]) fs.copyFileSync(path.join(parent,name),path.join(candidate,name));
  fs.copyFileSync(path.join(parent,'local-handouts','chatgpt-course-export-manifest.json'),path.join(candidate,'chatgpt-course-export-manifest.json'));
  fs.cpSync(path.join(parent,'local-handouts','course-exports'),path.join(candidate,'course-exports'),{recursive:true});
  const page=path.join(candidate,'index.html');
  const original='<script id="course-catalog" type="application/json">{"conversations":[]}</script>';
  write(page,original);
  const wrong=spawnSync(process.execPath,[path.join(candidate,'build-course-library.js'),'--pages'],{cwd:parent,encoding:'utf8'});
  assert.match(wrong.stderr,/隔離候選/);
  assert.equal(fs.readFileSync(page,'utf8'),original);
  const correct=run(candidate,'--pages');
  assert.equal(correct.status,0,correct.stderr);
  assert.ok(fs.existsSync(path.join(candidate,'course-content',`${id}.js`)));
  assert.equal(fs.readFileSync(path.join(parent,'index.html'),'utf8'),'PUBLIC');
});

test('--private 只寫入 local-handouts，不動根目錄的發布檔與報告',()=>{
  const dir=site();
  const r=run(dir,'--private');
  assert.equal(r.status,0,r.stderr);
  const out=path.join(dir,'local-handouts');
  assert.ok(fs.existsSync(path.join(out,'library.html')));
  assert.ok(fs.existsSync(path.join(out,'course-content',id+'.js')));
  assert.ok(fs.existsSync(path.join(out,'reader.js')));
  const report=JSON.parse(fs.readFileSync(path.join(out,'reports','course-library-report.json'),'utf8'));
  const manifest=JSON.parse(fs.readFileSync(path.join(out,'chatgpt-course-export-manifest.json'),'utf8'));
  const expected=manifest.projects.flatMap(project=>project.conversationIds).length;
  assert.deepEqual(report,{expected,matched:expected,missing:[]});
  assert.match(fs.readFileSync(path.join(out,'library.html'),'utf8'),/私有講義/);
  assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),'PUBLIC');
  for(const leaked of ['course-library.html','course-content','reports']) {
    assert.equal(fs.existsSync(path.join(dir,leaked)),false,leaked+' 不應出現在根目錄');
  }
});

test('--private 缺少私有清單時失敗且不產生輸出',()=>{
  const dir=site();
  fs.rmSync(path.join(dir,'local-handouts','chatgpt-course-export-manifest.json'));
  const r=run(dir,'--private');
  assert.notEqual(r.status,0);
  assert.equal(fs.existsSync(path.join(dir,'local-handouts','library.html')),false);
});

test('既有 --local 仍寫入根目錄報告與 course-library.html，不產生 local-handouts 輸出',()=>{
  const dir=site();
  fs.copyFileSync(path.join(dir,'local-handouts','chatgpt-course-export-manifest.json'),path.join(dir,'chatgpt-course-export-manifest.json'));
  fs.cpSync(path.join(dir,'local-handouts','course-exports'),path.join(dir,'course-exports'),{recursive:true});
  const r=run(dir,'--local');
  assert.equal(r.status,0,r.stderr);
  assert.ok(fs.existsSync(path.join(dir,'reports','course-library-report.json')));
  assert.equal(fs.readFileSync(path.join(dir,'course-library.html'),'utf8'),'PUBLIC');
  assert.ok(fs.existsSync(path.join(dir,'.course-local','course-library-export.html')));
  assert.equal(fs.existsSync(path.join(dir,'local-handouts','library.html')),false);
});

test('必修四科專案依名稱分到對應科目',()=>{
  const dir=site();
  const names=['必修生物','必修地球科學','必修物理','必修化學'];
  const subjects=['生物','地球科學','物理','化學'];
  const local=path.join(dir,'local-handouts');
  fs.rmSync(path.join(local,'course-exports'),{recursive:true,force:true});
  const projects=names.map((name,i)=>{
    const cid=`00000000-0000-4000-8000-00000000001${i}`;
    const pid='g-p-'+String(i+1).repeat(32);
    write(path.join(local,'course-exports',subjects[i],`${name} [${pid}]`,`${cid}.json`),
      JSON.stringify({conversationId:cid,title:name+'講義',messages:[{id:'m1',role:'assistant',text:'內容'}]}));
    return {name,projectId:pid,kind:'subject',conversationIds:[cid]};
  });
  write(path.join(local,'chatgpt-course-export-manifest.json'),JSON.stringify({projects}));
  const r=run(dir,'--private');
  assert.equal(r.status,0,r.stderr);
  const html=fs.readFileSync(path.join(local,'library.html'),'utf8');
  const catalog=JSON.parse(html.match(/<script id="course-catalog"[^>]*>([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.fromEntries(catalog.conversations.map(c=>[c.project,c.subject])),
    Object.fromEntries(names.map((name,i)=>[name,subjects[i]])));
});
