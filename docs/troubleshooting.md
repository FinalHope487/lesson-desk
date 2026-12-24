# 疑難排解

## Node 程式無聲結束、代碼 127（2026-12-24）

Windows 上 Node 24 的 `fs.cpSync` 遇到含中文的路徑會讓整個程序崩潰，沒有任何錯誤訊息。本專案資料夾是中文名，改用 `fs.readdirSync` 加 `fs.copyFileSync` 逐檔複製。

## 模型要開啟本機網頁

預覽時，使用環境允許的 HTTP(S) 入口。若環境允許啟動本機預覽，只將準備公開的網頁產物提供給 loopback。正式離線驗收使用[專案稽核指令](project-rules.md#驗證指令)，由稽核腳本驗證離線入口。

若獨立工作副本出現 `Cannot find module 'playwright'`，先確認其他工作副本是否已有 Playwright。將 `PLAYWRIGHT_MODULE` 指向已安裝的套件目錄，並將 `CHROME_PATH` 指向已安裝的 Chrome／Chromium 執行檔，再從待驗收的副本重跑稽核。
