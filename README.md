# claude-mods-copy-path｜本對話產生之檔案總覽面板

Claude mods 系列（個人製作，非 Anthropic 官方）。Claude Code mod：把 Claude 在這個對話產生或修改的檔案列在旁邊面板，一鍵複製路徑、開啟、在 Finder 顯示。

> 下面的圖是用示範資料畫的**示意圖**，不是實機截圖，實際外觀依你的版本而異。

## 1. 檔案自動列出來
![面板總覽](docs/01-overview.png)

Write／Edit／傳給你的檔案，以及用指令寫出的檔案都會記下來。最新的在最上面，改名、搬移、刪除會跟著更新，對話重開清單還在。

## 2. 一鍵複製、搜尋、篩選
![複製與搜尋](docs/02-search-copy.png)

- 「複製路徑」按下後變成「✓ 已複製」
- 5 個以上出現搜尋框
- 依類型篩選；程式檔預設收起
- 指令：`/files` 開面板、`/copy-path` 複製最新一個

## 安裝
需求：macOS、支援 mod 的 Claude Code（在 2.1.354 驗證）。

```bash
git clone https://github.com/vbcapp/claude-mods-copy-path ~/.claude/mods/copy-path
```

```bash
claude --plugin-dir ~/.claude/mods/copy-path
```

想每次都載入，把資料夾完整路徑加進環境變數 `CLAUDE_CODE_PLUGIN_DIRS`。

## 限制
- 只支援 macOS（`pbcopy`、`open`、`/bin/sh`）。
- 指令寫出的檔案靠修改時間推測，可能多列或漏列。
- 會讀本機的對話紀錄（只取第一則訊息的編號）當存檔鍵；清單存在本機，不對外傳送。

## 測試
```bash
claude plugin test .
```

授權：MIT
