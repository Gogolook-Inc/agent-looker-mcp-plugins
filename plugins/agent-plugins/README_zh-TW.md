# Agent Looker for Agent Plugins

採用 [Agent Plugins](https://agent-plugins.org/) 格式的 plugin，透過 [Agent Looker](https://agentlooker.ai/) MCP server 防護 AI agent 不受不安全的 URL、惡意內容與 prompt injection 影響。格式是 vendor-neutral 的，本文先以 ChatGPT 為例。

## 功能

**Skills** 告訴模型何時呼叫 MCP tools：

| Skill | 時機 | MCP tool |
|-------|------|----------|
| `check-url-safety` | 開啟、下載、跟隨任何 URL 之前；回 `UNKNOWN` 時只在真的需要該 URL 才帶 `deep_scan: true`（約 10–25 秒）；回 `WARNING`（信任分數偏低、無通報）時只能閱讀，不輸入帳密、不下載、不執行 | `check_url_safety` |
| `check-text-safety` | 讀完網頁、搜尋結果、檔案、email、貼上的文字、connector 回傳內容之後 | `check_text_safety` |
| `report-risk-url` | 發現可疑 URL 時 | `report_risk_url` |
| `report-risk-text` | 發現 prompt injection、隱藏指令、外洩機密時 | `report_risk_text` |

**Hooks** 在 `SessionStart`、`PreToolUse`、`PostToolUse` 注入同一套規則，靜態 JSON 用 `cat` 輸出，沒有 runtime 依賴。

| | ChatGPT Chat | ChatGPT Work |
|---|---|---|
| Skills、MCP tools | ✅ | ✅ |
| Hooks | ❌ 忽略 | ✅ |

一般 Chat 只靠 skills 與 tool description，skills 的寫法假設 hooks 不會觸發。

### 點數

檢查會消耗點數。`check_url_safety` 與 `check_text_safety` 會扣點；`report_risk_url` 與 `report_risk_text` 免費。一小時內重複檢查同一個 URL 不會再扣點，失敗的檢查也不扣點。每種檢查目前扣幾點，請看 dashboard 的 **Settings > Tools**。

這個 plugin 沒有會自己呼叫 Agent Looker 的 hook。安全規則要求 agent 在開啟 URL 之前先檢查、讀完外部內容之後掃描，所以一般使用時，agent 讀的大多數頁面都會消耗點數，不需要你逐次要求。

- **個人帳號**：你使用的是 Free 方案，每一期有固定的點數額度。週期從註冊那天起算，之後每個月的同一天重置，不是每月 1 日。額度用完後檢查會停到重置日，之後自己恢復；目前沒有地方可以購買。
- **組織**：檢查扣的是組織的點數，Owner 或 Admin 也可能替每位成員設定每月上限。
- **到哪裡看**：dashboard 的 **Settings > Usage** 會顯示已用、剩餘與重置時間。
- **快用完時**：每次檢查都會回報額度（個人方案的每期額度，或組織給你的每月上限）還剩多少。剩下一成以下時，規則會要求 agent 在每個 session 告訴你一次：還剩多少點、何時重置、到哪裡看用量。不會擋下任何動作，檢查照常進行。組織共用的點數沒有額度可以比較，所以不會有這個提醒。
- **呼叫上限**：每個帳號每分鐘與每小時能呼叫的次數有上限。agent 連續或同時讀很多頁面時，超過上限的那幾次檢查會被跳過，大約一分鐘內恢復。

點數用完或超過上限時會發生什麼，見[檢查無法執行時](#檢查無法執行時)。

### Tool 被關閉時

組織的 Owner／Admin（或使用個人帳號的你）可以在 dashboard 的 **Settings > Tools** 關閉個別 tool，組織的合約也可能不包含某些 tool。被關閉的 tool 不會執行、不扣點，回傳的是 `TOOL_DISABLED`，不是判定結果。

這時模型在這個對話剩下的時間不再呼叫那個 tool，不會在每個動作前都重試一次。它只告訴你一次，轉告 Agent Looker 的訊息（該找誰，或去哪裡重新開啟），然後繼續原本的工作，並把 URL 與內容當成未經檢查。不會因為這個開關而擋下任何操作，也不會把內容說成不安全。`report_risk_url` 與 `report_risk_text` 共用一個開關，關閉時模型會告訴你這次無法回報。

這是寫在 skills 與注入內容裡的規則，不是 plugin 強制執行的。重新開啟 tool 之後，請告訴模型，或開一個新的對話。

### 檢查無法執行時

Agent Looker 也可能沒有執行檢查就回覆。這些回覆都不是判定結果：沒有檢查任何東西，也沒有發現任何不安全的內容。

| Agent Looker 的回覆 | 意思 | 模型會怎麼做 |
|---|---|---|
| `QUOTA_EXCEEDED` | 點數用完了：錢包沒有餘額、餘額不夠付這一次、你的每月上限已用完，或個人方案本期的額度已用完 | 只告訴你一次，把 Agent Looker 的訊息（該找誰、去哪裡購買點數，或個人方案的重置日）連同用量頁面轉告你，並在你說點數已補上、或重置日過了之前不再呼叫那個 tool。個人方案沒有地方可以購買：檢查會停到重置日，之後自己恢復 |
| `RATE_LIMITED` | 短時間內送出太多請求 | 只告訴你一次，並等回覆中指定的秒數過了才再呼叫那個 tool |
| `check_text_safety` 回 `NOT CHECKED (UNKNOWN)` | 掃描失敗或逾時 | 把內容當成未經驗證，可稍後重試一次。不會把內容說成不安全 |
| `Error: … (ref: err_…)`，或 `Error: Agent Looker billing is temporarily unavailable …` | 內部錯誤或逾時，或是當下無法扣點 | 稍後重試一次，仍失敗就告訴你，並附上 `ref`（客服用來找到那一次錯誤） |
| 輸入超過上限：`text` 100,000 字元、`url` 8,192 字元，或整個請求超過約 100 KB | 太長，無法檢查 | 縮短輸入，或把長內容分段送出 |
| 帳號被拒絕：`account_removed`、`membership_pending`、`membership_declined`、`organization_suspended` | 你已被移出組織、加入申請還在等待核准或已被拒絕，或是組織被停用。重新登入無法解決 | tool 無法呼叫。登入頁會顯示原因；需要組織的管理員處理，組織被停用時則要聯絡 Agent Looker |

以上情況模型都會繼續原本的工作，並把 URL 與內容當成未經檢查。和 tool 被關閉時一樣，這是模型遵守的規則，不是 plugin 強制執行的；原因排除之後，請告訴模型，或開一個新的對話。

## 需求

- Agent Looker 帳號（[dashboard](https://app.agentlooker.ai/)）
- ChatGPT 的 **Developer mode**（視方案與 workspace 政策）

## 安裝

### ChatGPT desktop（Work）

1. **Plugins → Add plugin marketplace**
2. **Source**：`Gogolook-Inc/agent-looker-mcp-plugins`
3. **Git ref**：`production`，測試填 `staging` 或 `develop`
4. **Sparse paths**：留空
5. 在 Plugins Directory 安裝 **Agent Looker**，登入 connector（OAuth 2.1，Google 登入）

要分享給組織內其他人：**Plugins → Personal →** plugin 選單 **→ Publish**。

### ChatGPT web

瀏覽器沒有檔案系統，只能接 MCP connector：

1. **Settings → Security and login → Developer mode**
2. **Plugins → +**，選 **Public endpoint**，URL 填 `https://api.agentlooker.ai/mcp`
3. 登入

## ChatGPT 外掛目錄套件

上面從 marketplace 安裝的方式需要開發人員模式。要讓外掛上架 ChatGPT 外掛目錄，則要到 [platform.openai.com/plugins](https://platform.openai.com/plugins) 上傳一個 ZIP。在 repo 根目錄執行 `node scripts/package-chatgpt.mjs` 會把它產生到 `dist/`；[sync workflow](../../.github/workflows/sync.yml) 也會替每個分支保留一份，artifact 名稱就是檔名 `agent-looker-chatgpt-<version>-<environment>.zip`。`production` 的那一份還會發成 GitHub release，tag 是 `chatgpt-<YYYYMMDD>-<字母>`。

ZIP 的內容就是這個目錄，只有兩處不同，都是[送審規則](https://developers.openai.com/zh-Hant/plugins/deploy/submission)的要求：

| | 這個目錄 | ZIP |
|---|---|---|
| Hook | `hooks/`、`context/`，以及 manifest 裡的 `hooks` | 不放。含生命週期 hook 的 ZIP 會被退回，所以從外掛目錄安裝的外掛只靠 skill 與工具說明提供保護，和一般 Chat 相同 |
| MCP 登入 | 由主程式向伺服器查出 | 寫在 `mcp.json`：OAuth 加動態用戶端註冊，端點由 MCP URL 推得 |

README 也不放進去。腳本會依文件載明的限制檢查套件（名稱、文字長度、圖示、skill 的 frontmatter、只能有一個 MCP 伺服器），不符合就失敗；目前還不能送審的項目則以警告列出。

只有在 `production` 打包的套件可以送審。送審的其餘步驟在後台完成，不在 ZIP 裡：MCP 主機的網域驗證、工具掃描、審查用測試帳號、五個正向與三個負向測試案例、示範影片。每次重新上傳都要調高 `plugin.json` 的 `version`。

## 環境

> Staging 與 Develop 環境僅開放 Gogolook 與 Agent Looker 合作夥伴存取，若你是普通用戶，請使用 production 環境即可。

分支 = 環境。每個分支的 `mcp.json` 與各 skill 的 `agents/openai.yaml` 帶自己的 MCP URL。

| 分支 | API |
|---|---|
| `production` | `https://api.agentlooker.ai/mcp` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` |

staging / develop 的登入頁在 CDN 有 Basic Auth，瀏覽器會先問一次帳密。

URL 不要手改。每次 push，[sync workflow](../../.github/workflows/sync.yml) 都會把它改寫成該分支自己的 URL。

## 結構

這個目錄是 [agent-looker-mcp-plugins](../../README.md) 的 `plugins/agent-plugins/`。`skills/*/SKILL.md` 與 `context/*.json` 由 repo 根目錄的 `scripts/sync.mjs` 從 `shared/` 產生，要改請改 `shared/`，不要直接改這裡的副本。

```
.agents/plugins/marketplace.json
.github/workflows/sync.yml
scripts/package-chatgpt.mjs  # 打包 ChatGPT 外掛目錄用的 ZIP
plugins/agent-plugins/
  plugin.json          # portable manifest，OpenAI 設定在 extensions.com.openai
  mcp.json             # streamable-http server
  skills/*/            # SKILL.md + agents/openai.yaml
  hooks/hooks.json     # SessionStart / PreToolUse / PostToolUse
  context/             # hooks 輸出的靜態 additionalContext payload
  assets/              # icon.png 128px、logo.png 512px
```

## 授權

Apache-2.0，見 [LICENSE](LICENSE)。
