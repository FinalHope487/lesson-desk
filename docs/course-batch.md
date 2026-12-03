# 批次新增講義

觸發：新增、續跑講義或 compact 後接手。讀者：執行 Agent。以本文件管生成與續跑，匯入與驗收依 [既有程序](procedures/add-course-entry-workflow.txt)。禁止開 Astra 子代理。

## 接手

在原工作副本執行 `node tools/course-batch.cjs status`（Node 24，內建 SQLite）。依 next、item、rev 接手。只有需要時查 `status 1`、`list` 或 `event 版本號`。不要把整批原文載入上下文。Codex SessionStart 的 resume 只注入一行提醒，未啟用 hook 時依 STATE.md 手動查。查狀態不代表授權。

接手匯入或重匯時，先另外跑 `node tools/course-import.cjs status`。重匯以獨立紀錄的最新階段為準。舊版的 `verified` 保留在批次紀錄供回查。待續跑的重匯依[擷取與續跑流程](course-import.md)處理。

同時只讓一名操作者控制同一個瀏覽器工作階段。停機先停外部動作。只在所有程序退出後備份整個私有 .course-batch/（含 SQLite、附件與證據），不得提交或公開。換工作副本須帶最新備份。資料缺失、版本不符、外部狀態不明時停手；禁止刪紀錄、改庫、另開批次重置次數。

## 操作

**逐篇完成模式**

使用者要求「每篇走完才做下一篇」時，依單元編號處理。下列順序和驗收條件優先於後續步驟的批次順序。前一篇的本輪候選完成瀏覽器驗收並登記 `verify` 後，才可送出、擷取或建置下一篇。已送出的單元保留原對話，到該篇時接續。首次送出仍須符合既定間隔。本篇首輪判定需重試時，直接依第 7 步處理本篇。舊版 `verified` 只供回查，不能抵用本輪候選的驗收。

當輪已明示授權的單元、操作及技術驗收，直接沿用。重生成只在已授權的額度內執行。遇到阻礙時，列出受阻的具體操作和實際錯誤，完成同一篇仍可做的檢查。使用者已委託技術驗收時，由 agent 依證據登記 `verify`，不逐篇等待使用者再次確認。全部單元通過、可在指定的交付入口開啟，且既有回歸檢查通過後，執行 `finish` 並一次交付使用者檢閱。

branch 一律用字串，填小寫回覆 UUID 或畫面上從 1 起算的分支序號（如 "2"）。同篇不可切換識別方式。無法核對時停手。

所有命令前綴為 `node tools/course-batch.cjs`。寫入用 `apply 路徑`，傳 UTF-8 JSON，每筆必填最新 rev、action、proof（簡短證據位置或確認原話）。單元另填數字 id。首筆放系統暫存目錄，之後放 .course-batch/。出錯重查 status，禁止盲目重放。時間為 Unix 毫秒。

