# 講義原頁擷取與重匯

觸發：從 ChatGPT 網頁擷取講義，或重匯已收錄的講義。讀者：執行 Agent。對帳與正式整合依 [add-course-entry-workflow.txt](procedures/add-course-entry-workflow.txt) 第 15–23 步。

## 擷取與保存

1. 確認原對話 ID、回覆分支與該分支的可見助教訊息 UUID。先讀原頁並記下章節、公式、圖表、題卡與必要互動的來源位置。圖表要從資料表取得原值。操作可逆控制前後記下輸入與結果，完成後恢復原顯示。送出訊息、代答、重生須有另行授權。
2. 執行 `node tools/course-import.cjs receive <對話UUID> <嘗試名稱> <分支>`。用同一登入瀏覽器另開工具印出的 loopback 頁面，先確認「擷取資料」表單可達。接收器使用隨機埠和路徑，表單必須同來源，成功存檔即關閉。
3. 讀取 `tools/capture-course-page.js` 的函式。在原頁執行該函式，參數填 `{ conversationId, branch, assistantId, observations }`。`observations` 是原頁操作證據陣列，每筆記位置、操作、操作前後結果或未取得原因。使用 CUA 時，把函式直接作為 `sourceTab.playwright.evaluate(函式, 參數)` 的第一個參數，將結果留在同一個 REPL 變數。原頁顯示範圍有限時先展開或逐段比對。擷取到 HTML 或控制元素只證明當下可見狀態。以 `JSON.stringify(capture)` 將結果填進接收頁，核對欄位長度再按「保存」。確認 HTTP 201、終端輸出的 SHA-256 與 `status` 階段 `captured`。只回報訊息、公式、資產件數及缺口。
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

工具核對檔案、階段和雜湊，以及候選與建置教材的完整資料（僅排除建置器依 manifest 覆寫的 `project`、`projectId`、`subject`）。操作者負責查閱對帳與實測證據。

## 單一 session

每個 session 負責當輪分配的一篇或多篇。同一單元同時只由一個 session 負責。記下單元、原對話與分支（取得後補登）、建置基線、可寫位置與交付對象。各自在獨立工作副本或隔離建置目錄操作，來源、候選和證據寫入各單元自己的匯入嘗試目錄。開工先確認來源可讀、私有目錄可寫、本機驗收入口可用。

各 session 依[整批分階段](course-batch.md#操作)完成負責範圍的對帳、修正、建置與瀏覽器驗收，逐篇依當輪授權登記 `browser`。依[多 session 共同交付](course-batch.md#多-session-共同交付)確定接收者，交付原對話及分支、候選與建置檔雜湊、驗收報告、截圖、已記錄的未知元件和剩餘阻擋項。同批其他篇受阻時，完成當前階段可做的檢查。需要修改和其他 session 共用的 Reader、教材目錄或其他共用檔案時，先保留證據與最小修正建議，交共用檔案的負責人處理。共同候選由指定整合者合批，各 session 驗收各自負責的篇目。
