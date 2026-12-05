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
| 教材與註記 | 本機整合版目錄有 146 篇教材（規格不固定篇數與科目）；Reader 依實際載入教材數量顯示篇數。學生介面不提供匯入（規格修改待 user 套用，見 `QUESTIONS.md` Q5）。可加入註記／引導問題並作答；註記與作答自動存在瀏覽器（保存失敗時教材底部提醒），重開網站回到上次的教材與位置；可下載含兩者的 JSON 備份。 |
| 發布 | README 說明 GitHub Pages 使用 `main` 分支根目錄。這是發布設定說明，不代表已授權推送 `main`。 |

公開契約與驗收條件在 `docs/spec.md`。

## 下一步

- 高三選修數學甲 I：正式目錄、manifest、教材檔均為 109 篇且缺少 0 篇。離線和公開站的全站報告已按各自交付版本收錄。續做時由 `status` 查待登記的逐篇驗證，依批次流程核對證據後交付 user 驗收。數學歸納法手冊目標待後續單元核對。

- 學測自然科：主專案已收錄必修化學 10 篇、必修生物 8 篇、地球科學 10 篇及必修物理 9 篇（物理只併教材資料）。化學、生物與地球科學的批次紀錄封存在 `.course-batch/worktree-archive/`。化學的正文消失、圖片路徑與三題缺圖已修，全站離線稽核剩 2 筆章末元件殘留（見 `ROADMAP.md`）；逐篇與公開版驗收仍待完成。修正前的批次封存不含這些改動。2026-12-05 冷審查四次，阻擋項都已修；第四次的修正與目錄的「高中自然」分組未再審查，user 決定直接推 `main`。單篇版本算法已改，改動前的逐篇驗收版本失效。2026-12-05 全部篇目的正文開頭與用語再改過，逐篇驗收版本一併失效。`science/gsat-physics` 分支已刪（原指向 `b1cf5f8`）；物理與化學的工作副本資料夾已由使用者移除，物理的原版批次紀錄沒有封存。能量篇 SVG 顯示成原始碼與牛頓定律篇手機版超寬已修，靜態檢查與瀏覽器稽核各加一項把關。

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
| `DECISIONS.md` | 人、agent | 對某個決定有疑問時 |
| `ROADMAP.md`、`ROADMAP/` | 人、agent | 選工作時 |
| `QUESTIONS.md` | 人、agent | 有待決問題時 |
| `docs/spec.md`、`docs/plans/` | 人、agent | 動到公開契約或接手跨輪計畫時 |
| `docs/procedures/` | agent | `AGENTS.md`〈程序〉的觸發條件成立時 |
| `docs/project-rules.md`、`docs/testing.md`、`docs/cold-review.md` | agent | 要跑驗證、審查或委派時 |

## 測試

依 `docs/project-rules.md` 的「驗證指令」執行。
