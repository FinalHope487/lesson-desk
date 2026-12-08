# 決策

一個決定一行，新的在上。只記會影響後續工作的決定。格式規格留在它的程式旁，不寫在這裡。

| 日期 | 決定 | 決策者與 user 原話 | 反悔代價 | 釘住它的測試 |
|---|---|---|---|---|
| 2026-12-08 | 渲染失敗偵測器第 3 次冷審查的兩項修正不再追加審查，直接推 `main` | user 選「直接推」 | 低：`git revert` 該 commit，只影響偵測工具 | tools/render-text-audit.test.cjs |
| 2026-12-08 | 教材裡的「課綱範圍查核」整節維持原狀，不刪不改寫 | user 兩次選「先不動」 | 無：隨時可另排批次刪除 | 不適用：內容取捨 |
| 2026-12-06 | 全站稽核前，工作區的未提交修改一律先提交或捨棄（含非本 session 的改動），再直接在專案裡跑，不另複製專案；過期的稽核報告捨棄，由稽核重寫 | user：「把未提交的修改提交或捨棄然後跑 不是你的修改也做」 | 低：捨棄的只有會被稽核重寫的報告檔 | 不適用 |
| 2026-12-06 | 原頁的多欄卡片在教材裡用 ```` ```lesson-cards ```` 開組、```` ```lesson-card ```` 換卡、```` ```lesson-cards-end ```` 收尾三個空程式碼區塊標記，Reader 依標記把段落排成並排卡片；卡片內段落照常可註解。轉換只在卡片文字全部找得到、順序相符且不拆段時才做，拆段的組留待後續 | agent 判斷：標記是獨立區塊，不改動既有段落，舊註解錨點不動；拆段會讓既有註解對不上 | 中：刪 `reader.js` 的 `cardMarkers` 處理後標記會被略過不顯示；教材裡的標記與補回的圖要 `git revert` | tools/reader-answers.test.cjs |
| 2026-12-06 | 原頁的網路搜尋圖片（`data-d-component=image`）不轉存進教材，只補回原頁自己畫的 SVG 示意圖 | agent 判斷：搜尋圖片來自第三方網站，授權不明 | 低：需要時另寫轉存 | 無 |
| 2026-12-05 | 段落註解只留「我的註解」，以單一全寬泡泡顯示在段落下方；「＋」電腦與手機都靠段落下方。舊存檔的引導問題併在註解前顯示，編輯儲存後成為一則註解。偏離 `docs/spec.md`〈範圍〉的「引導問題」，提案見 Q5 | user：「使用全寬泡泡顯示註解 移除引導問題和至左至右欄位」「都靠下」 | 低：還原 `reader.js`、`reader.css`、`index.html`；已合併儲存的註解不會再拆開 | tools/reader-answers.test.cjs |
| 2026-12-05 | 粗體記號改由 Reader 放寬判斷：`**` 內側緊貼文字即成粗體，不管外側是否為全形標點（CommonMark 原規則會讓「）**是」露出星號） | agent 判斷：中文教材常見，逐篇改原文抓不完 | 低：刪 `lesson-markdown.js` 的 `cjkStrong` | 瀏覽器全站掃描：畫面殘留 `**` 由 120 處降為 1 |
| 2026-12-05 | 沒開教材時顯示教材定位與四步使用教學（`index.html` `#welcome`）；偏離 `DESIGN.md`「預設不加說明文字」 | user：「顯示簡易的使用教學 並介紹教材定位」 | 低：刪該區塊與樣式 | 不適用：靜態文字 |
| 2026-12-05 | 教材本文的介面問題直接改 `course-content/`：能用程式搜尋替換的一律用程式；改寫過的段落以 `annotationAliases` 的 `previous` 欄讓舊註解跟過去（Reader 新支援）。刪掉的大標題與重複句上的舊註解不再顯示，資料仍在瀏覽器。所有篇目的逐篇驗收版本因此失效 | user：「能用靜態測試、搜尋跟替換處理就用…語意問題才可直接手改」 | `git revert` 該 commit；改版期間學生新增在改寫段落上的註解，回退後不會自動搬回 | tools/reader-answers.test.cjs |
| 2026-12-05 | 網站分頁圖示用「冊字」（`favicon.svg`，與頁首標誌同字同色）；其他三個候選存在 `docs/plans/favicon.md` | user：「用 A 冊字」「其他幾個也記著 之後可以參考」 | 低：刪 `favicon.svg` 與 `index.html` 的一行 `link` | 不適用：視覺素材 |
| 2026-12-05 | 側欄標題改為完整換行：短編號做懸掛縮排，中文用 `Intl.Segmenter` 切詞後只在詞間斷行（`keep-all` + `<wbr>`），加 `text-wrap: balance`；側欄寬改 `clamp(10rem, 17vw, 16rem)`。`balance` 單用會切斷詞、`pretty` 在 Chromium 不處理兩行中文的孤字，所以兩者都不單用 | user：「有沒有修掉左側文字在特定寬度變為... 右側文字的換行問題…提出可以適應各種寬度下行為的方案並實作」 | 還原 `reader.css`、`reader.js` 的 `navLabel()`；不影響資料 | 量測腳本（1100／1280／1440 px 截斷 0、尾行 ≤2 字 0）未進稽核，見 ROADMAP |
| 2026-12-05 | 學生介面拿掉「＋ 匯入筆記」（可把對話匯入成新教材）與「開啟範例」，連同 `importFiles`、`loadSample` 與 `sample.js`；偏離 `docs/spec.md`〈範圍〉的匯入條目，規格修改提案在 `docs/spec.proposed.md`（Q5） | user 答 Q4：「兩個都拿掉」 | 從 git 還原 `index.html` 按鈕、`reader.js` 兩個函式與 `sample.js`；學生下載的備份檔目前無法再讀回 | `audit-course-browser.js` 全站稽核 |
| 2026-12-05 | 學生介面的開發者用語改寫：「匯入對話」→「匯入筆記」、「匯出含註解與作答的 JSON」→「下載我的筆記與作答」，「未匯出」改「未下載」，拿掉 PNG、JSON、匯入資料、設定正解、專案等字眼與原始錯誤訊息；匯入、匯出、作答判分等行為與匯出檔格式都不變；課程目錄模式下重述標題的副標改為不顯示 | agent 依 `DESIGN.md` 1.1–1.2 與 `docs/spec.md` 的受眾自選字句；user：「做下一步」 | 低：`git revert` 該 commit；稽核的三條字串斷言要一起回退 | audit-course-browser.js |
| 2026-12-05 | 套用兩層版 `DESIGN.md`；`docs/spec.md` 的受眾由 user 自寫為「完全不理解技術、只負責閱讀現存講義的高中學生」，取代提案的「高中學生」 | user：「你套用q2 q3我改好了」 | 低：再套回舊版 `DESIGN.md` | 不適用：規則文件 |
| 2026-12-05 | 介面規範改為兩層的提案：底線一律守，預設風格 v1 只有 user 指定的上限探索任務可偏離；ChatGPT 對話的實作契約改編成 `docs/uiux-exploration.md`，刪去與 `AGENTS.md` 重複或衝突的授權、commit／push、委派條文，改成探索結果經 `DESIGN.proposed.md` 由 user 套用；資源清單改編成 `docs/uiux-resources.md`，保留全部條目並逐列標明內容與何時用；受眾「高中學生」寫成 `docs/spec.proposed.md` 待 user 套用 | user：「這是保下限且能出貨的最初版本 但若要追求上限部分就不應照著design.md做」「可以，照兩層寫」「刪掉與 AGENTS.md 重複或衝突的部分」「補上對話後兩輪的受眾與文字准入 無關項目先留著 每筆資源都要標明其內容」；受眾答「高中學生」 | 低：刪兩份提案檔與兩份 docs 即可；user 套用後要改回須再套舊版 `DESIGN.md` | 不適用：規則文件 |
| 2026-12-05 | `docs/spec.md` 只套用側欄驗收改指向 `docs/plans/reader-sidebar.md`，由 user 自行改；提案中「最終目標列五科」「範圍加教材目錄自動載入」兩處不套用，已從 `docs/spec.proposed.md` 移除 | user 選「只套第 25 行」 | 低：再提一次提案即可 | 不適用：規格文字決策 |
| 2026-12-05 | `DESIGN.md` 改成和 `AGENTS.md` 一樣只由 user 要求時改的通用介面規範，內容與 calculus 同步（取較新的 calculus 版）；原側欄方案搬到 `docs/plans/reader-sidebar.md`；`AGENTS.md` 與 calculus 同步為較新的 kit 版，兩句個人偏好寫進 `docs/project-rules.md` | user：「我預期DESIGN.md是一個和agents.md一樣不應被任意更改的檔案 ui spec 要移到屬於他的地方」「同步agents.md design.md」；個人偏好選「兩專案的 project-rules 都加」 | 低：`git revert` 該 commit；`docs/spec.md` 的側欄驗收引用待 user 套用提案 | 不適用：規則文件 |
| 2026-12-05 | 目錄把必修物理、化學、生物、地球科學併成「高中自然」，選修物理與化學維持各自分類；只改顯示分類，教材資料的科目欄不動 | user：「把必修自然的四個科目劃進「高中自然」範圍 不要跟物理化學單獨拆開來放」 | 回退 Reader 的分類函式即可，資料不需改 | tools/library-subjects.test.cjs |
| 2026-12-05 | 教材篇數改為依課程資料庫自動載入，規格不固定總數；user 自行改寫 `docs/spec.md`，科目寫為「高中各式學科」，未照提案原文 | user：「套用 docs/spec.proposed.md，把固定教材篇數改為依課程資料庫自動載入」 | 規格須改回固定篇數，之後每次增篇都要改規格 | 不適用：規格文字決策 |
| 2026-12-05 | 將閒置的化學、生物與地科成果收進主專案，批次紀錄以原版封存，物理工作副本繼續操作 | user「把目前無人在操作的成果合併到專案中統一管理」「物理仍正在執行」 | 回退本地整併提交，按封存清單恢復獨立工作副本 | tools/course-batch.test.cjs |
| 2026-12-05 | Hook 攔截模型直接開啟本機檔案網址，提供通用預覽與驗收指引 | user「加一個hook 封鎖使用file:// 開啟的可能性」「提示訊息需保持通用 任意專案皆可使用」 | 移除攔截後，模型可能再次使用瀏覽器工具拒絕的入口 | tools/hooks/test_browser_guard.py |
| 2026-12-04 | 必修生物、地球科學先收錄正文、公式、圖與可作答題組，互動模型以靜態狀態呈現，之後逐個重做 | user：「這版先把其他驗收後存著 然後一個一個做」 | 補做互動模型須改 Reader 元件並重驗各篇 | 不適用：交付範圍決策 |
| 2026-12-04 | 講義引用的第三方網頁圖片以原網址顯示並附來源連結，不把授權不明的圖檔複製進公開倉庫；偏離 user 選項的字面做法 | user：「照原樣收錄圖片」 | 對方撤圖或離線時圖片不顯示，讀者瀏覽器會連到第三方網站；要改存副本須重轉各篇 | tools/convert-genui-capture.test.cjs |
| 2026-12-03 | 講義改按 [整批分階段](docs/course-batch.md#操作) 推進；以單一 session 的範圍為基本分工 | user：「在同一個步驟中一次做完全部」「如果有其他session正同步修改則不要動到」 | 切換流程時須依已登記的對話與證據接手，避免重送或重做 | 不適用：流程決策 |
| 2026-12-03 | 數甲 I 第 1 篇不做學科驗算直接匯入；僅移除公式區段多出的跳脫反斜線，其餘照原文 | user：「本次不驗算也不讀全文 你負責跑一次流程把東西裝進講義」「修公式，分小步做」 | 已知錯題（章末第 1 題）與互動區塊殘文隨教材收錄；撤回需移除教材檔、manifest 與目錄條目 | audit-course-browser.js |
| 2026-12-03 | 整份停做機率 Ch5 批次；批次 CLI 新增須附使用者原話的 abort，改做高三選修數學甲 I 並公開發布 | user：「把機率整份停掉不做」「先只做數甲 I」「公開網站」 | 要重做機率須另開新批次；舊單元與對話網址保留在事件紀錄與中止前備份 | tools/course-batch.test.cjs |
| 2026-12-02 | 批次講義預設使用網頁版 ChatGPT 或 Gemini，協作工具由使用者主動呼叫 | user：「改為通用的使用網頁版gpt / gemini」「如果要用agent with chatgpt user會自己呼叫」 | 調整入口只需更新流程文件。讓 Gemini 直接走正式匯入須另改 ID 驗證與匯入程序 | 不適用：流程決策 |
| 2026-11-26 | 授權將 main 上未推送的 commit 直接推送，不需逐次詢問 | user：「push main 已獲使用者長期同意，未推送commit不需詢問直接推」 | 撤回需另做 revert commit 並再次推送；公開期間內容可能已被檢視或快取 | 不適用：授權決策 |
| 2026-12-02 | 批次講義按 docs/course-batch.md 續跑，首輪後原位重生 | user「從上一則訊息的位置按下重新生成」「重試最多3次」 | 更改上限須處理既有批次計數 | tools/course-batch.test.cjs |
| 2026-12-05 | 第四次冷審查的修正與「高中自然」分組不再審查，直接推 main | user：「不再審查 直接推main」 | 撤回需另做 revert commit 並再次推送；公開期間內容可能已被檢視或快取 | 不適用：授權決策 |
| 2026-12-05 | 必修物理只併教材資料，程式與設定沿用主專案；分段差異在資料端清掉原頁按鈕殘留 | user：「只做把物理教材併進去 其餘所有設定全部依照主session」 | 要收物理分支的 Reader 改動須另行合併並先解決數學章末題退步 | tools/course-quality-browser.test.cjs |
| 2026-12-05 | 推送併入物理的 main，刪除 science/gsat-physics 分支；工作副本資料夾保留 | user：「推 main 刪除物理分支」 | 分支可用 git branch science/gsat-physics b1cf5f8 重建（工作副本仍指向它）；發布撤回需 revert 再推 | 不適用：授權決策 |
| 2026-12-05 | 超寬公式不收物理分支的行內公式樣式，改成只讓加框的行內公式橫向捲動 | 原樣式在全站切掉 47 個公式（表格內 33 個）；user 要求照四步修，停損訊號要求不得讓原本好的東西變差 | 還原 reader.css 該行與 index.html 的版本參數即可 | audit-course-browser.js |
| 2026-12-05 | `--pages` 保留已發布的教材，只寫入新篇目；舊篇目要指名 `--update` 才用匯出檔重生 | user：「照第二種做」 | 回到全量重建須 revert；revert 後重跑會讓舊匯出檔蓋掉教材 | tools/build-private.test.cjs |
| 2026-12-05 | 匯入程序第 16 步改為描述現行 `--pages`（保留已發布教材、舊篇目加 `--update`），正式工作樹禁跑的條款保留 | user：「改第 16 步」 | revert 該 commit；文件會回到與程式不一致 | tools/build-private.test.cjs |
| 2026-12-05 | `--pages` 遇到舊目錄列過、教材檔卻不見的篇目時停手；指名 `--update` 的篇目除外，不在清單的舊條目不查 | user：「補第三條缺口」 | revert 該 commit；漏檔的候選又會用舊匯出檔重生 | tools/build-private.test.cjs |
| 2026-12-05 | 匯入程序第 17 步納入經核准以 `--update` 重生的舊教材，只保留未指名更新的舊條目與版本 | user：「改第 17 步」 | revert 該 commit；第 17 步會回到與第 16 步矛盾 | 不適用：程序文件 |
| 2026-12-05 | 講義名稱一律「數字. 章節名」；必修物理 9 篇由「第 N 章」改名，正文標題不動 | user：「加一個每篇講義名稱開頭固定是 數字. 章節名 的測試」；選「改名後加測試」 | revert 該 commit；9 篇版本號改回，檢查一併移除 | tools/course-quality.test.cjs |
| 2026-12-05 | 學生介面盤點難項：作答與註解同鍵自動保存（新增 `responses` 欄）、恢復時不先揭曉對錯、得分分母改為有正解的題數、「原始提問」只在有學生註解時顯示、目錄教材拿掉「×」、保存提醒可按 × 關到重開網頁，或按「不再顯示」永久關閉 | user：「其餘的你照盤點表修」「waring bar要有dismiss的功能」「直到重開連結才再次顯示 並且還要新增一個dismiss且不再顯示的設定」 | revert 該 commit；已存的 `responses` 欄舊版會忽略，不影響註解 | tools/reader-answers.test.cjs |
| 2026-12-06 | 學生介面清掉匯入殘留：人名標記只顯示人名、壞掉的 LaTeX 與 KaTeX 重複字自動修（`tools/fix-math-text.cjs`）、刪除「原頁圖示 N」「可操作版見原對話」「未經實機測試」等製作者用語；段落中間的卡片組拆段後註解掛在第一段；原頁消失的卡片、表格與駐波圖依原頁文字補回（`tools/patch-lesson-text.cjs`），英文互動模型改寫成中文表格 | user：「解決只有你能處理sonnet不能處理的已知問題」 | revert 該 commit；改動段落都有 annotationAliases，revert 後舊註解仍對得上原文 | tools/reader-answers.test.cjs |
| 2026-12-08 | 通用顯示程式（讓閱讀器執行原頁元件程式）先拿必修物理第 8 章做本機原型，不推公開站、原頁程式不進公開倉庫，看完再決定是否採用 | user 選「先拿一篇試做」 | 刪掉 `.course-batch/prototype/`；公開站沒有任何改動 |
