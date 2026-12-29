# Agent Looker plugins

[English](README.md)

所有 [Agent Looker](https://agentlooker.ai/) plugin 都在這個 repo。每個 plugin 都透過 Agent Looker MCP server 防護 AI agent 不受不安全的 URL、惡意內容與 prompt injection 影響，差別只在各平台包裝 hooks、skills 與憑證的方式。

| 平台 | 目錄 | 格式 | 安裝說明 |
|---|---|---|---|
| Claude Code | [`plugins/claude-code`](plugins/claude-code) | Claude plugin、Node hooks、API token | [README](plugins/claude-code/README_zh-TW.md) |
| Claude Cowork | [`plugins/claude-cowork`](plugins/claude-cowork) | Claude plugin、靜態 hooks、OAuth | [README](plugins/claude-cowork/README_zh-TW.md) |
| ChatGPT Desktop Codex 與其他 Agent Plugins 平台 | [`plugins/agent-plugins`](plugins/agent-plugins) | [Agent Plugins](https://agent-plugins.org/) 可攜格式，含 hook | [README](plugins/agent-plugins/README_zh-TW.md) |
| ChatGPT Web | [`plugins/chatgpt`](plugins/chatgpt) | 同一種格式但不含 hook，打包成 ZIP 上架 ChatGPT 外掛目錄 | [README](plugins/chatgpt/README_zh-TW.md) |
| Hermes Agent | [`plugins/hermes`](plugins/hermes) | 原生 Hermes plugin（Python） | [README](plugins/hermes/README_zh-TW.md) |

## 安裝

```bash
# Claude Code
claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins
claude plugin install agent-looker-for-claude-code@agent-looker

# Hermes Agent
hermes plugins install Gogolook-Inc/agent-looker-mcp-plugins/plugins/hermes --enable
```

- **Claude Cowork**：Customize → Plugins → Add marketplace → `Gogolook-Inc/agent-looker-mcp-plugins`，再安裝 **agent-looker-for-claude-cowork**。
- **ChatGPT Desktop Codex**：Plugins → Add plugin marketplace → Source 填 `Gogolook-Inc/agent-looker-mcp-plugins`，Git ref 填 `production`。
- **ChatGPT Web**：上架後從 ChatGPT 外掛目錄安裝 **Agent Looker**。上架之前，請用網址 `https://api.agentlooker.ai/mcp` 加入 MCP 伺服器；這樣只有工具、沒有 skill。

登入與後續步驟見各 plugin 的 README。

### 讓你的 Agent 自己安裝

[AGENT_INSTALL.md](AGENT_INSTALL.md) 是寫給 AI Agent 看的同一份安裝流程：怎麼判斷該裝哪個 plugin、哪些步驟它能自己執行、哪些要交給你操作，以及裝完怎麼驗證。把下面這段貼給你的 Agent：

```
Please install the Agent Looker plugin for the agent you are running in.

Read https://github.com/Gogolook-Inc/agent-looker-mcp-plugins/blob/production/AGENT_INSTALL.md and follow it. It is written for you: it says which plugin fits this agent, which steps you can run yourself, and which ones need me.
```

還沒有專屬 plugin 的 agent（例如 Muse）也是貼同一段。這份文件會告訴它怎麼用自己的功能把 Agent Looker 接起來：連到 MCP server 的連接器、skill，以及常駐指示。在 Muse 上還會照 [`shared/dashboard/`](shared/dashboard/README.md) 的參考範例，做出一個顯示帳號摘要的 Space。沒有 hooks 的 agent 只是被提醒要檢查；沒先檢查就去抓網頁時，不會被擋下來。

## 環境

> Staging 與 Develop 環境僅開放 Gogolook 與 Agent Looker 合作夥伴存取，若你是普通用戶，請使用 production 環境即可。

分支 = 環境。`production`、`staging`、`develop` 三個分支各自帶自己的 MCP URL 與 dashboard URL，預設分支是 `production`。

| 分支 | API | Dashboard |
|---|---|---|
| `production` | `https://api.agentlooker.ai/mcp` | `https://app.agentlooker.ai/dashboard` |
| `staging` | `https://api-staging.agentlooker.ai/mcp` | `https://app-staging.agentlooker.ai/dashboard` |
| `develop` | `https://api-develop.agentlooker.ai/mcp` | `https://app-develop.agentlooker.ai/dashboard` |

測試人員怎麼選環境，取決於平台允許什麼：

| 平台 | 安裝 staging / develop 的方式 |
|---|---|
| Claude Code | 加入該分支的 marketplace：`claude plugin marketplace add Gogolook-Inc/agent-looker-mcp-plugins@staging`，接著安裝並執行不帶參數的 `setup.mjs`。每個分支的 plugin 預設連自己的 endpoint；要覆寫用 `setup.mjs --mcp-url <url>`。 |
| Claude Cowork | 加入測試專用的 marketplace `Gogolook-Inc/agent-looker-mcp-plugins-internal`，安裝 `agent-looker-for-claude-cowork-staging` 或 `-develop`，它們分別是該分支的 `plugins/claude-cowork` 目錄。這個 repo 的 marketplace 只列 production。 |
| ChatGPT Desktop Codex | 加入 marketplace 時 Git ref 填 `staging` 或 `develop`。 |
| ChatGPT Web | 外掛目錄只上架 production。請用該環境的網址加入 MCP 伺服器；各分支打包的 ZIP 是用來試上傳檢查的，不是拿來安裝的。 |
| Hermes | 用 `--ref <commit SHA>` 安裝該分支的最新 commit，再執行 `hermes agent-looker login`。或不重裝直接 `hermes agent-looker login --mcp-url <url>`。 |

repo 根目錄的 `ENVIRONMENT` 寫著目前分支的環境，其餘都由它推導：`scripts/sync.mjs` 會把該環境的 URL 寫進各平台讀取的檔案。這些 URL 不要手改。三個分支每次 push，[sync workflow](.github/workflows/sync.yml) 都會依該分支重跑同步並自動 commit，所以 develop → staging → production 的合併不會把錯的 URL 帶上去。

Pull request 只檢查副本有沒有跟 `shared/` 脫節，不檢查 URL：升版的 pull request（develop → staging、staging → production）在合併前帶的本來就是來源分支的 URL。升版的 pull request 請用 merge commit 合併，不要 squash；squash 之後，下一次升版時每個含 URL 的檔案都會衝突。

## 目錄結構

```
.claude-plugin/marketplace.json   # Claude Code + Claude Cowork 的 marketplace
.agents/plugins/marketplace.json  # Agent Plugins 的 marketplace（ChatGPT Desktop Codex）
ENVIRONMENT                       # production | staging | develop，分支之間唯一不同的值
AGENT_INSTALL.md                  # 寫給 AI Agent 看的安裝指南，讓它代使用者安裝
shared/                           # 各平台共用內容的唯一來源
  environments.json               #   環境 -> MCP URL 與 dashboard URL
  skills/<name>/SKILL.md          #   skill 內容（Agent Plugins、ChatGPT Web、Hermes）
  skills/<name>/SKILL.claude.md   #   同一個 skill 的 Claude 版本（Claude Code、Claude Cowork）
  rules/claude.md                 #   Claude 上注入的安全規則
  rules/agent-plugins.md          #   同一套規則，Agent Plugins 平台的寫法
  dashboard/                      #   帳號儀表板的參考頁面、圖示與規則，給要自己做儀表板的平台
plugins/<platform>/               # 平台實際安裝的內容：自己的程式碼加上產生出來的副本
scripts/sync.mjs                  # shared/ + ENVIRONMENT -> plugins/
scripts/package-chatgpt.mjs       # plugins/chatgpt/（ChatGPT Web）-> dist/*.zip，上傳到 ChatGPT 外掛目錄用
.github/workflows/sync.yml        # 檢查 pull request、push 時自動同步、打包 ChatGPT 的 ZIP
```

每個平台只會安裝自己的 `plugins/<platform>/` 目錄，plugin 執行時讀不到 `shared/`，所以共用檔案會複製進各 plugin 並 commit。

## 帳號儀表板參考範例

[`shared/dashboard/`](shared/dashboard/README.md) 放的是 Agent Looker 在 ChatGPT 裡顯示的帳號儀表板：一份不依賴外部資源的 [`reference.html`](shared/dashboard/reference.html)、它用到的圖示，以及哪些要照做的說明。能顯示自有頁面的 agent（Muse 的 Space、canvas、artifact）照這份做出自己的版本，資料用 `get_account_summary` 即時取得。用瀏覽器開 `reference.html` 就能看；它跑的是範例資料，頁面上方會標示。

後端的 ChatGPT 頁面（`src/mcp/apps/widget.ts`）有變動時，要一併更新 `reference.html` 和旁邊的 README。這個資料夾不會自動同步，`scripts/sync.mjs` 也不處理它。

## 修改方式

| 想改什麼 | 改哪裡 | 接著 |
|---|---|---|
| skill 內容 | `shared/skills/<name>/SKILL.md` 與（或）`SKILL.claude.md` | `node scripts/sync.mjs` |
| 安全規則 | `shared/rules/*.md`（Hermes 的在 `plugins/hermes/context/rules.md`，獨立維護） | `node scripts/sync.mjs` |
| 某個環境的 URL | `shared/environments.json` | `node scripts/sync.mjs` |
| 單一平台的 hooks、manifest、CLI | 直接改 `plugins/<platform>/` | 不用做什麼 |
| 新增 skill | 新增 `shared/skills/<name>/`（`plugins/agent-plugins/` 與 `plugins/chatgpt/` 底下另外要加 `skills/<name>/agents/openai.yaml`） | `node scripts/sync.mjs` |

產生出來、不要直接改的檔案：`plugins/*/skills/*/SKILL.md`、`plugins/claude-code/bin/append.md`、`plugins/claude-cowork/hooks/hooks.json`、`plugins/agent-plugins/context/*.json`，以及 `scripts/sync.mjs` 的 `pin` 所列檔案裡的 MCP URL 與 dashboard URL。

### 共用 skill 裡的平台專屬段落

平台在 `scripts/sync.mjs` 的設定有指定 variant、且 `SKILL.<variant>.md` 存在時用該檔，否則用 `SKILL.md`。兩種檔案裡都可以把一段文字限定給特定平台：

```markdown
<!-- @only claude-cowork -->
In this environment you are the hook: call `check_url_safety` yourself.
<!-- @end -->
```

平台代號就是 `plugins/` 底下的目錄名稱，多個以空白分隔。

### 指令

```bash
node scripts/sync.mjs                 # 依 ./ENVIRONMENT 的環境重新產生
node scripts/sync.mjs --check         # 檢查是否與 shared/ 及 ./ENVIRONMENT 一致
node scripts/sync.mjs --check --any-env   # CI 在 pull request 上跑的檢查：同上，但不看環境
node scripts/sync.mjs --env staging   # 把工作目錄切到另一個環境

npm test --prefix plugins/claude-code
python3 -m unittest discover -s plugins/hermes/tests
```

打包 ChatGPT 外掛目錄用的 ZIP：

```bash
node scripts/package-chatgpt.mjs      # 產生 dist/agent-looker-chatgpt-<version>-<environment>.zip
node scripts/package-chatgpt.mjs --check  # 只跑 ChatGPT 套件檢查，不寫出 ZIP
```

### ChatGPT Web 套件

`scripts/package-chatgpt.mjs` 產生的 ZIP 是要上傳到 [platform.openai.com/plugins](https://platform.openai.com/plugins)、讓外掛上架 ChatGPT 外掛目錄用的。打包的是 [`plugins/chatgpt/`](plugins/chatgpt/README_zh-TW.md)，也就是 ChatGPT Web 用、不含 hook 的那個外掛；腳本拿掉與加上的東西寫在該 README。

[sync workflow](.github/workflows/sync.yml) 每次執行都會打包，並存成 workflow 的 artifact，名稱就是檔名 `agent-looker-chatgpt-<version>-<environment>.zip`。下載下來的就是這個 ZIP 本身，可以直接上傳。push 到 `production` 時還會發成 GitHub release，送審請用這一份：外掛目錄要求使用 production 的 MCP 伺服器。

release 的 tag 是 `chatgpt-<YYYYMMDD>-<字母>`：日期以台北時間為準，當天第一次 release 是 `a`、第二次是 `b`，最多到 `z`。tag 由 workflow 建立，不要手動推。如果 push 之後 ZIP 內容沒變（例如只改了別的外掛），就不會發 release。

tag 不是外掛的版本號。每次重新上傳前仍要一起調高 `plugins/chatgpt/plugin.json` 與 `plugins/agent-plugins/plugin.json` 的 `version`，版本沒變的上傳會被外掛目錄退回；release 的套件內容變了但版本沒變時，workflow 會出警告。

開發時從 `develop` 開分支，`ENVIRONMENT` 維持 `develop`；另外兩個分支由 CI 設定。

## 如何貢獻

歡迎貢獻，以下兩種最有幫助。

### 貢獻 Skill

Skill 告訴 agent 什麼時候、怎麼呼叫 Agent Looker 的 MCP tool。Skill 由所有平台共用，貢獻一次，這個 repo 的每個 plugin 都會用到。

1. 新增 `shared/skills/<name>/SKILL.md`，frontmatter 要有 `name` 與 `description`。只有在 Claude 的 plugin 需要不同寫法時，才在旁邊加 `SKILL.claude.md`。
2. 在 `plugins/agent-plugins/` 與 `plugins/chatgpt/` 底下都新增 `skills/<name>/agents/openai.yaml`，複製現有的一份再改 `interface` 區塊即可。
3. 執行 `node scripts/sync.mjs`，把產生出來的副本和來源檔一起 commit。

改進現有的 skill 也是同一條路：改 `shared/skills/` 底下的檔案，再同步。

### 貢獻更多平台的連接器支援

只要 agent 平台能連上 MCP server，就可以有 Agent Looker 的連接器。建議先開 issue 說明該平台怎麼載入 plugin、hooks 與 MCP server，審查會比較快。

1. 新增 `plugins/<platform>/`，放該平台自己的 manifest、MCP 連線設定、hooks，以及說明安裝與登入方式的 `README.md`。
2. 在 `scripts/sync.mjs` 的 `PLATFORMS` 註冊這個平台：`dir`、`pin`（含 MCP URL 或 dashboard URL 的檔案），需要時再加 `skillVariant` 與 `generate`（由 `shared/rules/` 產生的檔案）。之後腳本會把所有共用 skill 複製進 `plugins/<platform>/skills/`。
3. 如果該平台會從 repo 根目錄讀 marketplace 檔，一併加上。
4. 把平台加進這份 README 開頭與[環境](#環境)的表格，再執行 `node scripts/sync.mjs`。

### Pull request

從 `develop` 開分支，pull request 也發到 `develop`。`node scripts/sync.mjs --check` 與[指令](#指令)一節的測試都要通過。回報問題或提出想法，請開 issue。

## 授權條款

[Apache License 2.0](LICENSE)。每個 `plugins/<platform>/` 目錄都放了同一份授權條款，因為各平台只會安裝自己的目錄。
