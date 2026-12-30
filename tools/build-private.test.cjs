const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const builder=path.join(__dirname,'..','build-course-library.js');
const id='00000000-0000-4000-8000-000000000001';
const projectId='g-p-'+'b'.repeat(32);
const assets=['reader.css','katex.min.js','marked.umd.js','lesson-markdown.js','lesson-visualization.js','lesson-legacy-widgets.js','exam-notes.js','reader.js'];
const tags=assets.map(n=>n.endsWith('.css')?`<link href="${n}">`:`<script src="${n}"></script>`).join('\n');
const publicPage='PUBLIC\n<link rel="icon" href="favicon.svg">\n<a href="python/index.html">Python</a>\n'+tags+'\n<script id="course-catalog" type="application/json">{"conversations":[]}</script>\n';
const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};

function site() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'private-build-'));
  fs.copyFileSync(builder,path.join(dir,'build-course-library.js'));
  for(const name of assets) write(path.join(dir,name),'// '+name);
  write(path.join(dir,'.course-local','index.template.html'),tags+'\n<!-- course-catalog -->\n');
  write(path.join(dir,'index.html'),publicPage);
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
  assert.equal(fs.readFileSync(path.join(parent,'index.html'),'utf8'),publicPage);
});

// 隔離候選：一篇已發布（內容比匯出檔新）、一篇只有匯出檔的新講義。
function candidate(t) {
  const parent=site();
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const dir=path.join(parent,'.course-batch','candidate');
  fs.mkdirSync(dir,{recursive:true});
  for (const name of ['build-course-library.js',...assets]) fs.copyFileSync(path.join(parent,name),path.join(dir,name));
  const added='00000000-0000-4000-8000-000000000002';
  const manifest={projects:[{name:'選修物理 I',projectId,kind:'subject',conversationIds:[id,added]}]};
  write(path.join(dir,'chatgpt-course-export-manifest.json'),JSON.stringify(manifest));
  const exported=target=>path.join(dir,'course-exports','物理',`選修物理 I [${projectId}]`,`${target}.json`);
  for (const target of [id,added]) write(exported(target),JSON.stringify({conversationId:target,title:'匯出版',messages:[{id:'m1',role:'assistant',text:'舊內容'}]}));
  const record={conversationId:id,title:'發布版',messages:[{id:'m1',role:'assistant',text:'後續修正'}],quizGroups:[{start:'題組'}],project:'選修物理 I',projectId,subject:'物理'};
  const published=path.join(dir,'course-content',`${id}.js`);
  const source=`document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});\r\n`;
  write(published,source);
  const page=path.join(dir,'index.html');
  const original='<script id="course-catalog" type="application/json">{"conversations":[]}</script>';
  write(page,original);
  const catalog=()=>JSON.parse(/application\/json">([\s\S]*?)<\/script>/.exec(fs.readFileSync(page,'utf8'))[1]).conversations;
  const version=require('node:crypto').createHash('sha256').update(JSON.stringify(record)).digest('hex').slice(0,12);
  return {dir,added,exported,published,source,page,original,catalog,version};
}

test('--pages 保留已發布的教材原檔，只寫入新篇目', t=>{
  const c=candidate(t);
  const result=run(c.dir,'--pages');
  assert.equal(result.status,0,result.stderr);
  assert.equal(fs.readFileSync(c.published,'utf8'),c.source);
  assert.match(fs.readFileSync(path.join(c.dir,'course-content',`${c.added}.js`),'utf8'),/舊內容/);
  assert.deepEqual(c.catalog().map(item=>[item.conversationId,item.title]),[[id,'發布版'],[c.added,'匯出版']]);
  assert.equal(c.catalog()[0].version,c.version);
  const report=JSON.parse(fs.readFileSync(path.join(c.dir,'reports','course-library-report.json'),'utf8'));
  assert.deepEqual(report,{expected:2,matched:2,missing:[],kept:1,keptDiffering:[id]});
  assert.match(result.stdout,/保留現有教材 1 篇/);
});

test('--pages 沒有匯出檔的已發布教材仍留在目錄', t=>{
  const c=candidate(t);
  fs.rmSync(c.exported(id));
  const result=run(c.dir,'--pages');
  assert.equal(result.status,0,result.stderr);
  assert.equal(fs.readFileSync(c.published,'utf8'),c.source);
  assert.deepEqual(c.catalog().map(item=>item.conversationId),[id,c.added]);
});

test('--pages 只有指名 --update 的篇目才用匯出檔重生', t=>{
  const c=candidate(t);
  const result=run(c.dir,'--pages',`--update=${id}`);
  assert.equal(result.status,0,result.stderr);
  assert.match(fs.readFileSync(c.published,'utf8'),/舊內容/);
  assert.equal(c.catalog()[0].title,'匯出版');
});

test('--pages 遇到打錯的參數、無法更新的篇目或損壞的現行教材時，不寫任何檔案', t=>{
  const c=candidate(t);
  const untouched=args=>{
    const result=run(c.dir,'--pages',...args);
    assert.notEqual(result.status,0,args.join(' '));
    assert.equal(fs.readFileSync(c.page,'utf8'),c.original);
    assert.equal(fs.existsSync(path.join(c.dir,'course-content',`${c.added}.js`)),false);
  };
  untouched([`--updat=${id}`]);
  untouched(['--update=00000000-0000-4000-8000-000000000009']);
  fs.rmSync(c.exported(id));
  untouched([`--update=${id}`]);
  assert.equal(fs.readFileSync(c.published,'utf8'),c.source);
  fs.writeFileSync(c.published,'壞掉的教材');
  untouched([]);
  assert.equal(fs.readFileSync(c.published,'utf8'),'壞掉的教材');
});

test('--pages 保留的教材缺圖或與清單分類不符時停手，不寫任何檔案', t=>{
  const c=candidate(t);
  const failsUntouched=(pattern)=>{
    const before=fs.readFileSync(c.published,'utf8');
    const result=run(c.dir,'--pages');
    assert.notEqual(result.status,0,result.stdout);
    assert.match(result.stderr,pattern);
    assert.equal(fs.readFileSync(c.published,'utf8'),before);
    assert.equal(fs.readFileSync(c.page,'utf8'),c.original);
    assert.equal(fs.existsSync(path.join(c.dir,'course-content',`${c.added}.js`)),false);
  };
  const rewrite=change=>{
    const record=JSON.parse(JSON.parse(/JSON\.parse\((.*)\);/s.exec(c.source)[1]));
    change(record);
    fs.writeFileSync(c.published,`document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});\n`);
  };
  rewrite(record=>{record.restoredAssets={rasterFiles:[`course-media/${id}/1.png`]};});
  failsUntouched(/找不到教材圖片/);
  write(path.join(c.dir,'course-media',id,'1.png'),'png');
  assert.equal(run(c.dir,'--pages').status,0);
  fs.writeFileSync(c.page,c.original);
  fs.rmSync(path.join(c.dir,'course-content',`${c.added}.js`));
  rewrite(record=>{record.project='選修物理 II';});
  failsUntouched(/分類不一致/);
});

test('--pages 舊目錄引用的教材檔不見時停手，指名 --update 才用匯出檔重生', t=>{
  const c=candidate(t);
  const listed=`<script id="course-catalog" type="application/json">{"conversations":[{"conversationId":"${id}"}]}</script>`;
  fs.writeFileSync(c.page,listed);
  fs.rmSync(c.published);
  const untouched=()=>{
    const result=run(c.dir,'--pages');
    assert.notEqual(result.status,0,result.stdout);
    assert.match(result.stderr,/舊目錄引用的教材檔不見了/);
    assert.equal(fs.readFileSync(c.page,'utf8'),listed);
    assert.equal(fs.existsSync(c.published),false);
    assert.equal(fs.existsSync(path.join(c.dir,'course-content',`${c.added}.js`)),false);
  };
  untouched();
  fs.rmSync(c.exported(id));
  untouched();
  write(c.exported(id),JSON.stringify({conversationId:id,title:'匯出版',messages:[{id:'m1',role:'assistant',text:'舊內容'}]}));
  const result=run(c.dir,'--pages',`--update=${id}`);
  assert.equal(result.status,0,result.stderr);
  assert.match(fs.readFileSync(c.published,'utf8'),/舊內容/);
});

test('--pages 舊目錄讀不出篇目清單時停手，不當成沒有已發布教材', t=>{
  const c=candidate(t);
  for (const body of ['{}','壞掉的目錄']) {
    const broken=`<script id="course-catalog" type="application/json">${body}</script>`;
    fs.writeFileSync(c.page,broken);
    const result=run(c.dir,'--pages');
    assert.notEqual(result.status,0,body);
    assert.match(result.stderr,/舊目錄無法讀取/);
    assert.equal(fs.readFileSync(c.page,'utf8'),broken);
  }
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
  assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),publicPage);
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
  assert.equal(fs.readFileSync(path.join(dir,'course-library.html'),'utf8'),publicPage);
  assert.ok(fs.existsSync(path.join(dir,'.course-local','course-library-export.html')));
  assert.equal(fs.existsSync(path.join(dir,'local-handouts','library.html')),false);
});

