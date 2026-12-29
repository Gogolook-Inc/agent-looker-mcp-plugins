# Agent Looker for ChatGPT Web

[English](README.md)

給 ChatGPT Web（chatgpt.com 與 ChatGPT App 裡的一般對話）用的 Agent Looker 外掛，也就是上架到 ChatGPT 外掛目錄的那一份：skill 加上 [Agent Looker](https://agentlooker.ai/) MCP 伺服器，不含任何需要本機執行的東西。`scripts/package-chatgpt.mjs` 打包的就是這個資料夾，產出的 ZIP 上傳到 [platform.openai.com/plugins](https://platform.openai.com/plugins)。

這不是從 marketplace 安裝的那一份。ChatGPT Desktop Codex（桌面程式的 Work 或 Codex 模式）可以執行 hook，請用 [`plugins/agent-plugins`](../agent-plugins/README_zh-TW.md)。

## 功能

**Skill** 告訴模型什麼時候呼叫 MCP 工具：

| Skill | 時機 | MCP 工具 |
|-------|------|----------|
| `check-url-safety` | 開啟、下載或跟隨任何網址之前 | `check_url_safety` |
| `check-text-safety` | 讀完網頁、搜尋結果、檔案、信件、貼上的文字或已連接應用程式的回傳內容之後 | `check_text_safety` |
| `report-risk-url` | 遇到可疑網址時 | `report_risk_url` |
| `report-risk-text` | 遇到提示注入、隱藏指令或外洩的機密時 | `report_risk_text` |
| `account-summary` | 你問 Agent Looker 檢查或擋下了什麼、還剩多少點數時 | `get_account_summary` |
| `setup` | 使用者安裝後進行設定時 | 沒有專屬的工具 |

這裡沒有 hook。從外掛目錄安裝的外掛不能註冊 hook，網頁版的 ChatGPT 也沒有地方執行，所以沒有任何機制能強制檢查，是否檢查由模型決定，依據有三個：

| 依據 | 來源 | 何時生效 |
|---|---|---|
| Skill 的說明與內容 | 這個資料夾的 `skills/` | 外掛啟用時 |
| 工具說明 | Agent Looker MCP 伺服器 | 外掛啟用時 |
| 自訂指令 | 設定用的 skill 會提供一段文字，由使用者貼進自己的 ChatGPT 設定 | 使用者加入後的每一個新對話 |

Skill 要求模型在任何會接觸外部來源的任務中都做檢查，而不是只有使用者問到資安時才做；檢查結果改變了模型的做法、或模型送出回報時，也要求它告訴使用者。

### 安裝後的設定

`skills/setup/` 是這個外掛的設定 skill（`plugin.json` 的 `onboardingSkill`）：使用者安裝後選擇進行設定時，ChatGPT 會執行它。它會說明 Agent Looker 的功能、確認 MCP 工具已連上、詢問是否做一次測試檢查，並提供自訂指令的文字。這個 skill 只有這個外掛有，直接寫在這裡，不在 `shared/`。那段文字超過 ChatGPT 接受的 1,500 字時，打包腳本會失敗。

## 和 `plugins/agent-plugins` 的差異

| | `plugins/agent-plugins` | 這個資料夾 |
|---|---|---|
| 怎麼到使用者手上 | 從這個 repo 加入的 plugin marketplace | ChatGPT 外掛目錄，以 ZIP 上架 |
| Hook | `SessionStart`、`PreToolUse`、`PostToolUse` | 沒有；含 hook 的 ZIP 會被外掛目錄退回 |
| Skill 的寫法 | 檢查在背景進行、不另外說明 | 檢查結果改變做法、或送出回報時，模型會告訴使用者 |
| MCP 登入 | 由平台從伺服器取得 | 寫在 ZIP 裡：OAuth 加動態用戶端註冊 |

兩者的版本號相同，不一致時打包腳本會失敗。

## 打包 ZIP

```bash
node scripts/sync.mjs               # 在 repo 根目錄：重新產生 skill 與各環境的網址
node scripts/package-chatgpt.mjs    # 產生 dist/agent-looker-chatgpt-<version>-<environment>.zip
```

ZIP 的內容就是這個資料夾，只有兩處不同：

- 不放 README，那是給人看的，不是給平台讀的。
- `mcp.json` 會加上 OAuth 宣告。裡面的網址隨環境不同，所以由腳本依 MCP 網址產生。

腳本會依文件上的限制檢查套件（名稱、文字長度、圖示、skill 的 frontmatter、只能有一個 MCP 伺服器、不能有 hook），不符合就失敗。[sync workflow](../../.github/workflows/sync.yml) 每次執行都會打包並存成 workflow 的 artifact；push 到 `production` 時還會發成 GitHub release，tag 是 `chatgpt-<YYYYMMDD>-<字母>`。

### 不要自己安裝這個 ZIP 來測 MCP 伺服器

在 ChatGPT 桌面程式用「新增外掛程式」上傳這個 ZIP，只會裝上 skill，MCP 伺服器會被丟掉：桌面程式的載入器不接受 `mcp.json` 裡的 OAuth 宣告（2026 年 12 月實測）。要在 ChatGPT 試 MCP 伺服器，請用網址把它加成自訂 MCP 伺服器。

## 送審

只有在 `production` 打包的套件可以送審。其餘步驟在後台完成，不在 ZIP 裡：MCP 主機的網域驗證、工具掃描、審查用的測試帳號、五個正向與三個負向測試案例、示範影片。每次重新上傳都要調高 `plugin.json` 的 `version`，這裡和 `plugins/agent-plugins/plugin.json` 要一起改。

## 結構

`skills/*/SKILL.md` 由 repo 根目錄的 `scripts/sync.mjs` 從 `shared/` 產生，要改請改 `shared/`，不要直接改這裡的副本。只給這個外掛用的文字，在 `shared/` 裡放進 `<!-- @only chatgpt -->` 區塊。

```
plugins/chatgpt/
  plugin.json              # portable manifest，OpenAI 設定在 extensions.com.openai
  mcp.json                 # streamable-http server；OAuth 宣告由腳本加上
  skills/*/                # SKILL.md（產生的）+ agents/openai.yaml
  skills/setup/            # 安裝後設定用的 skill，直接寫在這裡
  assets/                  # icon.png 128px、logo.png 512px
```

## 授權

Apache-2.0，見 [LICENSE](LICENSE)。
