# 批次新增講義

觸發：新增、續跑講義或 compact 後接手。讀者：執行 Agent。以本文件管生成與續跑，匯入與驗收依 [既有程序](procedures/add-course-entry-workflow.txt)。禁止開 Astra 子代理。

## 接手

在原工作副本執行 `node tools/course-batch.cjs status`（Node 24，內建 SQLite）。看 `workflow` 的步驟、待處理篇目、證據與下一個動作。只知道範圍時會顯示 `stepRange` 和缺少的紀錄。`item` 只提供單篇資訊，`rev` 供寫入防止重放。查指定交付類型用 `status pages` 或 `status private`。Codex 的 `resume` 用同一摘要；查狀態不代表授權。

從主專案執行 `node tools/course-batch.cjs status all` 查同一 Git 儲存庫的工作副本。每列顯示該副本的批次進度、逐篇驗收和版本稽核結果。讀取失敗時顯示 `unavailable` 和原因，其他副本照常列出。各副本仍各自保管私有紀錄與證據，登記驗收須回到該副本執行。

移除已整合的工作副本前，把原始工作副本內容與版本留在主專案忽略的 `.course-batch/worktree-archive/`。以 `archive-manifest.json` 登記代號、原主機路徑、Git 分支與提交。`status all` 的 `archives` 讀取封存批次及原版稽核狀態。封存或恢復時，保留各次匯入目錄的建立時間，批次用該時間判定在登記候選後是否又開了重匯。續跑時先從封存恢復獨立副本並核對版號。整合版的驗收證據綁定整合版，舊證據保留供查閱。

