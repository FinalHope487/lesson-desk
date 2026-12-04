# 現況

最後更新：2026-12-04。只記目前生效的事；理由與沿革看 Git 與 `DECISIONS.md`。上限 6 KiB。

啟動、換 session 或 compact 後，若根目錄有 `.course-batch/`，先跑 `node tools/course-batch.cjs status`，依 `workflow` 的步驟、缺證據及下一步接手。新增或續做講義必讀 `docs/course-batch.md`。查狀態不授權送出訊息。紀錄缺失或損壞時停手，不憑摘要重送。

## 目標

- 產品：讓使用者在瀏覽器閱讀高中數學、物理、化學、生物與地球科學教材，加入段落註解和引導問題，並保存作答。
- 現階段：維護現有教材閱讀與註記網站；下一個產品改進目標待 user 指定。
- 只有 user 能驗收。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 教材與註記 | 網站目錄目前有 127 篇教材（`docs/spec.md` 仍寫 103；待決是否套用動態篇數提案）；Reader 依實際載入教材數量顯示篇數。可匯入 JSON、Markdown 或純文字，加入註記／引導問題，並匯出含註記的 JSON。匯入檔在瀏覽器處理。 |
| 發布 | README 說明 GitHub Pages 使用 `main` 分支根目錄。這是發布設定說明，不代表已授權推送 `main`。 |

公開契約與驗收條件在 `docs/spec.md`。

## 下一步

- 學測自然科：必修生物 8 篇、地球科學 10 篇在分支 `science/gsat-bio-earth`，未併入 `main`，等 user 驗收；批次停在 `complete`，互動模型見 `ROADMAP.md`。併入 `main` 時，把這 18 篇原始匯出從該工作副本的 `course-exports/` 補到主工作樹，否則下次重建會缺篇。必修物理、化學由兩個 Codex agent 在分支 `science/gsat-physics`、`science/gsat-chemistry` 處理。
- 高三選修數學甲 I：正式目錄、manifest、教材檔均為 109 篇且缺少 0 篇。離線和公開站的全站報告已按各自交付版本收錄。續做時由 `status` 查待登記的逐篇驗證，依批次流程核對證據後交付 user 驗收。數學歸納法手冊目標待後續單元核對。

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
