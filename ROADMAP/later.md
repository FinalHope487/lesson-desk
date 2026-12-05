# Roadmap：later

狀態標為 `[later]` 的待辦項目。格式、標籤與規則見 [`ROADMAP.md`](../ROADMAP.md)；狀態改了就把條目搬到對應的檔。

---

<!-- 條目照 ROADMAP.md 開頭的格式。做完的直接刪掉，不留「已完成」條目。 -->

### [later] 網站現況和 `DESIGN.md` 預設風格 v1 有四處不一致，要決定改網站還是改風格
**具體細節**：2026-12-05 審查時對照 `reader.css`：內文與標題用襯線字（`reader.css:26` 的 `--serif`），規範要全站 Geist，但 Geist 沒有中文字形；封面用漸層加格線裝飾（`reader.css:94-96`），規範不用漸層；規範固定 #181818／#6A6A6A 兩色，網站有深色主題；規範要用 Reicon 圖示，加進來是新增相依。圓角 6–7px 也低於規範的 8px 下限。兩層版 `DESIGN.md` 已套用；等 user 指定上限探索任務時一併處理。
**怎麼做**：在上限探索任務裡，照 `docs/uiux-exploration.md` 第 7 節逐項判斷：改網站去符合風格，或把風格條目寫進新的 `DESIGN.proposed.md`。
**會改變什麼**：`reader.css` 的字體、色彩、封面與圓角，或 `DESIGN.md` 第 2 節的條目。
**做後回退代價**：改網站的部分 `git revert` 對應 commit；改規範的部分要 user 再套一次舊版 `DESIGN.md`。讀者註記與作答資料不受影響。