test('--private 用現行發布頁當樣板，樣板過期也不影響，站內連結指回上層',()=>{
  const dir=site();
  write(path.join(dir,'.course-local','index.template.html'),'過期樣板');
  const r=run(dir,'--private');
  assert.equal(r.status,0,r.stderr);
  const html=fs.readFileSync(path.join(dir,'local-handouts','library.html'),'utf8');
  assert.match(html,/^PUBLIC/);
  assert.match(html,/href="\.\.\/python\/index\.html"/);
  assert.match(html,/href="\.\.\/favicon\.svg"/);
  for(const [,name] of html.matchAll(/src="([^"?]+)/g)) assert.ok(fs.existsSync(path.join(dir,'local-handouts',name)),name+' 沒有跟著複製');
});

test('必修四科依專案名稱分科，自寫教材用清單指定的科目',()=>{
  const dir=site();
  const names=['必修生物','必修地球科學','必修物理','必修化學','學測國文（國綜）'];
  const subjects=['生物','地球科學','物理','化學','國文'];
  const local=path.join(dir,'local-handouts');
  fs.rmSync(path.join(local,'course-exports'),{recursive:true,force:true});
  const projects=names.map((name,i)=>{
    const cid=`00000000-0000-4000-8000-00000000001${i}`;
    const pid='g-p-'+String(i+1).repeat(32);
    write(path.join(local,'course-exports',subjects[i],`${name} [${pid}]`,`${cid}.json`),
      JSON.stringify({conversationId:cid,title:name+'講義',messages:[{id:'m1',role:'assistant',text:'內容'}]}));
    return {name,projectId:pid,conversationIds:[cid],...(subjects[i]==='國文'?{kind:'authored',subject:'國文'}:{kind:'subject'})};
  });
  write(path.join(local,'chatgpt-course-export-manifest.json'),JSON.stringify({projects}));
  const r=run(dir,'--private');
  assert.equal(r.status,0,r.stderr);
  const html=fs.readFileSync(path.join(local,'library.html'),'utf8');
  const catalog=JSON.parse(html.match(/<script id="course-catalog"[^>]*>([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.fromEntries(catalog.conversations.map(c=>[c.project,c.subject])),
    Object.fromEntries(names.map((name,i)=>[name,subjects[i]])));
});
