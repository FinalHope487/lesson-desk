# 講義原頁擷取與重匯

觸發：從 ChatGPT 網頁擷取講義，或重匯已收錄的講義。讀者：執行 Agent。對帳與正式整合依 [add-course-entry-workflow.txt](procedures/add-course-entry-workflow.txt) 第 15–23 步。

## 擷取與保存

1. 確認原對話 ID、回覆分支與該分支的可見助教訊息 UUID。從原頁逐章記下章節、題目、答案、題組後第一段、公式、圖表與必要互動。將需驗收的項目寫入擷取的 `observations`，每筆加 `checklistKey`、`kind`、`sourceNeedle`。圖片另加從原圖解碼得到的 `pixelHash`。圖表要從資料表取得原值。操作可逆控制前後記下輸入與結果，完成後恢復原顯示。送出訊息、代答、重生須有另行授權。
2. 執行 `node tools/course-import.cjs receive <對話UUID> <嘗試名稱> <分支>`。用同一登入瀏覽器另開工具印出的 loopback 頁面，先確認「擷取資料」表單可達。接收器使用隨機埠和路徑，表單必須同來源，成功存檔即關閉。
3. 讀取 `tools/capture-course-page.js` 的函式。在原頁執行該函式，參數填 `{ conversationId, branch, assistantId, observations }`。`observations` 是原頁操作證據陣列，每筆記位置、操作、操作前後結果或未取得原因。原頁有滑桿、選項、輸入欄等互動元件時，先在原頁執行 `tools/capture-genui-observations.js`，把回傳的 `kind: "genui"`（元件程式與常數）併入 `observations`；缺這一筆，`finish-lesson` 會拒絕，之後也沒有東西可以還原元件。使用 CUA 時，把函式直接作為 `sourceTab.playwright.evaluate(函式, 參數)` 的第一個參數，將結果留在同一個 REPL 變數。原頁顯示範圍有限時先展開或逐段比對。擷取到 HTML 或控制元素只證明當下可見狀態。以 `JSON.stringify(capture)` 將結果填進接收頁，核對欄位長度再按「保存」。確認 HTTP 201、終端輸出的 SHA-256 與 `status` 階段 `captured`。只回報訊息、公式、資產件數及缺口。
4. 若瀏覽器到不了 loopback，先查接收器是否已在本機監聽及登入瀏覽器是否能到該頁。已持有完整本機 JSON 時改用 `node tools/course-import.cjs save <對話UUID> <嘗試名稱> <分支> <JSON 路徑>`。既有擷取符合上述格式就直接沿用。舊格式有完整證據時，在私有副本轉成同一格式，保留原檔。傳輸失敗保留已取得證據，依實際缺項記待辦。

## 接手與驗收

**瀏覽器驗收與判定**

ChatGPT 原頁使用已授權的網頁工具擷取。隔離候選預設從專案既有的本機 Node.js Playwright 啟動 Chrome／Chromium，開啟隔離副本的 `index.html`，私有講義使用 `library.html`。

正式開工時，在負責驗收的 session 用上述入口實測一篇已存在的教材，確認可載入並將截圖存到自己的報告目錄。回報使用的命令或腳本、入口路徑與成功截圖，或原始錯誤及影響。若當輪只要求開工計畫，先列出預定的驗收方法與隔離路徑，將結果標為待實測。入口受工具限制時，依工具規則採用可用的驗收入口，或交接同一候選的實測證據。

對同一候選雜湊核對原頁與呈現結果、桌面與窄版、必要互動，以及作答匯出後重新匯入。保存操作結果和截圖，再登記 `browser`。章節稽核通過仍須完成這些操作。

現有 Reader 能處理的可見錯誤，修正後重驗。使用者明示只需記錄的未知元件，須記原頁位置、候選呈現、無法解析的證據及影響，並列入對帳。`pending` 只列會阻擋本輪驗收的缺項。必要功能的證據不足時留在 `build`，不得把它歸為未知元件。只有本輪必要檢查全過，且 `browser` 證據對應同一個候選與建置檔，才可在批次登記 `verify`。候選變更後須重驗。

用 `node tools/course-import.cjs status` 找未結案紀錄，指定 `status <對話UUID> <嘗試名稱>` 時顯示該次雜湊。每次嘗試都有獨立的 `.course-batch/imports/<對話UUID>/<嘗試名稱>/`。嘗試名稱用小寫字母、數字與連字號，分支用原始回覆 UUID 或原頁的正整數序號。

