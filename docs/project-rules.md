<!--
本專案專屬規則：規則檔的通用規則在本專案代入的值。
放：專案目錄、各層驗證指令、真依賴與替身、開發服務埠、專案專屬工具的執行方式、外部審查／委派工具與授權（選填：核准的工具、操作與上限、push `main` 是否放行）。
不放：通用規則（寫規則檔）、測試數字（寫 commit message）、決策（寫 DECISIONS.md）、公開契約與驗收（寫 docs/spec.md）、專案現況（寫 STATE.md）。
授權類內容（push `main` 放行、外部工具、額度上限）只在 user 明示後寫入，agent 不自行偵測或從舊檔搬入。
與規則檔衝突時以規則檔為準，並修正這份。
-->

# 專案規則

## 專案目錄

- 專案根目錄同時是靜態網站根目錄；入口為 `index.html`，前端程式與教材資料分布在根目錄及 `course-content/`。
- repo 不使用 `package.json` scripts；`package.json` 目前列出 Playwright `^1.65.1` 為開發相依。

## 驗證指令

- 公開批次結案證據：在有批次進度的工作副本執行 `node audit-course-browser.js --local --batch-evidence` 與 `node audit-course-browser.js --online --batch-evidence`。報告寫入 `.course-batch/releases/<完整交付版本>/`，`status`、`deliver` 和 `finish` 共用此路徑。一般稽核仍寫 `reports/`。
- 正式教材靜態檢查：`node tools/course-quality.cjs`。用 `--lesson=對話ID` 選篇，可重複指定。型錄與 Git 發布檔清單一律全查。新增來源對帳時，用 `node tools/course-quality.cjs --stage 對話ID run` 檢查各項去向與候選版本。
- 渲染失敗文字偵測：`node tools/render-text-audit.cjs`（可加 `--lesson=對話ID`），報告在 `reports/course-render-text-audit.json`。改教材或渲染程式後跑。
- 數甲六篇 Chrome 驗收：`node --test tools/course-quality-browser.test.cjs`。測桌面及窄版、章末標題與題數、教學順序、互動操作。設定 `COURSE_SCREENSHOT_DIR` 可保存畫面。
- 指定教材瀏覽器稽核：`node audit-course-browser.js --lesson=6af8b3dc-5ad4-83ee-9a6c-e98105cb5cd8`。
- 全部教材本機發布版稽核：`node audit-course-browser.js`。
- 離線入口稽核：最終 `index.html` 定稿後執行 `node build-course-library.js --sync-local`，再跑 `node audit-course-browser.js --local`。若本機已有離線入口，一般本機稽核也會檢查兩個入口是否同步。
- 公開講義批次發布後，在交付版本的工作副本執行 `node audit-course-browser.js --online`。確認公開入口和實際載入的教材資產一致，並保留全站報告供批次結案。若部署未更新或稽核失敗，保留未驗證狀態，更新後重跑。
- 瀏覽器稽核使用 Playwright 與本機 Chrome／Chromium。若 Playwright 或瀏覽器不在預設路徑，使用 `PLAYWRIGHT_MODULE`、`CHROME_PATH` 指向現有安裝；不得為此自動安裝依賴。
- 稽核會寫入 `reports/` JSON。執行前後檢查 Git 狀態並檢閱報告差異；需要唯讀基線時在臨時副本執行。
- 靜態網站可直接開啟 `index.html`；目前未記載需常駐開發伺服器或固定埠。

## 專案工具

- 讀取程式碼區塊位置：`python tools/outline.py FILE [FILE...] [--min N]`，在 repo 根目錄執行。
- 修復損壞的教材元件時，凡能以跨篇共用的通用程式重現原頁元件，必須採用此方法，不得逐一手寫重建。若無法採用程式修復，須先向使用者說明原因並取得同意，才可手動修復。
- 修復載入對話的文字時，寫不出能修某一類型問題的腳本（每支腳本一次只修得了一種或非常少種類）就不寫腳本，直接手改文字。
- 補回原頁的靜態示意圖：`node tools/restore-original-figures.cjs .course-batch/original-pages`（先乾跑，加 `--write` 才寫入；需私有擷取檔）。寫入後更新 `index.html` 版本號。
- 嵌回原頁實驗、圖與檢核清單：`node tools/build-original-widgets.cjs <對話ID前8碼>...`（需私有的 `.course-batch/original-pages`；`6af8c796` 重建要加 `--no-quiz`；`--check` 只列出放得進去的元件、不寫檔）；元件索引與 `index.html` 的版本號由它一起更新。

## 發布

- README 說明 GitHub Pages 可由 `main` 分支根目錄發布；因此推送 `main` 可能公開更新網站，必須遵守通用規則取得明確授權。
- push main 已獲使用者長期同意，未推送commit不需詢問直接推

## 外部工具與委派

- 本檔沒有記錄持續有效的外部審查工具或委派授權；每次依通用規則判斷。

## 個人偏好

- 預設用中文回答使用者。
- 總是質疑 `AGENTS.md` 的內容。認為有更好的做事方法時，先照 `AGENTS.md` 做，事後回報理由及改進建議。
