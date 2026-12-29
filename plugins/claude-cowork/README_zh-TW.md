# Agent Looker - Claude Cowork Plugin

透過 [Agent Looker](https://agentlooker.ai/) MCP server，保護你的 [Claude Cowork](https://claude.com/docs/cowork/guide/plugins) AI agent 免於不安全的 URL、惡意內容和 prompt injection 攻擊。

## 功能介紹

Agent Looker 為你的 Claude Cowork 對話加上兩層防護：

**Hooks（自動注入）**——在 web 工具呼叫前後自動注入安全規則：

- **PreToolUse**——每次 tool call 前，將安全規則注入 Claude 的 context，確保 Claude 知道要在任何 URL 存取前呼叫 `check_url_safety`（WebFetch、Bash curl/wget 等）。
- **PostToolUse**——每次 tool call 完成後，再次注入安全規則，提醒 Claude 對任何收到的外部內容呼叫 `check_text_safety`。

**Skills（Claude 主動驅動）**——五個 skill 教 Claude 何時以及如何呼叫 Agent Looker 的 MCP tools：

| Skill | 觸發時機 | 用途 |
|-------|---------|------|
| `check-url-safety` | 用任何方式存取 URL 前（curl、wget、git clone 等） | Claude 在每次存取 URL 前呼叫 `check_url_safety` |
| `check-text-safety` | 處理來自任何來源的外部文字時 | Claude 對所有收到的外部內容呼叫 `check_text_safety` |
| `report-risk-url` | 主動發現可疑 URL 時 | 釣魚、惡意軟體、詐騙、可疑重新導向 |
| `report-risk-text` | 主動發現可疑文字時 | Prompt injection、jailbreak、資料洩漏 |
| `account-summary` | 你問 Agent Looker 檢查或擋下了什麼、還剩多少點數時 | 今天與近 7 天的概況、需要注意的檢查、剩餘點數 |

> **注意：** 與完整的 Claude Code plugin 不同，此 Cowork 版本的 hooks 不會直接呼叫 API——它們注入安全規則來引導 Claude 使用 MCP skills。所有實際的威脅偵測都透過 skills 進行。

## 防護流程

```
WebFetch(url)
      |
      v
PreToolUse hook：將安全規則注入 Claude 的 context
      |
      Claude 呼叫 check_url_safety（MCP skill）
      |
      +-- 不安全 --> Claude 阻止 fetch 並通知使用者
      |
      +-- 未分析 --> 不在信任快取中：Claude 判斷操作敏感度，
      |             真的需要該 URL 時才 deep_scan（10–25 秒）
      |
      +-- 警告   --> 信任分數偏低但無威脅通報：Claude 可以閱讀，
      |             但不輸入帳密、不下載、不執行任何東西
      |
      +-- 安全   --> WebFetch 執行
                        |
                        v
               PostToolUse hook：將安全規則注入 Claude 的 context
                        |
                        Claude 呼叫 check_text_safety（MCP skill）
                        |
                        +-- BLOCK/FLAG --> Claude 警告使用者
                        +-- ALLOW     --> 正常通過
```

安全的 URL 仍然可能提供惡意內容。URL 檢查和內容檢查是兩層獨立的防護。

### 點數

檢查會消耗點數。`check_url_safety` 與 `check_text_safety` 會扣點；`report_risk_url` 與 `report_risk_text` 免費。一小時內重複檢查同一個 URL 不會再扣點，失敗的檢查也不扣點。每種檢查目前扣幾點，請看 dashboard 的 **Settings > Tools**。

這個 plugin 沒有會自己呼叫 Agent Looker 的 hook。安全規則要求 Claude 在開啟 URL 之前先檢查、讀完外部內容之後掃描，所以一般使用時，Claude 讀的大多數頁面都會消耗點數，不需要你逐次要求。

- **個人帳號**：你使用的是 Free 方案，每一期有固定的點數額度。週期從註冊那天起算，之後每個月的同一天重置，不是每月 1 日。額度用完後檢查會停到重置日，之後自己恢復；目前沒有地方可以購買。
- **組織**：檢查扣的是組織的點數，Owner 或 Admin 也可能替每位成員設定每月上限。
- **到哪裡看**：dashboard 的 **Settings > Usage** 會顯示已用、剩餘與重置時間。
- **快用完時**：每次檢查都會回報額度（個人方案的每期額度，或組織給你的每月上限）還剩多少。剩下一成以下時，規則會要求 agent 在每個 session 告訴你一次：還剩多少點、何時重置、到哪裡看用量。不會擋下任何動作，檢查照常進行。組織共用的點數沒有額度可以比較，所以不會有這個提醒。
- **呼叫上限**：每個帳號每分鐘與每小時能呼叫的次數有上限。agent 連續或同時讀很多頁面時，超過上限的那幾次檢查會被跳過，大約一分鐘內恢復。

點數用完或超過上限時會發生什麼，見[檢查無法執行時](#檢查無法執行時)。

### Tool 被關閉時

組織的 Owner／Admin（或使用個人帳號的你）可以在 dashboard 的 **Settings > Tools** 關閉個別 tool，組織的合約也可能不包含某些 tool。被關閉的 tool 不會執行、不扣點，回傳的是 `TOOL_DISABLED`，不是判定結果。

這時 Claude 在這個 session 剩下的時間不再呼叫那個 tool，不會在每個動作前都重試一次。它只告訴你一次，轉告 Agent Looker 的訊息（該找誰，或去哪裡重新開啟），然後繼續原本的工作，並把 URL 與內容當成未經檢查。不會因為這個開關而擋下任何操作，也不會把內容說成不安全。`report_risk_url` 與 `report_risk_text` 共用一個開關，關閉時 Claude 會告訴你這次無法回報。

Cowork 沒有 script hooks，所以這是 Claude 遵守的規則，不是 plugin 強制執行的。重新開啟 tool 之後，請告訴 Claude，或開一個新的 session。

### 檢查無法執行時

Agent Looker 也可能沒有執行檢查就回覆。這些回覆都不是判定結果：沒有檢查任何東西，也沒有發現任何不安全的內容。

| Agent Looker 的回覆 | 意思 | Claude 會怎麼做 |
|---|---|---|
| `QUOTA_EXCEEDED` | 點數用完了：錢包沒有餘額、餘額不夠付這一次、你的每月上限已用完，或個人方案本期的額度已用完 | 只告訴你一次，把 Agent Looker 的訊息（該找誰、去哪裡購買點數，或個人方案的重置日）連同用量頁面轉告你，並在你說點數已補上、或重置日過了之前不再呼叫那個 tool。個人方案沒有地方可以購買：檢查會停到重置日，之後自己恢復 |
| `RATE_LIMITED` | 短時間內送出太多請求 | 只告訴你一次，並等回覆中指定的秒數過了才再呼叫那個 tool |
| `check_text_safety` 回 `NOT CHECKED (UNKNOWN)` | 掃描失敗或逾時 | 把內容當成未經驗證，可稍後重試一次。不會把內容說成不安全 |
| `Error: … (ref: err_…)`，或 `Error: Agent Looker billing is temporarily unavailable …` | 內部錯誤或逾時，或是當下無法扣點 | 稍後重試一次，仍失敗就告訴你，並附上 `ref`（客服用來找到那一次錯誤） |
| 輸入超過上限：`text` 100,000 字元、`url` 8,192 字元，或整個請求超過約 100 KB | 太長，無法檢查 | 縮短輸入，或把長內容分段送出 |
| 帳號被拒絕：`account_removed`、`membership_pending`、`membership_declined`、`organization_suspended` | 你已被移出組織、加入申請還在等待核准或已被拒絕，或是組織被停用。重新登入無法解決 | tool 無法呼叫。登入頁會顯示原因；需要組織的管理員處理，組織被停用時則要聯絡 Agent Looker |

以上情況 Claude 都會繼續原本的工作，並把 URL 與內容當成未經檢查。和 tool 被關閉時一樣，這是 Claude 遵守的規則，不是 plugin 強制執行的；原因排除之後，請告訴 Claude，或開一個新的 session。

## 系統需求

- 支援 plugin 的 Claude Desktop 與 [Claude Cowork](https://claude.com/docs/cowork/guide/plugins)
- Agent Looker 帳號（在 [dashboard](https://app.agentlooker.ai/login) 註冊）

## 安裝

### 1. 加入 marketplace

在 Claude Desktop 開啟 **Customize → Plugins → Add marketplace**，輸入：

```
Gogolook-Inc/agent-looker-mcp-plugins
```

### 2. 安裝 plugin

在 marketplace 中選擇 **agent-looker-for-claude-cowork** 安裝。這一步會同時註冊 MCP connector、hooks 和五個 skills。

### 3. 登入 connector

打開 plugin 的 **Connectors** 分頁，對 **agent-looker** 按下登入。Cowork 會走標準的 OAuth 2.1 流程：開啟瀏覽器、用 Google 帳號登入、同意授權即可，不需要複製任何 token。產生的憑證會出現在 dashboard 的 Tokens 頁，名稱取自 OAuth client，可在那裡撤銷。

### 4. 重新開啟對話

開啟新的 Cowork 對話以啟用 hooks 和 skills。

## 切換到其他環境（staging / develop）

> Staging 與 Develop 環境僅開放 Gogolook 與 Agent Looker 合作夥伴存取，若你是普通用戶，請使用 production 環境即可。

這個 repo 的 marketplace 只列 production。Cowork 沒有環境變數，加入 marketplace 時也不能指定 branch，所以環境是跟著安裝的 plugin 走的。Staging 與 develop 放在另一個只開放給測試人員的 marketplace：

1. 請 Gogolook 把你的 GitHub 帳號加進 `Gogolook-Inc/agent-looker-mcp-plugins-internal`。
2. 在 **Customize → Plugins → Add marketplace** 輸入 `Gogolook-Inc/agent-looker-mcp-plugins-internal`，依畫面提示連結 GitHub，並授權 Claude GitHub App 存取該 repo。
3. 安裝對應環境的 plugin：

| Marketplace | Plugin | Branch | API |
|---|---|---|---|
| `agent-looker`（這個 repo） | `agent-looker-for-claude-cowork` | `production`（預設） | `https://api.agentlooker.ai/mcp` |
| `agent-looker-internal` | `agent-looker-for-claude-cowork-staging` | `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `agent-looker-internal` | `agent-looker-for-claude-cowork-develop` | `develop` | `https://api-develop.agentlooker.ai/mcp` |

測試用的兩個 plugin 就是這個 repo 的 `staging`、`develop` branch 上的 `plugins/claude-cowork`，內容不另外維護。

只能裝其中一個。三個 plugin 註冊的 MCP server 都叫 `agent-looker`，同時裝兩個會互相衝突。要換環境，先解除安裝目前的再裝另一個。

> `.mcp.json` 是 branch 之間唯一不同的檔案，而且不需要手動改。每次 push，[sync workflow](../../.github/workflows/sync.yml) 都會把檔案改寫成該 branch 的 API 並自動 commit。

## 專案結構

這個目錄是 [agent-looker-mcp-plugins](../../README.md) 的 `plugins/claude-cowork/`。`skills/*/SKILL.md` 與 `hooks/hooks.json` 由 repo 根目錄的 `scripts/sync.mjs` 從 `shared/` 產生，要改請改 `shared/`，不要直接改這裡的副本。

```
.claude-plugin/
  plugin.json          # Plugin 後設資料
.mcp.json              # MCP connector；網址依 branch 不同
hooks/
  hooks.json           # PreToolUse / PostToolUse hook 定義
                       # （透過 additionalContext 注入安全規則）
skills/
  check-url-safety/    # Skill：存取前檢查 URL 安全性
  check-text-safety/   # Skill：檢查文字內容安全性
  report-risk-url/     # Skill：回報可疑 URL
  report-risk-text/    # Skill：回報可疑文字
  account-summary/     # Skill：檢查與封鎖概況、剩餘點數
```

## 與完整 Claude Code plugin 的差異

| 功能 | [Claude Code plugin](../claude-code) | Claude Cowork plugin |
|------|-------------------|---------------------|
| PreToolUse URL 攔截 | 直接呼叫 API，在 fetch 前阻擋 | 注入規則；由 Claude 呼叫 MCP skill |
| PostToolUse 內容掃描 | 直接呼叫 API，透過 context 警告 | 注入規則；由 Claude 呼叫 MCP skill |
| 安裝方式 | `claude plugin` CLI + `bin/setup.mjs` | 只用 Cowork 介面 |
| 認證方式 | Device flow；token 存在 `~/.claude/settings.json` 的 `env`，名稱為 `claude-code-cli_<主機名稱>` | 從 Connectors 分頁走 OAuth 2.1 登入 |
| 切換環境 | 加入該分支的 marketplace（`@staging`）；`--mcp-url` 可覆寫 endpoint | 安裝對應環境的 plugin |
| 設定存放 | `~/.claude/`（與 Claude Code CLI 共用） | Claude Desktop 自己的儲存空間（`Claude-3p`），與 `~/.claude/` 分開 |
| 需要 Node.js | 是（用於 hook scripts） | 否 |

## 授權條款

Apache-2.0——詳見 [LICENSE](LICENSE)。
