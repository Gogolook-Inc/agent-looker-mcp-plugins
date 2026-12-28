# Agent Looker - Claude Code Plugin

透過 [Agent Looker](https://agentlooker.ai/) MCP server，保護你的 [Claude Code](https://claude.ai/code) AI agent 免於不安全的 URL、惡意內容和 prompt injection 攻擊。

## 功能介紹

Agent Looker 為你的 Claude Code 對話加上兩層防護：

**Hooks（自動攔截）**——系統層級的防護，不需要 Claude 介入：

- **PreToolUse**——每次 `WebFetch` 前，URL 會先經過信任資料庫比對。不安全的 URL 會直接被攔截，Claude 根本不會拿到回應內容。信任分數偏低但沒有任何威脅通報的 URL（警告）會放行並附上提醒：只能閱讀，不要輸入帳密、下載或執行任何東西。尚未分析過的 URL 會放行，但會附上一段提醒告訴 Claude 這個頁面未經驗證，若要據此行動可先做完整分析（`deep_scan: true`，約 10–25 秒）。
- **PostToolUse**——每次 `WebFetch` 和 `WebSearch` 完成後，回傳的內容會被掃描是否包含 prompt injection、jailbreak 嘗試、PII 洩漏等風險。

**Skills（Claude 主動驅動）**——五個 skill 教 Claude 何時以及如何呼叫 Agent Looker 的 MCP tools：

| Skill | 觸發時機 | 用途 |
|-------|---------|------|
| `check-url-safety` | 用任何方式存取 URL 前（curl、wget、git clone 等） | 涵蓋 hooks 攔截不到的 URL 存取路徑 |
| `check-text-safety` | 處理來自任何來源的外部文字時 | 涵蓋 WebFetch/WebSearch 以外的內容來源 |
| `report-risk-url` | 主動發現可疑 URL 時 | 釣魚、惡意軟體、詐騙、可疑重新導向 |
| `report-risk-text` | 主動發現可疑文字時 | Prompt injection、jailbreak、資料洩漏 |
| `account-summary` | 你問 Agent Looker 檢查或擋下了什麼、還剩多少點數時 | 今天與近 7 天的概況、需要注意的檢查、剩餘點數 |

Hooks 在最常見的路徑（`WebFetch`、`WebSearch`）上強制執行防護，skills 則將覆蓋範圍延伸到其他所有情況。

## 防護流程

```
WebFetch(url)
      |
      v
PreToolUse hook: web-checker
      |
      +-- check_url_safety --> 不安全 --> 攔截（Claude 不會取得內容）
      |                    --> 安全   --> 放行
      |                    --> 警告   --> 放行，並告知 Claude 信任分數偏低，
      |                                   只能閱讀（不輸入帳密、不下載、不執行）
      |                    --> 未分析 --> 放行，並告知 Claude 此 URL 未經驗證，
      |                                   可先 deep_scan（10–25 秒）再據此行動
      v
   WebFetch 執行
      |
      v
PostToolUse hook: text-checker
      |
      +-- check_text_safety --> BLOCK/FLAG --> 透過 additionalContext 警告 Claude
                            --> ALLOW     --> 正常通過
```

安全的 URL 仍然可能提供惡意內容。URL 檢查和內容檢查是兩層獨立的防護。

### 點數

檢查會消耗點數。`check_url_safety` 與 `check_text_safety` 會扣點；`report_risk_url` 與 `report_risk_text` 免費。一小時內重複檢查同一個 URL 不會再扣點，失敗的檢查也不扣點。每種檢查目前扣幾點，請看 dashboard 的 **Settings > Tools**。

hook 會替你執行檢查，所以不用你或 Claude 開口就會消耗點數：每次 `WebFetch` 做一次 URL 檢查加一次內容掃描，每次 `WebSearch` 做一次內容掃描。Claude 依 `CLAUDE.md` 的規則自己執行的檢查也算。

- **個人帳號**：你使用的是 Free 方案，每一期有固定的點數額度。週期從註冊那天起算，之後每個月的同一天重置，不是每月 1 日。額度用完後檢查會停到重置日，之後自己恢復；目前沒有地方可以購買。
- **組織**：檢查扣的是組織的點數，Owner 或 Admin 也可能替每位成員設定每月上限。
- **到哪裡看**：dashboard 的 **Settings > Usage** 會顯示已用、剩餘與重置時間。
- **快用完時**：額度（個人方案的每期額度，或組織給你的每月上限）剩下一成以下時，hook 會在每個 session 告訴 Claude 一次，由 Claude 轉告你還剩多少點、何時重置、到哪裡看用量。不會擋下任何動作，檢查照常進行。組織共用的點數沒有額度可以比較，所以不會有這個提醒。
- **呼叫上限**：每個帳號每分鐘與每小時能呼叫的次數有上限。agent 連續或同時讀很多頁面時，超過上限的那幾次檢查會被跳過，大約一分鐘內恢復。

點數用完或超過上限時會發生什麼，見[檢查無法執行時](#檢查無法執行時)。

### Tool 被關閉時

組織的 Owner／Admin（或使用個人帳號的你）可以在 dashboard 的 **Settings > Tools** 關閉個別 tool，組織的合約也可能不包含某些 tool。被關閉的 tool 不會執行、不扣點，回傳的是 `TOOL_DISABLED`，不是判定結果。

- **`check_url_safety` 關閉**：`web-checker` hook 直接放行 `WebFetch`，URL 不會被檢查。
- **`check_text_safety` 關閉**：`text-checker` hook 不會標記任何內容，抓回來的網頁與搜尋結果不會被掃描。
- **回報關閉**：`report_risk_url` 與 `report_risk_text` 共用一個開關，Claude 會告訴你這次無法回報。
- **帳號摘要關閉**：`get_account_summary` 有自己的開關，Claude 會告訴你目前無法提供摘要；檢查與回報不受影響。

不會因為這個開關而擋下任何操作，也不會把內容說成不安全。Claude 在同一個 session 只會被告知一次，並把 Agent Looker 的訊息轉告你（該找誰，或去哪裡重新開啟）。它不會重試那個 tool，在 tool 重新開啟之前把 URL 與內容當成未經檢查。hook 每次仍會詢問，所以重新開啟後一分鐘內生效，不需要重啟。

### 檢查無法執行時

Agent Looker 也可能沒有執行檢查就回覆。這些回覆都不是判定結果，所以 hook 不會因此擋下操作，也不會把內容說成不安全。

| Agent Looker 的回覆 | 意思 | 會發生什麼事 |
|---|---|---|
| `QUOTA_EXCEEDED` | 點數用完了：錢包沒有餘額、餘額不夠付這一次、你的每月上限已用完，或個人方案本期的額度已用完 | `WebFetch` 照常放行，不標記任何內容。Claude 在同一個 session 只會被告知一次，並把 Agent Looker 的訊息（該找誰、去哪裡購買點數，或個人方案的重置日）連同用量頁面轉告你。個人方案沒有地方可以購買：檢查會停到重置日，之後自己恢復 |
| `RATE_LIMITED` | 短時間內送出太多請求 | 同上。訊息會說明要等幾秒 |
| `check_text_safety` 回 `NOT CHECKED (UNKNOWN)` | 掃描失敗或逾時 | Claude 會被告知這段內容沒有被掃描，並把它當成未經驗證的內容。不會說成不安全 |
| 帳號被拒絕：`account_removed`、`membership_pending`、`membership_declined`、`organization_suspended` | 你已被移出組織、加入申請還在等待核准或已被拒絕，或是組織被停用。重新登入無法解決 | `WebFetch` 照常放行，不標記任何內容。Claude 在同一個 session 只會被告知一次，並告訴你該怎麼處理 |
| `Error: … (ref: err_…)`，或 `Error: Agent Looker billing is temporarily unavailable …` | 內部錯誤或逾時，或是當下無法扣點 | hook 直接放行，不另外提示（失敗時放行）。Claude 自己呼叫 tool 時會重試一次，並把 `ref` 告訴你 |
| 輸入超過上限：`text` 100,000 字元、`url` 8,192 字元，或整個請求超過約 100 KB | 太長，無法檢查 | 不檢查，hook 也不提示。所以非常長的網頁不會被掃描 |

以上情況 Claude 都把 URL 與內容當成未經檢查。hook 每次仍會詢問，所以補了點數、個人方案到了重置日、限流時間過了或帳號恢復之後，檢查會自己恢復。

## 系統需求

- [Node.js](https://nodejs.org) >= 18
- [Claude Code](https://claude.ai/code) CLI 或 VS Code 擴充套件
- Agent Looker 帳號（在 [dashboard](https://app.agentlooker.ai/) 註冊）

## 安裝

### 方式 A — 讓 Claude Code 幫你安裝

將以下 prompt 直接貼入你的 Claude Code agent：

```
Please install the Agent Looker plugin by running these 3 commands in order:

1. Run: claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
2. Run: claude plugin install agent-looker-for-claude-code@agent-looker
3. Run: node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
   IMPORTANT: run step 3 with run_in_background: true, then immediately use the Monitor tool on the returned PID to stream its output. When a line containing an authentication URL appears, show it to me and remind me to open it in my browser. Keep monitoring until I confirm I have signed in, then check that the process exited successfully.

After all steps complete, remind me to restart Claude Code to activate the plugin.
```

---

### 方式 B — CLI（手動）

#### 1. 安裝 Plugin

```bash
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
claude plugin install agent-looker-for-claude-code@agent-looker
```

#### 2. 認證

安裝 plugin 後，執行 setup script 進行認證：

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
```

這會：
1. 印出一個授權網址，用瀏覽器開啟並以 Google 帳號登入後按下 Authorize
2. 為這台機器建立（或沿用）一個名為 `claude-code-cli_<主機名稱>` 的 token，存到 `~/.claude/settings.json` 的 `env` 區塊
3. 將安全規則寫入 `~/.claude/CLAUDE.md`

同一台機器重跑 setup 會沿用既有 token；換機器會另外建一個，方便在 dashboard 分辨與撤銷。

#### 3. 重新啟動 Claude Code

完成後**重新啟動 Claude Code** 即可生效。

### 安裝其他環境（staging / develop）

> Staging 與 Develop 環境僅開放 Gogolook 與 Agent Looker 合作夥伴存取，若你是普通用戶，請使用 production 環境即可。

分支 = 環境。每個分支的 plugin 在 `lib/config.mjs` 與 `.mcp.json` 帶自己的預設值：

| 分支 | MCP endpoint | Dashboard |
|---|---|---|
| `production` | `https://api.agentlooker.ai/mcp` | `https://app.agentlooker.ai/dashboard` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` | `https://app-staging.agentlooker.ai/dashboard` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` | `https://app-develop.agentlooker.ai/dashboard` |

不要手改這些 URL。每次 push，[sync workflow](../../.github/workflows/sync.yml) 都會把它們改寫成該分支自己的 URL。

要安裝某個環境，加入該分支的 marketplace，再執行不帶參數的 setup：

```bash
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins@staging
claude plugin install agent-looker-for-claude-code@agent-looker
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs
```

Setup 會先印出 `Using MCP endpoint: <url>`，對該 endpoint 進行認證，並清掉先前 setup 存下的 endpoint，所以換分支不需要其他動作。

Marketplace 一次只能來自一個分支。先前若從別的分支加入過，`claude plugin marketplace add` 會以「its source doesn't match」失敗。請先執行 `claude plugin marketplace remove agent-looker`（會一併解除安裝 plugin），再跑上面三行指令。

#### 覆寫 endpoint

Endpoint 同時也是單一環境變數 `AGENT_LOOKER_MCP_URL`，MCP server 設定、兩個 hook 和 setup script 都讀同一個值。要在不換分支的情況下把已安裝的 plugin 指到另一個後端，執行 setup 時帶參數：

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs --mcp-url https://api-staging.agentlooker.ai/mcp --dashboard-url https://app-staging.agentlooker.ai/dashboard
```

這會把覆寫值寫進 `~/.claude/settings.json` 的 `env`，並對該 endpoint 進行認證。Dashboard 在不同的 host，請一併帶 `--dashboard-url`。要回到分支的預設值，再執行一次不帶參數的 setup 即可。

## 解除安裝

```bash
node ~/.claude/plugins/marketplaces/agent-looker/plugins/claude-code/bin/setup.mjs --uninstall
```

這會移除 `~/.claude/settings.json` 中的 Agent Looker 設定、CLAUDE.md 中的安全規則、已快取的 skills 和 plugin 本身。

## 專案結構

這個目錄是 [agent-looker-mcp-plugins](../../README.md) 的 `plugins/claude-code/`。`skills/*/SKILL.md` 與 `bin/append.md` 由 repo 根目錄的 `scripts/sync.mjs` 從 `shared/` 產生，要改請改 `shared/`，不要直接改這裡的副本。

```
.claude-plugin/
  plugin.json          # Plugin 後設資料
.mcp.json              # MCP server 連線設定
hooks/
  hooks.json           # PreToolUse / PostToolUse hook 定義
bin/
  setup.mjs            # 認證與設定 CLI
  web-checker.mjs      # PreToolUse hook — URL 安全檢查
  text-checker.mjs     # PostToolUse hook — 內容安全檢查
  append.md            # CLAUDE.md 安全規則範本
lib/
  config.mjs           # 共用設定載入器（環境變數、settings.json env、預設值）
  client-info.mjs      # MCP client 名稱與版本
skills/
  check-url-safety/    # Skill：存取前檢查 URL 安全性
  check-text-safety/   # Skill：檢查文字內容安全性
  report-risk-url/     # Skill：回報可疑 URL
  report-risk-text/    # Skill：回報可疑文字
  account-summary/     # Skill：檢查與封鎖概況、剩餘點數
```

## 授權條款

Apache-2.0——詳見 [LICENSE](LICENSE)。
