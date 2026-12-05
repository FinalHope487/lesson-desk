# 疑難排解

## 模型要開啟本機網頁

預覽時，使用環境允許的 HTTP(S) 入口。若環境允許啟動本機預覽，只將準備公開的網頁產物提供給 loopback。正式離線驗收使用[專案稽核指令](project-rules.md#驗證指令)，由稽核腳本驗證離線入口。

若獨立工作副本出現 `Cannot find module 'playwright'`，先確認其他工作副本是否已有 Playwright。將 `PLAYWRIGHT_MODULE` 指向已安裝的套件目錄，並將 `CHROME_PATH` 指向已安裝的 Chrome／Chromium 執行檔，再從待驗收的副本重跑稽核。
