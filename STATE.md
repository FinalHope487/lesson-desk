# 現況

最後更新：2026-12-04。只記目前生效的事；理由與沿革看 Git 與 `DECISIONS.md`。上限 6 KiB。

啟動、換 session 或 compact 後，若根目錄有 名為 .course-batch 的資料夾，先跑 `node tools/course-batch.cjs status`。新增或續做講義必讀 `docs/course-batch.md`，依紀錄的下一步接手。查狀態不授權送出訊息。紀錄缺失或損壞時停手，不憑摘要重送。

## 目標

- 產品：讓使用者在瀏覽器閱讀高中數學、物理與化學教材，加入段落註解和引導問題，並保存作答。
- 現階段：維護現有教材閱讀與註記網站；下一個產品改進目標待 user 指定。
- 只有 user 能驗收。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 教材與註記 | 網站目錄目前有 104 篇教材（`README.md` 與 `docs/spec.md` 仍寫 103）；可匯入 JSON、Markdown 或純文字，加入註記／引導問題，並匯出含註記的 JSON。匯入檔在瀏覽器處理。 |
| 發布 | README 說明 GitHub Pages 使用 `main` 分支根目錄。這是發布設定說明，不代表已授權推送 `main`。 |

公開契約與驗收條件在 `docs/spec.md`。

## 下一步

- 高三選修數學甲 I：依整批階段完成第 1～6 單元。批次目前 rev40：第 1、2 單元為 `verified`，第 3～6 單元為 `complete`，尚待 stage、逐篇畫面驗收、verify 與 finish。第 3～6 單元私有目錄 5 篇（第 2～6 單元），預期與實際相符 5 篇、缺少 0 篇。U3～U6 來源擷取記錄 129 個資產及 131 個互動控制，帳內 260 筆目前為還原 84、裝飾排除 117、重複映射 1、證據不足 58（U3=1、U4=22、U5=0、U6=35）；另在 U6 原頁 HTML 發現 2 個未列入 controls 的 Graphable `math-field` 公式輸入欄，對帳範圍仍未完整。U4 v3 隔離建置通過，8 張來源 SVG 與矩形最佳化圖的映射經唯讀複審通過；相關五組離線測試先前 14 項全通過。批次仍停在 `build`，不得據此登記 stage 或 browser。U1 新版重匯 `unit1-widgets-pending-20261203` 也停在 `build`，8 個必要互動卡尚無來源行為證據；舊版的 `verified` 不代表新版已驗收。下一步須完成 U3、U4、U6 離線來源／候選對帳及 U1 互動缺證收斂，再以允許的瀏覽器入口完成桌面／窄版、互動、保存作答與重匯驗收；目前 CUA 的 URL 政策拒絕 `file://`，並禁止以替代瀏覽器途徑繞過，因此候選不能登記 `browser`、批次不能 verify／finish。第 2 單元既有隔離驗收證據見 `unit2-browser-20261203`；第 1 單元新版對帳見 `.course-batch/reimport-unit1/source-reconciliation.md`；第 3～6 單元資產對帳見 `.course-batch/source-reconciliation-units3-6.md`。數學歸納法的課程手冊學習目標待後續單元核對是否涵蓋。
- 推送受阻：`4bd1831`、`3789e7d` 與其他先前 commits 未經獨立審查；第一單元本輪程式差異由 ChatGPT 第 3 輪獨立複審通過。工作樹仍有非本任務的 `README.md`、`ROADMAP.md` 未提交修改，推送前須先清理或由 user 決定處理。

## 停損訊號

| 訊號 | 動作 |
|---|---|
| 這一輪讓原本好的東西變差 | 回退這一輪，不往上疊 |
| 同類問題連續出現、修一處壞一處 | 停手，重新審視那個契約 |
| 發生資料遺失、誤推送或誤對外發送 | 停手，不自行修補；回報當下狀態與可回退的手段，由 user 決定 |

## 檔案地圖

「人」＝user 會讀也可能改，用 user 的語言、自然語言寫。「agent」＝只有 agent 讀，用結構化寫法。

| 檔案 | 讀者 | 何時讀 |
|---|---|---|
| `AGENTS.md`、`STATE.md` | 人、agent | 每次開工先讀（有 `CLAUDE.md` 匯入的平台自動載入） |
| `DECISIONS.md` | 人、agent | 對某個決定有疑問時 |
| `ROADMAP.md`、`ROADMAP/` | 人、agent | 選工作時 |
| `QUESTIONS.md` | 人、agent | 有待決問題時 |
| `docs/spec.md`、`docs/plans/` | 人、agent | 動到公開契約或接手跨輪計畫時 |
| `docs/procedures/` | agent | `AGENTS.md`〈程序〉的觸發條件成立時 |
| `docs/project-rules.md`、`docs/testing.md`、`docs/cold-review.md` | agent | 要跑驗證、審查或委派時 |

## 測試

依 `docs/project-rules.md` 的「驗證指令」執行。