1. 預設使用網頁版 ChatGPT 或 Gemini。依既有匯入程序第 12 步確認有可執行的完整擷取路徑，也可由使用者交回完整內容與附件。先確認目標專案、新對話及額度授權。現行 CLI 與匯入程序只接受 ChatGPT 專案及對話 ID。可用 Gemini 整理教材或起草，正式生成、續跑與匯入仍使用網頁版 ChatGPT 的原對話。start 填 scope 需求原文、project「高中學科規格」真實 ID。proof 記授權與資料版本。
2. 用 `prompt A` 取得課綱訊息，附指定資料。outline-send 填輸入框實際 text，成功才送一次；outline-link 填已送 text 與 url。使用者親自調整並確認完整定稿。
3. plan 填 outline（定稿的完整課程區塊原文）、targets（依序每單元一個 {"project":"正式專案ID"}，沿用者加 reuse 對話網址）。比對內容、分類及既有目錄，不用編號判重，不用 mixed。課程格式為 ## 大標、### 1. 單元、簡介、涵蓋內容：、- 條列。來源註記另存，格式不符請使用者確認，不能省略單元或自行改寫。
4. 展示 list 與 `prompt 1`、`prompt 2` 的完整 B（僅一單元就展示一份）。確認目標、篇數、驗收與重試額度後 approve。只有使用者可改 [固定模板](course-prompts.json)。A 只替換需求，B 只替換課程大標與單元原文。用程式直接搬運 stdout，勿加前綴、改標點、換行或續寫。
5. 依序新開真實科目對話。send 填輸入框 text，成功才按送出；link 填已送 text、url、anchor（原 user 訊息 ID，取不到時記可唯一辨識的序號）。等 nextSend（30–60 秒）或更長服務限制，再送下一篇。
6. 首輪逐篇讀原對話。生成中先等。result 填 branch（回覆 ID 或可辨識的分支序號）、result（complete、failed、partial、scope）。停等學生回答、缺章或缺章末習題屬 partial；超綱或課綱有誤屬 scope，交使用者。complete 前獨立核對學科、驗算、記錄訊息順序、題目、資產與互動。取回暫時失敗用 read-error，等 after 再讀，最多額外兩次。限流遵守較長等待，共通故障暫停。
7. 首輪整理完，對 retry 單元核對 url、anchor、branch、text，四欄送 regenerate。成功後僅在原對話上一則原始提問對應的回覆按「重新生成」一次。禁止新對話、代答、改 prompt 或追加訊息。clicked 填同樣四欄但 branch 換新分支，clicked=true。回步驟 6。每篇最多額外三次，預留即計數，跨 session 不退還。
8. sendingA、sending、clicking 表示可能已操作。先查看原畫面，成功只補登。確證未送才用 unsent（confirmed=true），確證未點才用 clicked=false 與原四欄。兩者都需 userApproval 原話、evidence 私有目錄下唯一 PNG 檔名，保留原檔。無法辨識分支或結果就停止該篇。blocked 由使用者處理後 resolve（confirmed=true）僅准重讀，不重置生成次數。
9. 依既有程序保護基線、登記真實 ID、隔離建置。先完成第 15 步的原頁、匯出、候選版對帳，再以 stage 登記 branch、候選版本與對帳證據路徑。已有缺漏的教材重匯時，先在私有目錄封存原始匯出、正式教材及目錄版本，沿用原對話與回覆分支。先重跑隔離候選，以新對帳證據驗收，保留歷史批次紀錄。逐篇核對公開欄位、公式、圖片、互動、作答保存及桌面／窄版，verify 記對帳與畫面證據。保留舊題組、前導題、版本及註記。完整對帳、重跑零新增、舊教材與全站稽核、使用者驗收後 finish。未完成逐篇回報原因。公開規格及發布依專案授權。

使用者明示整批停做時才用 abort（confirmed=true、userApproval 原話）。中止前先照〈接手〉備份 .course-batch/，下一次 start 會覆寫目前狀態。中止後不得用來重做同一範圍以重置次數。

CLI 限制登記順序、文字、分支、版本與次數。它不控制瀏覽器，也無法判讀截圖或代替人工驗收。

## 多 session 共同交付

先確認當輪目標允許各篇平行準備，以及共同交付須遵守的順序。逐篇完成模式仍適用於要求「每篇走完才做下一篇」的批次。同意平行後，各 session 依[單篇 session](course-import.md#單篇-session)自行完成本篇與驗收。使用者可自行分派各篇，需要主 agent 協調時再指定。主 agent 可只負責分工、核對證據與整合。

同一批次指定一名整合者。由整合者統一登記批次狀態、管理同帳號送出與重生的間隔和額度、更新共用教材目錄與 Git。送出或重生前由整合者登記，再由指定 session 操作一次並交回證據。各 session 將結果交回整合者。整合者核對候選、建置檔與證據的雜湊，依當輪順序整合並登記 `verify`。共用程式變更時，先重驗受影響的候選。需要共同入口時，合併後跑全站稽核，依當輪完成條件交付。

## 不推送的私有講義

不公開的講義放在 `local-handouts/`（獨立 git 倉庫，無 remote，上層 `.gitignore` 已排除）。步驟 1 至 8 照常，步驟 9 起改走私有路徑：清單、原始匯出、媒體都放 `local-handouts/` 下，格式與根目錄相同（`chatgpt-course-export-manifest.json`、`course-exports/<科目>/<專案> [<專案ID>]/<對話ID>.json`、`course-media/`）。執行 `node build-course-library.js --private`，輸出 `local-handouts/library.html`、`course-content/`、`reports/`，直接開啟 `library.html` 閱讀。此模式不讀寫根目錄的清單、`index.html`、`course-library.html` 與 `reports/`，不需隔離副本，但需要本機的 `.course-local/index.template.html`（已被 gitignore，新機器要先備齊）。科目由專案名稱推導：「選修物理」開頭歸物理、「選修化學」開頭歸化學，其餘歸數學，資料夾名稱照此放。專案 ID 與對話 ID 仍須是 ChatGPT 格式（見 ROADMAP 的 Gemini 條目）。在 `local-handouts/` 內 commit，不要加 remote。步驟 9 的公開稽核與 `--pages` 不適用於私有講義。
