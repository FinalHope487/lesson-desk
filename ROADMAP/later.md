# Roadmap：later

狀態標為 `[later]` 的待辦項目。格式、標籤與規則見 [`ROADMAP.md`](../ROADMAP.md)；狀態改了就把條目搬到對應的檔。

---

<!-- 條目照 ROADMAP.md 開頭的格式。做完的直接刪掉，不留「已完成」條目。 -->

### [later] 網站現況和 `DESIGN.md` 預設風格 v1 有四處不一致，要決定改網站還是改風格
**具體細節**：2026-12-05 審查時對照 `reader.css`：內文與標題用襯線字（`reader.css:26` 的 `--serif`），規範要全站 Geist，但 Geist 沒有中文字形；封面用漸層加格線裝飾（`reader.css:94-96`），規範不用漸層；規範固定 #181818／#6A6A6A 兩色，網站有深色主題；規範要用 Reicon 圖示，加進來是新增相依。圓角 6–7px 也低於規範的 8px 下限。兩層版 `DESIGN.md` 已套用；等 user 指定上限探索任務時一併處理。
**怎麼做**：在上限探索任務裡，照 `docs/uiux-exploration.md` 第 7 節逐項判斷：改網站去符合風格，或把風格條目寫進新的 `DESIGN.proposed.md`。
**會改變什麼**：`reader.css` 的字體、色彩、封面與圓角，或 `DESIGN.md` 第 2 節的條目。
**做後回退代價**：改網站的部分 `git revert` 對應 commit；改規範的部分要 user 再套一次舊版 `DESIGN.md`。讀者註記與作答資料不受影響。

### [later] 評估用 hook 提醒 Agent 完成講義收尾
**具體細節**：Luna 重測能擋住驗收失敗的教材，卻會漏掉公開推送後的交付登記，以及缺陷修復後的防退化紀錄。
**怎麼做**：若流程文件調整後仍反覆漏步，評估讓既有 hook 在講義交付或收尾時，依可查的批次狀態提示缺少的步驟，並用同一情境重測提醒是否有效。
**會改變什麼**：符合觸發條件時顯示收尾提示。批次登記及發布授權沿用既有流程。
**做後回退代價**：`git revert` 提醒功能的 commit。

### [later] 本機遺留物等 user 清除
**具體細節**：`.course-local/github-pages-release/`（22 MB，2026-11-26 的舊發布副本，只有 103 篇；2026-12-24 從根目錄搬入，內容雜湊相同）、`.course-local/before-migration/`、`.course-local/root-logs/`（舊除錯紀錄）都不再被程式使用。`archive/` 收了舊交接稿、舊匯出工具、舊備份與過期報告。Git 還登記著兩個工作副本：物理批次用的資料夾已不在；另一個在別的 session 的暫存目錄（`git worktree list` 可看位置）。
**怎麼做**：user 確認不需要後刪除；工作副本用 `git worktree prune` 清登記。
**會改變什麼**：只清本機磁碟；網站不受影響。
**做後回退代價**：`.course-local/` 沒有進 Git，刪了救不回；`archive/` 可從 Git 歷史取回。
