# Agent Looker for Hermes Agent

[English](README.md)

原生的 [Hermes Agent](https://hermes-agent.nousresearch.com/) plugin，透過 [Agent Looker](https://agentlooker.ai/) MCP server 防護 session 不受不安全的 URL、惡意內容與 prompt injection 影響。

## 功能

**Hooks（自動）** 在 Hermes 內部執行，不經過模型：

| Hook | 工具 | 行為 |
|---|---|---|
| `pre_tool_call` | `web_extract`、`browser_navigate` | 每個 URL 先送 `check_url_safety`。不安全就擋下呼叫，並告訴模型威脅類別與原因；警告（信任分數偏低、無通報）放行，但在 `web_extract` 結果最前面加上 `[AGENT LOOKER URL SAFETY]` 提醒；不在信任快取的 URL 自動完整分析（10–25 秒），除非關閉 `url_auto_deep_scan`。 |
| `transform_tool_result` | `web_extract`、`web_search` | 結果送 `check_text_safety`。FLAG / BLOCK 時在結果最前面加上 `[AGENT LOOKER CONTENT SAFETY]` 警告，讓模型把內容當資料而不是指令。 |
| `on_session_start` | | 尚未登入時提醒你登入。 |

**Skills（模型主導）** 補 hooks 看不到的路徑（`terminal` 裡的 curl / git clone、檔案、email、貼上的文字）。`skills_list` 會列成 `agent-looker:<name>`，用 `skill_view` 開啟：

| Skill | MCP tool |
|---|---|
| `check-url-safety` | `check_url_safety` |
| `check-text-safety` | `check_text_safety` |
| `report-risk-url` | `report_risk_url` |
| `report-risk-text` | `report_risk_text` |
| `account-summary` | `get_account_summary` |

**System prompt 區段** 把 Agent Looker 安全規則固定寫進每個新 session。

```
web_extract(urls) / browser_navigate(url)
      |
pre_tool_call ── check_url_safety ──UNSAFE───> 擋下，威脅類別與原因回給模型
      |                            ──UNKNOWN──> 自動完整分析（10–25 秒）後再判 UNSAFE / WARNING / SAFE
      |                            ──WARNING──> 工具執行；web_extract 結果前加提醒
      |                            ──SAFE─────> 工具執行
      v
transform_tool_result ── check_text_safety ──FLAG/BLOCK──> 結果前加警告
                                           ──ALLOW───────> 結果不變
```

### 點數

檢查會消耗點數。`check_url_safety` 與 `check_text_safety` 會扣點；`report_risk_url` 與 `report_risk_text` 免費。一小時內重複檢查同一個 URL 不會再扣點，失敗的檢查也不扣點。每種檢查目前扣幾點，請看 dashboard 的 **Settings > Tools**。

hook 會替你執行檢查，所以不用你或模型開口就會消耗點數：傳給 `web_extract` 或 `browser_navigate` 的每個 URL 都會檢查，`web_extract` 與 `web_search` 的結果都會掃描。模型依 session 規則自己執行的檢查也算。

- **個人帳號**：你使用的是 Free 方案，每一期有固定的點數額度。週期從註冊那天起算，之後每個月的同一天重置，不是每月 1 日。額度用完後檢查會停到重置日，之後自己恢復；目前沒有地方可以購買。
- **組織**：檢查扣的是組織的點數，Owner 或 Admin 也可能替每位成員設定每月上限。
- **到哪裡看**：dashboard 的 **Settings > Usage** 會顯示已用、剩餘與重置時間。
- **快用完時**：額度（個人方案的每期額度，或組織給你的每月上限）剩下一成以下時，hook 會在每個 session 告訴模型一次（加在下一個工具結果的最上面），由模型轉告你還剩多少點、何時重置、到哪裡看用量。不會擋下任何動作，檢查照常進行。組織共用的點數沒有額度可以比較，所以不會有這個提醒。
- **呼叫上限**：每個帳號每分鐘與每小時能呼叫的次數有上限。agent 連續或同時讀很多頁面時，超過上限的那幾次檢查會被跳過，大約一分鐘內恢復。

點數用完或超過上限時會發生什麼，見[檢查無法執行時](#檢查無法執行時)。

開啟 `fail_closed` 時，檢查做不了就會擋下網頁工具：個人方案的額度用完之後，`web_extract` 與 `browser_navigate` 會被擋到重置日；帳號超過呼叫上限的那段時間也會被擋，直到等待時間過去。

### Tool 被關閉時

組織的 Owner／Admin（或使用個人帳號的你）可以在 dashboard 的 **Settings > Tools** 關閉個別 tool，組織的合約也可能不包含某些 tool。被關閉的 tool 不會執行、不扣點，回傳的是 `TOOL_DISABLED`，不是判定結果。

- **`check_url_safety` 關閉**：`pre_tool_call` 直接放行 `web_extract` 與 `browser_navigate`，即使開了 `fail_closed` 也一樣。Agent Looker 連不上、回錯誤、點數用完或被限流時，仍照 `fail_closed` 處理（見下方）。
- **`check_text_safety` 關閉**：`transform_tool_result` 不加任何警告，結果不會被掃描。
- **回報關閉**：`report_risk_url` 與 `report_risk_text` 共用一個開關，模型會告訴你這次無法回報。
- **帳號摘要關閉**：`get_account_summary` 有自己的開關，模型會告訴你目前無法提供摘要；檢查與回報不受影響。

不會因為這個開關而擋下任何操作，也不會把內容說成不安全。同一個 session 第一次遇到時，工具結果最前面會多一段 `[AGENT LOOKER]` 說明，告訴模型這項檢查已關閉，並附上 Agent Looker 要轉告你的訊息（該找誰，或去哪裡重新開啟）；log 也會記一行。hook 每次仍會詢問，所以重新開啟後一分鐘內生效，不需要重啟。

### 檢查無法執行時

Agent Looker 也可能沒有執行檢查就回覆。這些回覆都不是判定結果，所以不會因此把內容說成不安全。和 tool 被關閉不同的是，這時檢查是想做卻做不了，所以網頁工具放不放行由 `fail_closed` 決定。

| Agent Looker 的回覆 | 意思 | 會發生什麼事 |
|---|---|---|
| `QUOTA_EXCEEDED` | 點數用完了：錢包沒有餘額、餘額不夠付這一次、你的每月上限已用完，或個人方案本期的額度已用完 | `fail_closed` 關閉（預設）：`web_extract` 與 `browser_navigate` 照常放行，同一個 session 第一次遇到時會有一段 `[AGENT LOOKER]` 說明告訴模型，並附上 Agent Looker 的訊息（該找誰、去哪裡購買點數，或個人方案的重置日）與用量頁面。`fail_closed` 開啟：擋下這次呼叫，並附上同一段訊息。`web_extract` 與 `web_search` 的結果不會被掃描，也不會被標記。個人方案沒有地方可以購買：檢查會停到重置日，之後自己恢復 |
| `RATE_LIMITED` | 短時間內送出太多請求 | 同上。訊息會說明要等幾秒 |
| `check_text_safety` 回 `NOT CHECKED (UNKNOWN)` | 掃描失敗或逾時 | 結果最前面會多一段說明，告訴模型這段內容沒有被掃描。不會說成被標記 |
| 帳號被拒絕：`account_removed`、`membership_pending`、`membership_declined`、`organization_suspended` | 你已被移出組織、加入申請還在等待核准或已被拒絕，或是組織被停用。重新登入無法解決 | `web_extract` 與 `browser_navigate` 會被擋下（和 token 被拒絕時一樣），訊息會說明該怎麼處理，而不是請你重新登入。`web_search` 則是同一個 session 告訴模型一次 |
| `Error: … (ref: err_…)`，或 `Error: Agent Looker billing is temporarily unavailable …` | 內部錯誤或逾時，或是當下無法扣點 | URL 檢查照 `fail_closed` 處理；內容掃描只在 log 記一行。模型自己呼叫 tool 時會重試一次，並把 `ref` 告訴你 |
| 輸入超過上限：`text` 100,000 字元、`url` 8,192 字元，或整個請求超過約 100 KB（hook 最多只送 `max_text_chars` 個字元） | 太長，無法檢查 | 和錯誤時相同 |

hook 每次仍會詢問，所以補了點數、個人方案到了重置日、限流時間過了或帳號恢復之後，檢查會自己恢復。

## 需求

- 有 plugin 系統（`hermes plugins` CLI）的 Hermes Agent
- Agent Looker 帳號（[dashboard](https://app.agentlooker.ai/)）

沒有 Python 依賴，只用標準庫。

## 安裝

```bash
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --enable
hermes agent-looker login
```

`login` 會印出授權網址（有瀏覽器時會自動打開）。用 Google 登入、按 Authorize，token 就存進 `~/.hermes/.env` 的 `AGENT_LOOKER_API_TOKEN`，同一步也會把 Agent Looker MCP tools 接上（見下節）。每台機器各自拿到一個名為 `hermes-cli_<hostname>` 的 token，dashboard 上分得出來、也能個別撤銷。重跑 `login` 會沿用還有效的 token。

之後每個新 session 的 hooks 都會生效。安裝階段不會執行任何東西：Hermes 在 enable 之後的下一次啟動才載入 plugin。

### 讓模型也拿到 MCP tools

Hooks 只管網頁工具。要讓 skills 能直接呼叫 `check_url_safety` 等工具，模型需要用同一個 token 連上 Agent Looker MCP server。原生 Hermes plugin 不能自己帶 MCP server，所以這條設定要寫進你的 `config.yaml`。`login` 存完 token 後會直接寫入（只想存 token 可加 `--no-mcp`）。要手動加入或更新：

```bash
hermes agent-looker mcp-config --write   # 把 mcp_servers.agent-looker 加進 ~/.hermes/config.yaml
```

不加 `--write` 只會印出設定：

```yaml
mcp_servers:
  agent-looker:
    url: "https://api.agentlooker.ai/mcp"
    headers:
      Authorization: "Bearer ${AGENT_LOOKER_API_TOKEN}"
```

Hermes 連線時從 `~/.hermes/.env` 展開 `${AGENT_LOOKER_API_TOKEN}`，所以登入一次，hooks 和 MCP tools 共用。

### 在對話裡登入

Gateway 使用者（Telegram、Discord 等）沒有終端機。在對話輸入 `/agent-looker login`，bot 回傳授權網址、在背景完成登入並同樣接上 MCP tools；`/agent-looker status` 看結果。

### Desktop

plugin 的設定表單（Capabilities → Plugins → 齒輪）會顯示 endpoint、行為開關，以及一個遮罩的 **API token** 欄位，寫入的是同一個 `.env` 變數，給想手動貼 token 的人用。

## 指令

| 指令 | 用途 |
|---|---|
| `hermes agent-looker login [--mcp-url URL] [--dashboard-url URL] [--no-browser] [--force] [--no-mcp]` | device flow 登入；存 token 並接上 MCP tools |
| `hermes agent-looker status` | endpoint、token 是否有效、MCP 設定是否存在 |
| `hermes agent-looker logout [--keep-mcp]` | 還原 `login`：移除 token、endpoint 覆寫與 MCP 設定 |
| `hermes agent-looker uninstall` | `logout` 後執行 `hermes plugins remove agent-looker` |
| `hermes agent-looker mcp-config [--write]` | 印出或寫入 `mcp_servers` 設定 |
| `/agent-looker login` / `/agent-looker status` | 同上，在 session 內使用 |

## 設定

放在 `~/.hermes/config.yaml` 的 `plugins.entries.agent-looker.settings`，Desktop 可直接編輯：

| Key | 預設 | 意義 |
|---|---|---|
| `mcp_url` | `https://api.agentlooker.ai/mcp` | endpoint。`AGENT_LOOKER_MCP_URL` 會覆寫它。 |
| `check_urls` | `true` | `web_extract` / `browser_navigate` 前的 URL 檢查 |
| `url_auto_deep_scan` | `true` | URL 不在信任快取（UNKNOWN）時自動做完整分析（10–25 秒）。關閉 = 擋下該次呼叫並告訴模型可自行要求 `deep_scan` |
| `check_text` | `true` | `web_extract` / `web_search` 結果的內容掃描 |
| `block_when_unauthenticated` | `true` | 未登入時拒絕網頁工具（關掉 = 警告一次後放行） |
| `fail_closed` | `false` | Agent Looker 連不上時擋下網頁工具（預設：放行並在 log 警告）。點數用完或被限流也算檢查做不了，所以開啟後，個人方案的額度用完時網頁工具會被擋到重置日。tool 被關閉不算失敗，不會因此被擋 |
| `timeout_seconds` | `10` | 單次 API 逾時；要小於 `plugins.hook_callback_timeout` |
| `max_text_chars` | `20000` | 送給 `check_text_safety` 的結果前段長度 |

## 環境

> Staging 與 Develop 環境僅開放 Gogolook 與 Agent Looker 合作夥伴存取，若你是普通用戶，請使用 production 環境即可。

Branch == 環境。每個 branch 在 `config.py`（`DEFAULT_MCP_URL`）與 `plugin.yaml`（`config_schema.mcp_url.default`）帶自己的預設 MCP URL，並在 `config.py`（`DEFAULT_DASHBOARD_URL`）帶自己的 dashboard URL。

| Branch | API |
|---|---|
| `production` | `https://api.agentlooker.ai/mcp` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` |

不要手改這些 URL。每次 push，[sync workflow](../../.github/workflows/sync.yml) 都會把它們改寫成該 branch 自己的 URL。

`hermes plugins install owner/repo` 裝的是 repo 的預設 branch（`production`）。Hermes 的 `--ref` 不接受 branch 或 tag 名稱，只接受 40 碼 commit SHA。要測 staging 或 develop，裝該 branch 的最新 commit：

```bash
sha=$(git ls-remote https://github.com/Gogolook-Inc/agent-looker-mcp-plugins staging | cut -f1)
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --ref "$sha" --enable
hermes agent-looker login
```

釘住 SHA 的安裝會停在那個 commit。要換版本就用新的 SHA 重裝：`hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --ref <new sha> --force`。

### 不重裝直接切換 endpoint

endpoint 同時也是一個變數 `AGENT_LOOKER_MCP_URL`，hooks、CLI、MCP 設定都讀它。登入時帶一次即可：

```bash
hermes agent-looker login --mcp-url https://api-staging.agentlooker.ai/mcp
```

覆寫會存進 `~/.hermes/.env`，對該環境認證，並把 `mcp_servers.agent-looker` 指到該環境。再用該 branch 的預設 URL 跑一次 `login` 就會清掉覆寫。staging 與 develop 的登入頁在 CDN 有 HTTP Basic Auth，瀏覽器會在 Google 登入前先問一次。

## 解除安裝

```bash
hermes agent-looker uninstall
```

一個指令做完：從 `~/.hermes/.env` 移除 token 與 endpoint 覆寫、從 `~/.hermes/config.yaml` 移除 `mcp_servers.agent-looker`，再執行 `hermes plugins remove agent-looker`。之後重啟 Hermes。

也可以分開做：`hermes agent-looker logout` 只還原 `login` 做過的事（token、覆寫、MCP 設定；加 `--keep-mcp` 可保留 MCP 設定），`hermes plugins remove agent-looker` 只移除 plugin。token 仍會列在 dashboard 上，機器不再使用時請到那裡撤銷。

## 專案結構

這個目錄是 [agent-looker-mcp-plugins](../../README.md) 的 `plugins/hermes/`。`skills/*/SKILL.md` 由 repo 根目錄的 `scripts/sync.mjs` 從 `shared/` 產生，要改請改 `shared/`，不要直接改這裡的副本。

```
plugin.yaml          # manifest：hooks、config_schema（token 是 secret -> .env）
__init__.py          # register(ctx)：hooks、skills、prompt 區段、CLI、slash command
config.py            # endpoint / token / 設定解析
mcp_client.py        # 標準庫 Streamable HTTP MCP client（initialize、tools/call、DELETE）
auth.py              # device flow（POST /auth/device、輪詢 /auth/device/token）、login/logout/status
hooks.py             # pre_tool_call、transform_tool_result、on_session_start
cli.py               # hermes agent-looker ...
commands.py          # /agent-looker ...
context/rules.md     # system prompt 區段文字
skills/*/SKILL.md    # 五個 Agent Looker skills
```

## 授權

Apache-2.0，見 [LICENSE](LICENSE)。