接手匯入或重匯時，摘要列出符合目前分支的擷取與候選。需查單次證據時再用 `node tools/course-import.cjs status 對話ID run`。舊版的 `verified` 保留供回查。待續跑的重匯依[擷取與續跑流程](course-import.md)處理。登記 `verify` 前逐篇完成[來源清單與 Reader 驗收](course-import.md#匯入後逐項驗收)。發現缺漏時依該節定位、修復同類問題並登記防退化檢查。

同時只讓一名操作者控制同一個瀏覽器工作階段。停機先停外部動作。只在所有程序退出後備份整個私有 .course-batch/（含 SQLite、附件與證據），不得提交或公開。換工作副本須帶最新備份。資料缺失、版本不符、外部狀態不明時停手；禁止刪紀錄、改庫、另開批次重置次數。

每個 session 只處理當輪分配的講義範圍，並負責該範圍的檢查與驗收。開工在既有範圍清單標明各篇是新匯入、重匯或沿用，沿用時記下版本。記下各篇對話或預定目標、建置基線、可寫路徑與交付入口。其他 session 同步工作時，以獨立工作副本保存各自的批次紀錄、建置與報告；同一講義及同一批次紀錄各由一個 session 負責。保留其他 session 的檔案及變更。共用目錄或 Reader 有重疊改動時，先在隔離副本完成不相依的工作，將衝突交給共用檔案的負責人處理。

使用者問進度時，依 `workflow` 回報整批步驟或可確認的範圍、卡住的篇目或證據，以及下一個動作，再繼續工作。關卡推進或發現阻礙時主動回報。同一步持續約 30 分鐘時，在工作間隙回報新增進展或尚存的具體缺口。需要改變已確認的交付範圍時，列出受影響篇目並請使用者決定，先做其餘可獨立完成的工作。

## 操作

**整批分階段**

以當輪指定範圍為一批。整批完成一個階段才進下一個階段，各篇照既有指令和證據要求登記。

1. **送出整批**。依第 5 步及既定間隔送完所有待生成講義，逐則登記原對話；已送出的單元沿用原對話。
2. **核對整批生成結果**。依第 6 至 8 步逐篇確認內容和回覆分支，當階段內處理需要重讀或重生的篇目。所有篇目均有本輪核對通過的回覆或符合流程的可沿用來源後，才進正式擷取。
3. **收回整批來源**。依[匯入流程](course-import.md)保存每篇已核對分支的完整訊息、資產及互動證據。收齊後核對來源與目標清單，再一起放進同一隔離建置副本。本模式用一次合批建置與收錄對帳，取代匯入程序第 14 步逐篇重建。
4. **統一匯入、檢查與驗收**。第一份具有代表性的本批隔離候選能從 Reader 開啟時，對照原對話抽看章節導覽、標題層級、表格或清單，以及原文有的連結。把結果記入既有候選證據。發現共通轉換問題時，先修正再套用至其他篇目。這次預覽可在前一階段執行，整批仍依既有關卡推進。依第 9 步建置整批候選，從同一入口逐篇核對並保存證據，再做全批對帳、重跑零新增及全站回歸。發現問題時只修正受影響的篇目或共用元件，依[缺陷記錄與防退化](course-import.md#缺陷記錄與防退化)收尾，再重驗受影響的篇目與最終整批。舊版 `verified` 只供回查，本輪採用的候選須有對應版本的驗收證據。全批檢查通過後依證據登記 `verify`，再依[發布、交付與結案](#發布交付與結案)執行。

當輪已明示授權的單元、操作及技術驗收，直接沿用。重生成只在已授權的額度內執行。遇到阻礙時列出具體操作和實際錯誤，繼續本階段仍可做的檢查。使用者已委託技術驗收時，由負責驗收的 agent 依證據判定結果，完成整批後交使用者檢閱。

批次交接或回報時，逐步寫明[發布、交付與結案](#發布交付與結案)的完成狀態與版本證據，從本機驗證到 `finish`。每個缺陷另按[缺陷記錄與防退化](course-import.md#缺陷記錄與防退化)交代重現證據、修前失敗、修後通過與缺陷紀錄位置。未執行的步驟寫待辦與原因。

公開候選建置須從 `.course-batch/` 下各自的候選目錄執行該目錄內的 `node build-course-library.js --pages`。已在 `course-content/` 的篇目原檔保留，匯出檔只用來加新篇目；要用匯出檔更新舊篇目（含重匯）須逐篇加 `--update=對話ID`，更新會整篇重生，蓋掉該篇只寫在教材檔的後續修正。舊目錄列過、教材檔卻不見的篇目會讓建置停手；先把檔案還原，確定要用匯出檔重生才加 `--update`。對帳檔放在 `.course-batch/imports/對話ID/run/reconciliation.json`，包含 `branch`、`sourceHash`、`artifact`、`artifactHash`、`rows`。`sourceHash` 是原頁擷取檔的 SHA-256。`artifactHash` 是候選教材 JS 將 CRLF 視為 LF 後的 SHA-256。

每筆 `rows` 填 `key`、`classification` 和 `proof`。來源鍵格式為 `訊息ID:區塊索引:asset或control:項目索引`，補記控制用 `supplement:control:索引`，索引從 0 起算。`restored` 或 `duplicate-mapped` 須附候選 JSON 的 `target`，元件可指到 `widgets/類型`。排除宿主介面時用 `decorative-excluded` 並寫理由。對帳檢查通過才能在 `stage` 填 `branch`、`run`、`artifactHash`。候選變更後更新對帳並重跑 `stage`，再重做 `verify`。登記後又開的重匯會阻擋交付，重跑原候選不會解除；完成該次重匯並改採用，或另開更新的一次匯入完成對帳後 `stage`。沒有 `stageRun` 的舊紀錄要先 `stage` 才能 `verify`。

branch 一律用字串，填小寫回覆 UUID 或畫面上從 1 起算的分支序號（如 "2"）。同篇不可切換識別方式。無法核對時停手。

所有命令前綴為 `node tools/course-batch.cjs`。寫入用 `apply 路徑`，傳 UTF-8 JSON，每筆必填最新 rev、action、proof（簡短證據位置或確認原話）。單元另填數字 id。首筆放系統暫存目錄，之後放 .course-batch/。出錯重查 status，禁止盲目重放。時間為 Unix 毫秒。

1. 使用網頁版 ChatGPT 的原對話生成、續跑與匯入。依既有匯入程序第 12 步確認有可執行的完整擷取路徑，也可由使用者交回完整內容與附件。先確認目標專案、新對話及額度授權。現行 CLI 與匯入程序只接受 ChatGPT 專案及對話 ID。start 填 scope 需求原文、project「高中學科規格」真實 ID。proof 記授權與資料版本。
2. 用 `prompt A` 取得課綱訊息，附指定資料。outline-send 填輸入框實際 text，成功才送一次；outline-link 填已送 text 與 url。使用者親自調整並確認完整定稿。
3. plan 填 outline（定稿的完整課程區塊原文）、targets（依序每單元一個 {"project":"正式專案ID"}，沿用者加 reuse 對話網址）。比對內容、分類及既有目錄，不用編號判重，不用 mixed。課程格式為 ## 大標、### 1. 單元、簡介、涵蓋內容：、- 條列。來源註記另存，格式不符請使用者確認，不能省略單元或自行改寫。
4. 展示 list 與 `prompt 1`、`prompt 2` 的完整 B（僅一單元就展示一份）。確認目標、篇數、驗收與重試額度後 approve。只有使用者可改 [固定模板](course-prompts.json)。A 只替換需求，B 只替換課程大標與單元原文。用程式直接搬運 stdout，勿加前綴、改標點、換行或續寫。
5. 依序新開真實科目對話。send 填輸入框 text，成功才按送出；link 填已送 text、url、anchor（原 user 訊息 ID，取不到時記可唯一辨識的序號）。等 nextSend（30–60 秒）或更長服務限制，再送下一篇。
6. 首輪逐篇讀原對話。生成中先等。result 填 branch（回覆 ID 或可辨識的分支序號）、result（complete、failed、partial、scope）。停等學生回答、缺章或缺章末習題屬 partial；超綱或課綱有誤屬 scope，交使用者。complete 前獨立核對學科、驗算、記錄訊息順序、題目、資產與互動。取回暫時失敗用 read-error，等 after 再讀，最多額外兩次。限流遵守較長等待，共通故障暫停。
7. 首輪整理完，對 retry 單元核對 url、anchor、branch、text，四欄送 regenerate。成功後僅在原對話上一則原始提問對應的回覆按「重新生成」一次。禁止新對話、代答、改 prompt 或追加訊息。clicked 填同樣四欄但 branch 換新分支，clicked=true。回步驟 6。每篇最多額外三次，預留即計數，跨 session 不退還。
8. sendingA、sending、clicking 表示可能已操作。先查看原畫面，成功只補登。確證未送才用 unsent（confirmed=true），確證未點才用 clicked=false 與原四欄。兩者都需 userApproval 原話、evidence 私有目錄下唯一 PNG 檔名，保留原檔。無法辨識分支或結果就停止該篇。blocked 由使用者處理後 resolve（confirmed=true）僅准重讀，不重置生成次數。
9. 依既有程序保護基線、登記真實 ID、隔離建置。先完成第 15 步的原頁、匯出、候選版對帳，再以 stage 登記 branch、候選版本與對帳證據路徑。已有缺漏的教材重匯時，先在私有目錄封存原始匯出、正式教材及目錄版本，沿用原對話與回覆分支。先重跑隔離候選，以新對帳證據驗收，保留歷史批次紀錄。逐篇核對公開欄位、公式、圖片、互動、作答保存及桌面／窄版，verify 記對帳與畫面證據。保留舊題組、前導題、版本及註記。依〈整批分階段〉完成對帳、回歸與交付。未完成逐篇回報原因。公開規格及發布依專案授權。

使用者明示整批停做時才用 abort（confirmed=true、userApproval 原話）。中止前先照〈接手〉備份 .course-batch/，下一次 start 會覆寫目前狀態。中止後不得用來重做同一範圍以重置次數。

CLI 限制登記順序、文字、分支、版本與次數。它不控制瀏覽器，也無法判讀截圖或代替人工驗收。

## 發布、交付與結案

1. **本機驗證**。先跑 `node tools/finish-lesson.cjs <前8碼>…`（剛匯入的加 `--fresh`），和原頁比對全過才算完成；沒過就修到過，不得先宣稱完成再補。`verify` 只認 `reports/source-parity.json` 裡同一版本的通過紀錄，私有講義改用 `node tools/source-parity.cjs --private --record`。再依[驗證指令](project-rules.md#驗證指令)完成靜態檢查、逐篇驗收與離線驗證。逐篇以 `status 單元ID` 的 `currentLessonVersion` 驗收並填入 `verify` 的 `lessonVersion`。顯示 `stale` 時重驗後再登記。公開批次用 `node audit-course-browser.js --local --batch-evidence` 保存該版報告並確認離線入口一致。
2. **推送與公開稽核**。公開版須通過上一步並符合[發布授權](project-rules.md#發布)與[收尾程序](procedures/close-round.md)才推送。上線後以 `node audit-course-browser.js --online --batch-evidence` 核對同一交付版本，通過才進正式交付。私有講義跳過推送與公開稽核。
3. **正式交付**。以一則訊息提供可開啟的入口、交付版本、篇目範圍及查看重點。確認送出才登記 `deliver`，以可回查的交付訊息為 `proof`。送出後中斷時先核對原訊息再補登。使用者若要求先看隔離候選，可提供標明候選版本的預覽。預覽不登記 `deliver`。
4. **使用者驗收**。收到該版的驗收原話才登記 `accept`，以原話填 `userApproval`，再執行 `finish`。等待使用者時結束本輪，沒有新回覆就勿重送。若使用者退回，登記 `withdraw`，把回覆記入 `proof`，修正後交付新版。

以 `release` 查 `releaseVersion`。`deliver`、`accept`、`withdraw` 和 `finish` 都填此完整交付版本。使用私有講義時，用 `status 單元ID private`、`release private`，各登記動作填 `edition: "private"`。

## 多 session 共同交付

使用者可直接分派互不重疊的範圍。各 session 依〈接手〉管理自己的工作副本，按〈整批分階段〉完成負責範圍的檢查及驗收。多個獨立批次各自推進。成果與證據交給派工指定的接收者。未指定時，交給派工的使用者或主 agent。主 agent 可只負責分工、核對證據與整合。

多個 session 共用同一批次紀錄或需要共同入口時，由使用者指定一名整合者。可由使用者本人、指定的 session 或主 agent 擔任。尚未指定時，各 session 先完成可獨立驗收及交付的範圍，共用寫入留待指定。

整合者統一登記共用批次狀態、更新共用教材目錄與 Git，並確認同一批的所有範圍完成當前階段才推進。各 session 可平行完成當前階段的作業。同帳號的送出與重生由一名操作協調者統一管間隔與額度；同一批次由整合者先登記，再由指定 session 操作一次並交回證據。收齊來源與候選後，整合者用同一基線合批建置。各 session 驗收共同候選中自己負責的篇目，保存各自的報告，將建置檔雜湊與驗收證據交給整合者。整合者核對證據版本，從共同入口跑全站稽核，按當輪條件登記 `verify` 並一次交付。共用程式變更時，先重驗受影響的篇目。

## 不推送的私有講義

不公開的講義放在 `local-handouts/`（獨立 git 倉庫，無 remote，上層 `.gitignore` 已排除）。步驟 1 至 8 照常，步驟 9 起改走私有路徑：清單、原始匯出、媒體都放 `local-handouts/` 下，格式與根目錄相同（`chatgpt-course-export-manifest.json`、`course-exports/<科目>/<專案> [<專案ID>]/<對話ID>.json`、`course-media/`）。執行 `node build-course-library.js --private`，輸出 `local-handouts/library.html`、`course-content/`、`reports/`，直接開啟 `library.html` 閱讀。此模式不讀寫根目錄的清單、`index.html`、`course-library.html` 與 `reports/`，不需隔離副本，但需要本機的 `.course-local/index.template.html`（已被 gitignore，新機器要先備齊）。科目由專案名稱推導：「選修」或「必修」接物理、化學、生物、地球科學開頭時，分別歸該科，其餘歸數學，資料夾名稱照此放。Reader 的講義目錄將必修自然四科併入「高中自然」顯示，僅影響目錄分組，不改變教材的 `subject` 或資料夾名稱。專案 ID 與對話 ID 仍須是 ChatGPT 格式（見 ROADMAP 的 Gemini 條目）。在 `local-handouts/` 內 commit，不要加 remote。步驟 9 的公開稽核與 `--pages` 不適用於私有講義。