| 階段 | 接手動作 |
|---|---|
| `waiting-source` | 完成原頁擷取，或續用已保存的完整本機來源。 |
| `captured` | 依 Reader 支援格式轉換，將隔離建置輸入存為 `candidate.json`。只將核准教材欄位放入候選，原頁 HTML 和擷取證據留在私有目錄。 |
| `candidate` | 逐項對帳後，依匯入程序做隔離建置，保存目標教材 JS 副本和建置證據。允許先用隔離版定位來源缺漏或待還原互動。 |
| `build` | 實測桌面、窄版、必要互動、作答保存與舊註記。重匯時先在舊版建立並匯出測試註記和作答，再載入候選確認仍落在原段或原題。訊息 ID、原句或段落位置有變時，把錨點差異加入對帳。 |
| `browser` | 這次候選的瀏覽器驗收證據已登記，依匯入程序執行正式整合及使用者驗收。 |
| `blocked` | 查單次 `status` 的錯誤及實際檔案。已有證據的內容改變時另開一次匯入，沿用已核對的原頁來源。 |

保存建置結果及瀏覽器對帳後，分別執行 `node tools/course-import.cjs record <對話UUID> <嘗試名稱> build|browser <證據JSON路徑>`。證據 JSON 使用下列欄位。瀏覽器驗收前先保存實際稽核、操作和畫面證據。

