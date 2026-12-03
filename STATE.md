# 現況

最後更新：2026-12-03。只記目前生效的事；理由與沿革看 Git 與 `DECISIONS.md`。上限 6 KiB。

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

- 高三選修數學甲 I：目前目標為依整批階段完成第 1～6 單元。批次 rev33 有 2 篇 `verified`、4 篇 `waiting`。第 2 單元以 `unit2-browser-20261203` 完成隔離驗收，`course-import` 已登記 `browser`。桌面／窄版、4 題選擇回饋及 6 題申論、10 題匯出後重匯等 28 項 UI 檢查全通過，105 篇隔離全站稽核無問題。較早的第 2 單元 `unit2-markdown-20261203` 已刪除，相同原頁來源保存在新版。第 2 單元尚未納入正式網站，第 3 單元未在本輪操作。第 1 單元舊版已私有封存，本機目錄仍是舊版講義；最新隔離重匯嘗試 `unit1-widgets-pending-20261203` 建置為 104/104，`course-import` 階段停在 `build`。355 筆映射資料已通過唯一性與 fingerprint 一致性檢查；實際瀏覽器以 1 筆真實註記完成 23 項遷移、編輯、匯出、重匯與刪除檢查，Reader 桌面／窄版、圖表控制、作答保存與匯出重匯通過 29/29 項 UI 檢查，實際 PNG 解碼像素驗證涵蓋明暗主題、隱藏系列與表格模式。8 個 `source-evidence-required` 互動卡片尚無來源行為證據，依本輪範圍只記錄；9 題答案仍刻意留白。候選未納入正式網站；對帳見 `.course-batch/reimport-unit1/source-reconciliation.md`。數學歸納法的課程手冊學習目標待後續單元核對是否涵蓋。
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
