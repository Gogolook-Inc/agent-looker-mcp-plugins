# Agent Looker account dashboard: reference

This folder is for an AI agent whose host can show a page of its own: a space, a canvas, an artifact, a side panel. It holds the page Agent Looker shows inside ChatGPT, taken out of ChatGPT, so that another host can build the same dashboard with its own features.

| File | What it is |
|---|---|
| [`reference.html`](reference.html) | The whole page in one file: styles, icons, text in English and Traditional Chinese, every state. It runs as it is, on sample data |
| [`icons/`](icons) | The six line icons the page uses, as SVG files, and the Agent Looker mark (`agent-looker.png`) for the page's own icon |
| This file | What to keep, what to replace, and how to check the result |

The page shows what the tool `get_account_summary` answers and nothing else: the totals of today or of the last 7 days, up to 10 of today's checks, and the credits that are left. For everything else it sends the user to the Agent Looker web app. The fields of the tool's answer are described in [`../skills/account-summary/SKILL.md`](../skills/account-summary/SKILL.md).

Raw links, for an agent that fetches the files (`<BRANCH>` is `production` unless the user's request names another environment):

```
https://raw.githubusercontent.com/Gogolook-Inc/agent-looker-mcp-plugins/<BRANCH>/shared/dashboard/README.md
https://raw.githubusercontent.com/Gogolook-Inc/agent-looker-mcp-plugins/<BRANCH>/shared/dashboard/reference.html
https://raw.githubusercontent.com/Gogolook-Inc/agent-looker-mcp-plugins/<BRANCH>/shared/skills/account-summary/SKILL.md
```

A person who wants their agent to build it can paste this:

```
Build a page for my Agent Looker account summary. Follow
https://github.com/Gogolook-Inc/agent-looker-mcp-plugins/blob/production/shared/dashboard/README.md
exactly: same layout, colours, icons and wording as its reference.html, with live data from
the get_account_summary tool. When it is done, tell me the numbers you fetched.
```

## How to build your version

1. Read `reference.html` from top to bottom before you write anything. Open it if your host can render a page, and look at the states listed under [Preview](#preview).
2. Start from that file. Do not redesign it and do not rewrite it from a description: copy the styles, the icons and the text, and change only what the next steps name.
3. Replace `fetchSummary()` with your host's way of calling `get_account_summary`. See [Getting the data](#getting-the-data).
4. Delete the sample: `sampleSummary()`, the `PREVIEW` block and the `.sample` style. The strip at the top of the page that says "Sample data" goes away with it.
5. Set `CONFIG`: the theme of your host, the language of your user (see [Language](#language)), and whether the page needs the Refresh button.
6. Go through [Before you say it is done](#before-you-say-it-is-done).

If your host builds pages from a description and not from HTML, the description you give it is this file plus the reference: the tokens, sizes and wording below are exact values, not suggestions.

## Rules that do not bend

- **Live data only.** Every number and every row on the page comes from a `get_account_summary` answer. Never invent, estimate or hard-code one, and never leave the sample in.
- **Nothing the tool did not give.** No charts, no trends, no scores, no extra sections, no marketing text. The tool's answer has no history per day, so a chart would be made up.
- **A domain is text, not a link.** The list shows domains that were blocked or flagged. Do not make them clickable, do not open them, and do not guess the full URL from the domain.
- **Read-only.** The page changes nothing in the account. The only actions are the two switches, refresh, and links to the Agent Looker web app.
- **Only the tool's `dashboardUrl` and paths under it are linked.** Open links in a new tab or with your host's own link opener.
- **Text from the tool is written as text.** Domains, agent names and messages go in with `textContent` or your host's equivalent, never as HTML.
- **Self-contained.** No script, style, font or image is loaded from another origin.
- **Do not poll.** Calling the tool costs no credits, but every call counts against the account's rate limit, which the safety checks share. Read the data when the page opens and when the user asks.

## Getting the data

`get_account_summary` takes no arguments. `fetchSummary()` returns a Promise of the JSON part of its result, unchanged. The page handles three outcomes:

| The tool answered | What the page shows |
|---|---|
| The summary: `today`, `week`, `todayChecks`, `credits`, `dashboardUrl` | The dashboard |
| A `code`: `tool_disabled` (`reason` is `turned_off` or `not_in_contract`) or `rate_limited` | A box with the tool's own `message` (or the seconds to wait and **Try again** for `rate_limited`), and a button to the web app. Neither is an error and neither says anything about the account's checks |
| Nothing usable: the call failed, the sign-in was refused, the tool is not offered | "Couldn't load activity" with **Try again**. If data was already on the page it stays, and the top row says the refresh failed |

Hosts differ in who can call a tool:

- **The page can call tools itself.** `fetchSummary()` makes the call. This is what the ChatGPT version does. If the data is read again every time the page is opened, you may set `CONFIG.refresh` to `false`.
- **Only the agent can call tools.** The page shows a stored snapshot. See the next section; a Muse Space works this way.

A scheduled refresh, where the host has one, should be sparse: once a day is enough for a summary, and never more often than once an hour.

### When the page shows a snapshot

Some hosts do not let a page call a tool. There the page asks the agent, the agent calls `get_account_summary` in a background task and stores the answer, and the page draws what was stored. Build it like this:

- **Store the time of the call with the data**: `{ "fetchedAt": "<ISO time of the tool call>", "summary": { …the tool's JSON… } }`. `fetchSummary()` returns that object, and the page takes "Updated 5m ago" from `fetchedAt`. Never show the time of the click or of the last attempt as the time of the data. Store the JSON as data, not inside the markup.
- **Make every refresh request different.** Put a new id in the message that starts the task, each time: a timestamp in milliseconds or a UUID. A host can treat a request with the same text as one it already finished and settle it without running it. That happened in a Muse Space: the first read worked, and every refresh after it spun, showed no error and changed nothing, because each request had the same text as the first.

  ```
  Bad:   "Refresh the Agent Looker snapshot: call get_account_summary and store the result."
  Good:  "Refresh the Agent Looker snapshot: call get_account_summary and store the result. [request_id: 1798600000000-k3f9]"
  ```

- **The scheduled refresh needs the id too.** It usually sends the same message as the button and fails the same way. No path may send a fixed text.
- **A refresh that changed nothing has failed.** When the task is done, compare the new `fetchedAt` with the one the page had. If it did not move, the tool was not called. `reference.html` does this: it keeps the data and writes "Couldn't refresh" beside the time. Do not take that check out.
- **Say that it takes a while.** Starting an agent task takes time: 8 to 25 seconds was measured in Muse, while the tool itself answers in under a second. The button reads "Refreshing…" until the task is done. Do not promise the user an instant refresh, and do not call the page live: it shows the numbers as of the "Updated" time.
- **Keep `CONFIG.refresh` on `true`**, so the time and the button are on the page.

## Layout

One column, at most 768px wide and at least 280px, centred, 16px side padding, 16px between blocks. From top to bottom:

1. **Top row**: the tabs, Activity and Usage, as a pill group on the left. On the right, when the data was read ("Updated 5m ago") and an outlined **Refresh** button: the refresh icon followed by the word. The button is at the top, where it is seen without scrolling, and it always carries its word: an icon alone, or a button in the footer, is not enough. While reading it is disabled and reads "Refreshing…". In a narrow panel use `CONFIG.view = "recent"`: no tabs, the activity view alone, titled "Recent checks"; the time and the button stay on the right.
2. **Activity view**
   - A heading row: the title on the left, the **Today / 7 days** switch on the right. The switch changes which totals are shown and reads nothing again. Today is the default.
   - Three cards in one row: Scanned, Blocked, Flagged. Blocked is red and Flagged is amber only when the number is above zero.
   - One line under the cards: "Top threat: Url phishing (5)". Left out when `topThreat` is `null`.
   - The heading "Today's checks" and the list. The list is always today's, whatever the switch says: the tool has no list for the week.
   - Each row: a shield icon in the verdict's colour, the domain in monospace (or "Text check" for a text), then one muted line: agent · type · time ago. A blocked or flagged row gets one chip with its first `detailCodes` entry.
   - Guidance: "Showing 10 of 27 checks today…" when `total` is higher than `shown`, then where the rest is, then the button **See all in Agent Looker**.
3. **Usage view**: one credits card, or a box, by the four cases under [Credits](#credits); then **See usage in Agent Looker**.
4. **Footer**, above a hairline: "Read-only view" on the left; **Manage in Agent Looker** on the right.

Leave the order alone. Add to the top and bottom padding of `main` whatever your host draws over the page (a title bar, a composer); the ChatGPT version uses 40px and 160px for that reason.

## Look

Dark is the default. Light is the same page with other values. Follow your host's theme when it has one. Use these colours and no others.

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--bg` | `#070709` | `#ffffff` | Page background |
| `--card` | `rgba(13,14,17,.4)` | `#fafafa` | List rows, credits card |
| `--stat` | `rgba(13,14,17,.3)` | `#fafafa` | The three total cards |
| `--surface` | `#16181c` | `#f0f1f3` | Tab group, chips, bar track, loading blocks |
| `--fg` | `#fafafa` | `#111216` | Text |
| `--muted` | `#9b9ea5` | `#62666e` | Labels, secondary text |
| `--border` | `rgba(255,255,255,.08)` | `rgba(0,0,0,.1)` | Card and row borders, footer line |
| `--input` | `rgba(255,255,255,.12)` | `rgba(0,0,0,.16)` | Outlined buttons, selected tab, dashed boxes |
| `--accent` | `#ff634e` | `#e8492f` | Credits bar, focus ring. Nothing else |
| `--danger` | `#ff3535` | `#d92020` | Blocked |
| `--warn` | `#e6ad00` | `#a87900` | Flagged |
| `--ok` | `#61c568` | `#2f9a3a` | Safe |
| `--tab` | `rgba(255,255,255,.036)` | `#ffffff` | Selected tab fill |

- **Type**: the system sans-serif at 14px/1.45; system monospace for domains, agent names and chips. Headings 16px/600. Totals 20px/600 with tabular numbers. Labels 10px, uppercase, letter-spacing .05em, muted. Secondary lines 11px to 12px, muted. No web fonts.
- **Radius**: 12px for rows, the credits card and boxes; 8px for total cards, the tab group and outlined buttons; 6px for the switch and tab buttons; 4px for chips.
- **Borders, not shadows.** Every surface is a 1px border on a near-transparent fill. No gradients, no shadows, no illustrations, no emoji.
- **Motion**: the loading blocks pulse and the refresh icon turns while reading. Nothing else moves, and both stop under `prefers-reduced-motion`.
- **Numbers**: thousands separators (`1,234`). Times in the list are relative ("5m ago").

## Icons

The icons are 2px line drawings on a 24px grid, drawn with `currentColor`, so they take the colour of the text around them. They are shown at 16px in the list and 12px in buttons and the footer.

| File | Where | Colour |
|---|---|---|
| `icons/verdict-safe.svg` | A safe check | `--ok` |
| `icons/verdict-flagged.svg` | A flagged check | `--warn` |
| `icons/verdict-blocked.svg` | A blocked check | `--danger` |
| `icons/verdict-unknown.svg` | A verdict the page does not know | `--muted` |
| `icons/external-link.svg` | After the text of every link and button that leaves the page | The text's colour |
| `icons/refresh.svg` | Before the word on the Refresh button in the top row | The text's colour |
| `icons/agent-looker.png` | The page's own icon, where your host shows one. It is not used inside the page | |

`reference.html` carries the same drawings inline. Use these files and no other icon set; do not replace a verdict icon with a coloured dot or a word. The line icons come from [Lucide](https://lucide.dev) (ISC License).

## States

| State | What shows |
|---|---|
| Loading, nothing read yet | Pulsing blocks in place of the content. The tabs, the heading and the footer are already there |
| No checks today | The totals (all zero), then a dashed box: "No checks today" |
| Could not read | A dashed box with **Try again** |
| The tool is turned off or not in the plan | A dashed box with the tool's `message`, and **Open Agent Looker** |
| Rate limited | A dashed box: "Try again in 37 seconds." with **Try again** |
| Reading again | The data stays; the button is disabled and reads "Refreshing…" |
| Refresh failed, or came back with the same snapshot | The data stays; beside the button it reads "Couldn't refresh · Updated 12m ago" in amber |

## Credits

The Usage view follows the four cases of `credits`:

| `credits` | Who it is | What shows |
|---|---|---|
| `remaining` and `monthlyLimit` are numbers, `scope` is `personal` | A personal account | A card labelled "Plan": "940 of 1,000 left", a bar filled to what was used, "Resets Oct 10" |
| The same, `scope` is `organization` | A member with a monthly limit of their own | The same card, labelled "Your allowance" |
| `remaining` is a number, the rest is `null` | An Owner or Admin | A card labelled "Org credits": "84,210 credits left". No bar |
| `remaining` is `null`, `scope` is `organization` | A member without a limit | A box: "Shared credits" |
| `remaining` is `null`, `scope` is `personal` | The numbers could not be read | A box: "Credits unavailable" |

## Language

`reference.html` holds every string twice, in `STRINGS.en` (English) and `STRINGS.zh` (Traditional Chinese), and `CONFIG.lang` picks one. The page is in one language at a time; do not mix them and do not show both.

Pick the language in this order, and set `CONFIG.lang` to it:

1. The language the user asked for, if they named one.
2. The language the user writes to you in. A user who writes in Traditional Chinese gets `"zh"`; a user who writes in English gets `"en"`.
3. The language of your host's interface, when the host tells you.
4. Only when none of these is known: `"auto"`, which follows the browser (`zh…` gives Traditional Chinese, anything else English).

Do not leave `"auto"` in a page you build for a user whose language you know. The browser's language is a guess, and a page that an agent renders on a server may see no browser language at all.

- Use the strings as they are written. Do not reword them, and do not translate the Chinese ones yourself from the English.
- For a third language, add a set with the same keys, translate from the English, and keep the meaning and the length. For Simplified Chinese add its own set; do not show the Traditional strings to that user unchanged.
- These stay as they are in every language: "Agent Looker", "URL", tool names, agent names, domains, and detail codes. A detail code is shown humanized: `url_phishing` becomes "Url phishing".
- Numbers keep thousands separators in every language. The reset date follows the language ("Oct 10", "10月10日").
- Your own messages to the user about the page follow the same language as the page.

## What you may change

- How the data arrives and how links are opened.
- The padding that keeps the page clear of your host's own bars.
- The theme, to follow your host, and the language, to follow your user.
- `CONFIG.view`, to show the activity view alone in a narrow place.
- Markup and class names, when your host needs its own, as long as the result looks and behaves the same.

Everything else stays: the order of the blocks, the colours, the type sizes, the radii, the icons, the wording, the states, and what the page leaves out.

## Preview

`reference.html` takes these query parameters while it still runs on the sample:

| Parameter | Values |
|---|---|
| `theme` | `dark`, `light` |
| `lang` | `en`, `zh` |
| `view` | `recent` |
| `tab` | `usage` |
| `period` | `week` |
| `state` | `loading`, `empty`, `error`, `disabled`, `not_in_contract`, `rate_limited`, `stuck` (press Refresh: the snapshot does not change) |
| `credits` | `personal`, `member`, `owner`, `shared`, `unavailable` |

For example `reference.html?theme=light&tab=usage&credits=owner`.

## Before you say it is done

1. The strip "Sample data" is gone and no number from the sample is left anywhere in the page.
2. You called `get_account_summary` and the page shows that answer. Tell the user the numbers you fetched (today's and the 7 days' scanned, blocked and flagged, and the credits) so they can compare them with the page.
3. Put your page next to `reference.html`, in dark and in light: same order, same colours, same icons, same wording.
4. The switch changes the totals and not the list. The Usage tab shows the right one of the four cases for this account.
5. No domain in the list is a link.
6. The links go to the `dashboardUrl` the tool returned.
7. Press Refresh twice, one after the other, and check that the "Updated" time moves forward both times. One good first read proves nothing about refresh; the second refresh is the one that shows a request that was not run. If you can, cause a new check in between and see it arrive in the list.
8. If there is a scheduled refresh, check that path as well, not only the button.
9. The page is in the user's language, and in that language only.
10. Tell the user how the page gets new data (on opening, on the Refresh button, on a schedule), that it shows the numbers as of the "Updated" time, and how long a refresh takes on this host.