| 欄位 | 值 |
|---|---|
| `branch`、`sourceHash`、`candidateHash` | 讀取同次嘗試的 `status`。 |
| `artifact`、`artifactHash` | 私有嘗試目錄內的建置教材 JS 檔名及 SHA-256。兩個階段須指向相同內容。 |
| `proof` | 紀錄實際命令、結束碼、案例數、對帳、截圖及其他證據的位置。 |
| `lessonVersion` | `browser` 必填實際驗收的單篇版本（64 位小寫十六進位 SHA-256），取自 `node tools/course-batch.cjs status 單元ID`（私有講義加 `private`）的 `currentLessonVersion`。批次 `verify` 只認同一版本的紀錄。Reader、入口 HTML、引用圖片或該篇目錄資料改變後重驗，用新的 `lessonVersion` 再執行一次 `record … browser`，原紀錄保留。缺少版本的舊瀏覽器紀錄仍可讀取及追加新版證據，但不能作為本輪版本驗收。 |
| `checks`、`pending` | `browser` 必填。依本節的瀏覽器驗收條件逐項通過後填 `{"sourceMatch":true,"desktop":true,"narrow":true,"interactions":true,"savedWork":true}`，並填 `pending: []`。仍有阻擋本輪驗收的缺項時，留在 `build` 並保存待辦。 |
| `checklistHash`、`observations` | `browser` 必填來源清單雜湊及桌面、窄版逐項實測資料。依[匯入後逐項驗收](#匯入後逐項驗收)取得。 |

工具核對檔案、階段和雜湊，以及候選與建置教材的完整資料（僅排除建置器依 manifest 覆寫的 `project`、`projectId`、`subject`）。操作者負責查閱對帳與實測證據。

## 單一 session

每個 session 負責當輪分配的一篇或多篇。同一單元同時只由一個 session 負責。記下單元、原對話與分支（取得後補登）、建置基線、可寫位置與交付對象。各自在獨立工作副本或隔離建置目錄操作，來源、候選和證據寫入各單元自己的匯入嘗試目錄。開工先確認來源可讀、私有目錄可寫、本機驗收入口可用。

各 session 依[整批分階段](course-batch.md#操作)完成負責範圍的對帳、修正、建置與瀏覽器驗收，逐篇依當輪授權登記 `browser`。依[多 session 共同交付](course-batch.md#多-session-共同交付)確定接收者，交付原對話及分支、候選與建置檔雜湊、驗收報告、截圖、已記錄的未知元件和剩餘阻擋項。同批其他篇受阻時，完成當前階段可做的檢查。需要修改和其他 session 共用的 Reader、教材目錄或其他共用檔案時，先保留證據與最小修正建議，交共用檔案的負責人處理。共同候選由指定整合者合批，各 session 驗收各自負責的篇目。

## 匯入後逐項驗收

先跑 `node tools/finish-lesson.cjs <前8碼> --fresh`，把列出的缺漏全部修掉，再開始下面的人工驗收。題幹、選項、空格照原頁抄，不濃縮、不改寫；原頁沒有的補充題要在 `tools/source-parity-reviewed.json` 寫理由。工具比對原頁與畫面的文字、題目、圖表、模型是否齊全；答案對不對、圖畫得對不對、操作手感仍要人看。

由驗收 agent 在已確認的 ChatGPT 分支逐章展開，先獨立觀察並寫下每個章名、題幹條件、子題、解答、題組後第一段正文、表格、圖與模型。禁止從候選或擷取函式反推預期。每項標記章節位置與唯一 key；必要項無法展開或辨識時留在 pending。對照原頁與擷取，漏擷取就回原分支補取；抓到卻轉錯就修轉換器；候選正確而顯示或操作失敗就修 Reader。修後重驗該項、同批同型案例與受影響版本。

在此次私有匯入目錄保存 `source-checklist.json`（conversationId、branch、assistantId、mode 為 new 或 reimport、pending 陣列、items 陣列）。每項填 key、location、kind、expected、sourceNeedle。kind 可填 text、question、answer、boundary、table、image、model、saved-note、saved-answer。原頁項目依擷取時登記的 checklistKey 逐一填入。sourceNeedle 填原助手訊息中能唯一定位該項的原文或資產標記。擷取清冊與驗收清單須一致，缺項先回已確認的原頁補證。文字預期填實際可讀片段；圖片須符合擷取時登記的原圖指紋；模型填以相同輸入操作前後的兩筆不同讀值。對同型模型分別操作並觀察其他模型維持原值。

重匯時先用舊版建立測試註記及可作答題目的測試作答，匯出同一篇為 `old-work.json`，保存於私有匯入目錄。在清單填此備份的 SHA-256 為 `oldWorkHash`，將測試值填入 `saved-note`、適用時的 `saved-answer`，定位到原段與原題。把測試備份載入候選，重載並確認可見、可編輯。舊版備份有題目、題組、前導題或作答資料時，須實測作答保留。截圖及操作證據留私有目錄。

將定位方式寫成私有 JSON 的 `probes` 陣列，逐項填與來源清單相同的 `key`、`kind` 和 Reader 的 `selector`。每個 selector 指向該項所在的章節、題卡、圖或讀值。文字可用 `fragment` 核對指定片段。模型填 `input.selector`、`input.values`、同型元件的 `input.peers` 讀值位置。用 `actions` 依序開啟章節、上傳測試備份、重載並開回原題。程式與欄位見 [Reader 探針](../tools/reader-observations.cjs)。

執行 `node tools/reader-observations.cjs <候選入口.html> <對話ID> <私有探針JSON>`。工具在桌面和窄版各開一個新瀏覽器資料環境、輸出實測 JSON，並在探針檔旁保存兩張截圖。用舊版測試備份驗重匯，勿拿學生的真資料當測試資料。圖的預期值由已核對的原圖解碼成 RGBA，填「寬:高:像素 SHA-256」。不同渲染機制的行為、內容正確性、畫面重疊與重新編輯後再次保存，仍需保存實際操作和畫面證據。

把輸出填入 `browser` 證據的 `observations`，以原始清單位元組的 SHA-256 填入 `checklistHash`。執行 `record browser` 逐項比對相同來源及版本。已登記的來源清單留原檔，清單或候選的內容改變時開新嘗試。舊紀錄仍可查，當前版本一律依新流程驗收。

驗收任務只查授權範圍。只讀驗收時回報可重現的位置、預期、實際、歸因與下一步；有修復授權時直接處理技術問題。相同輸入和修法再失敗就定位原因，繼續其他獨立篇目。只在要改教學取捨、影響既有學生資料、缺少專屬來源或新增授權時合併詢問。Agent 負責找錯與技術驗收，最後由使用者驗收交付版本。

### 缺陷記錄與防退化

1. **留下重現證據**。在私有匯入目錄記下對話分支、候選與驗收版本、重現步驟、預期、實際、證據位置及第一個失真層。
2. **驗證防退化**。優先補能重現缺陷的最小檢查，取得修前失敗及修後通過的證據。從同一入口重驗同類案例，保存結果。
3. **更新紀錄**。在 [修過的問題](fixed-issues.md) 登記檢查名稱及仍未覆蓋的情況。未解的阻擋項留在私有待辦及批次摘要，更新下一步。環境坑依[收尾程序](procedures/close-round.md#紀錄條件成立才做)登記。
