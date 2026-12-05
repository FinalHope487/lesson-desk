# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

總是使用內建問答工具問，不要用純文字；沒有這類工具時才把題寫在本檔，並在回報端上來。

寫法與結案規則見 `docs/procedures/questions.md`。

---

## Q1 · 要不要把 `docs/spec.proposed.md` 套用成 `docs/spec.md`？

**為什麼有這題**：側欄方案從 `DESIGN.md` 搬到 `docs/plans/reader-sidebar.md`，`DESIGN.md` 改成和 calculus 同步的通用介面規範。`docs/spec.md:25` 仍寫「側欄寬度、文字溢出、焦點與捲動等互動驗收，依 DESIGN.md 的手動瀏覽器檢查項目執行」，現在的 `DESIGN.md` 已沒有這些檢查項目。`docs/spec.proposed.md` 把這行改成指向 `docs/plans/reader-sidebar.md`；同檔另有先前未套用的兩處改動：最終目標寫明「高中數學、物理、化學、生物與地球科學」，範圍加「教材目錄依課程資料庫自動載入，目前不固定教材總數」。規格只由 user 修改。
**沒答會怎樣**：側欄驗收的依據指向錯的檔；新的 UI 工作仍以 `docs/plans/reader-sidebar.md` 為側欄驗收清單。
