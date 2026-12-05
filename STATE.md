# 現況

最後更新：2026-12-05。只記目前生效的事；理由與沿革看 Git 與 `DECISIONS.md`。上限 6 KiB。

啟動、換 session 或 compact 後，若根目錄有 `.course-batch/`，先跑 `node tools/course-batch.cjs status`，依 `workflow` 的步驟、缺證據及下一步接手。新增或續做講義必讀 `docs/course-batch.md`。查狀態不授權送出訊息。紀錄缺失或損壞時停手，不憑摘要重送。

在主專案執行 `node tools/course-batch.cjs status all` 查驗收進度。進行中的批次在原工作副本登記，已整併的批次從私有封存查回原版證據。

## 目標

- 產品：讓使用者在瀏覽器閱讀高中數學、物理、化學、生物與地球科學教材，加入段落註解和引導問題，並保存作答。
- 現階段：維護現有教材閱讀與註記網站；下一個產品改進目標待 user 指定。
- 只有 user 能驗收。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 教材與註記 | 本機整合版目錄有 137 篇教材（規格不固定篇數與科目）；Reader 依實際載入教材數量顯示篇數。可匯入 JSON、Markdown 或純文字，加入註記／引導問題，並匯出含註記的 JSON。匯入檔在瀏覽器處理。 |
| 發布 | README 說明 GitHub Pages 使用 `main` 分支根目錄。這是發布設定說明，不代表已授權推送 `main`。 |

公開契約與驗收條件在 `docs/spec.md`。

## 下一步

- 高三選修數學甲 I：正式目錄、manifest、教材檔均為 109 篇且缺少 0 篇。離線和公開站的全站報告已按各自交付版本收錄。續做時由 `status` 查待登記的逐篇驗證，依批次流程核對證據後交付 user 驗收。數學歸納法手冊目標待後續單元核對。

- 學測自然科：主專案已收錄必修化學 10 篇、必修生物 8 篇及地球科學 10 篇。各批次驗收紀錄保存在 `.course-batch/worktree-archive/`。化學的正文消失、圖片路徑與三題缺圖已修，全站離線稽核剩 2 筆章末元件殘留（見 `ROADMAP.md`）；逐篇與公開版驗收仍待完成。修正前的批次封存不含這些改動。`main` 未推送的 commit 於 2026-12-05 冷審查四次（上限三次加 user 追加一次），前三次的阻擋項已修，第四次仍有 4 項待 user 決定，未解決前不推 `main`：單篇版本不含入口 HTML；匯入的首次 `browser` 紀錄可缺 `lessonVersion`；建置證據不比對 `leadIns`；私有講義文件的科目分類與 builder 不一致。第一、三項在 `origin/main` 已存在。必修物理仍在原工作副本處理。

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
