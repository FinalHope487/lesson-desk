# 現況

最後更新：2026-12-31。只記目前生效的事；理由與沿革看 Git 與 `DECISIONS.md`。上限 6 KiB。

接手先讀 `docs/project-rules.md`「暫存與接手」。舊稿只當線索。整理必讀 `docs/repo-cleanup.md`，不明檔保留並寫入 `ROADMAP.md` 才算交接。

啟動、換 session 或 compact 後，若根目錄有 `.course-batch/`，先跑 `node tools/course-batch.cjs status`，依 `workflow` 的步驟、缺證據及下一步接手。新增或續做講義必讀 `docs/course-batch.md`。查狀態不授權送出訊息。紀錄缺失或損壞時停手，不憑摘要重送。

在主專案執行 `node tools/course-batch.cjs status all` 查驗收進度。進行中的批次在原工作副本登記，已整併的批次從私有封存查回原版證據。

## 目標

- 產品：讓使用者在瀏覽器閱讀高中數學、物理、化學、生物、地球科學與學測英文教材，加入段落註解和引導問題，並保存作答。
- 現階段：維護現有教材閱讀與註記網站；下一個產品改進目標待 user 指定。
- 只有 user 能驗收。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 教材與註記 | 本機整合版目錄有 208 篇教材（含學測英文 15 篇和各自的練習 15 頁、學測混合題 9 頁、學測國文 23 篇）（規格不固定篇數與科目）；Reader 依實際載入教材數量顯示篇數。學生介面不提供匯入。可對段落加入註記並作答；註記與作答自動存在瀏覽器（保存失敗時教材底部提醒），重開網站回到上次的教材與位置；可下載含兩者的 JSON 備份。 |
| 發布 | `docs/project-rules.md`〈發布〉說明 GitHub Pages 使用 `main` 分支根目錄。這是發布設定說明，不代表已授權推送 `main`。 |

公開契約與驗收條件在 `docs/spec.md`。

## 下一步

- **講義完成的定義**：`node tools/finish-lesson.cjs` 全過（`passed` 等於 `lessons`）。它拿原頁擷取和實際畫面逐項比對文字、題目、答案、表格、圖、互動模型與前導題；批次的 `verify` 只認這份通過紀錄。沒過就修到過，不先宣稱完成。改過任何教材、元件或 Reader 後都要重跑。
- 2026-12-24 全部 146 篇通過；之前的逐篇驗收全部失效，等 user 驗收公開版。
- 學測英文：15 篇和各自的練習已改寫成可以查的教材，等 user 驗收公開版。閱讀日程在 `english-lessons/plan.md`，英文考 2027 年 1 月 23 日。
- 學測混合題（自然第貳部分）：四篇方法、四回練習、115 年整份計時共 9 頁都已上線。常考的八個必修章節後面也接了示範（`exam-notes.js`）。新頁還沒有 `finish-lesson` 的通過紀錄，要在有 Chrome 的電腦補跑。自然考 2027 年 1 月 22 日。
- 學測國文：國綜第 2、5、12、14、16、20、22～28 單元與國寫 6 單元已寫好，除第 23 單元外都等 user 驗收；第 2、12、16、22 單元的事實還沒依 `docs/sources.md` 逐項查證。接著的順序看 `chinese-lessons/guide.md`。社會等 user 提供資源。
- 高三選修數學甲 I 與學測自然科（化學 10、生物 8、地球科學 10、物理 9 篇）的批次：由 `status` 查待登記的逐篇驗證，依批次流程核對證據後交付 user 驗收。數學歸納法手冊目標待後續單元核對。化學、生物與地球科學的原版批次紀錄封存在 `.course-batch/worktree-archive/`，不含之後的修正；物理的沒有封存。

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
| `DESIGN.md` | 人、agent | 涉及 UI、UX、樣式、版面或視覺元件時先讀，優先複用現有 Design Tokens 與 UI Components。和 `AGENTS.md` 一樣只由 user 要求時改；各功能的 UI 方案放 `docs/plans/` |
| `docs/uiux-exploration.md`、`docs/uiux-resources.md` | agent | 前者只在 user 指定 UI 上限探索任務時讀；後者在需要外部 UI/UX 依據時查相關列 |
| `docs/fixed-issues.md` | 人、agent | 修好一個問題或補上防退化檢查時登記 |
| `archive/` | 人、agent | 查歷史時才讀；內容一律過期 |
| `DECISIONS.md` | 人、agent | 對某個決定有疑問時 |
| `ROADMAP.md`、`ROADMAP/` | 人、agent | 選工作時 |
| `QUESTIONS.md` | 人、agent | 有待決問題時 |
| `docs/spec.md`、`docs/plans/` | 人、agent | 動到公開契約或接手跨輪計畫時 |
| `docs/procedures/` | agent | `AGENTS.md`〈程序〉的觸發條件成立時 |
| `english-lessons/` | agent | 寫或改學測英文教材時：先讀 `writing-guide.md`，順序看 `plan.md`，考試規則與研究依據看 `sources.md`，原稿是 `lesson-*.md`，用 `tools/build-english-lessons.cjs` 產生網站教材 |
| `docs/sources.md` | agent | 寫、改或審教材裡的事實時：學測範圍與各種資訊的來源 |
| `chinese-lessons/` | agent | 寫或改學測國文時：先讀 `guide.md`（範圍、順序、語氣、題目格式），用 `tools/build-chinese-lessons.cjs` 產生網站教材 |
| `mixed-lessons/` | agent | 寫或改學測混合題時：先讀 `guide.md`，用 `tools/build-mixed-lessons.cjs` 產生網站教材 |
| `docs/project-rules.md` | agent | 建檔、建目錄、搬檔或改忽略規則前讀「檔案歸位」，重測用 `tools/repo-cleanup.test.ps1` |
| `docs/project-rules.md`、`docs/testing.md`、`docs/cold-review.md` | agent | 要跑驗證、審查或委派時 |

## 測試

依 `docs/project-rules.md` 的「驗證指令」執行。
