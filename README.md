# Token cost

Adds a coin icon and an amount to the statistics row below the chat composer, visually to the right of the context-usage ring. The amount is the estimated money spent on provider-reported tokens for the current task (turn) — it reads `$0` at the start of a new task until that task reports usage. Hover it to see the session total and quota, and click it for the task, session, and quota details with input, cache-read, cache-write, and output breakdowns.

What follows in parentheses depends on the provider of the current model route:

- **`deepseek-account`** — the remaining signed-in DeepSeek account balance, for example `$0.0123 ($12.34)`. It is the total per currency of the topped-up and granted balances.
- **`opencode-go`** — the remaining [OpenCode Go](https://opencode.ai/docs/console/go/) subscription, shown as the tightest remaining limit percentage, for example `$0.0123 (64% left)`. The panel lists the 5-hour, weekly, and monthly limits with reset times. The token cost is still an estimate in dollars from configured prices.
- **Any other provider** — no parenthesized value; only the estimated dollar cost is shown. The DeepSeek account balance is never displayed for another provider.

## How it works

The Host half registers one client-visible Session projection, `tokenCost`, folded from the durable Session log — the same source of truth used by the shipped token-usage statistics:

- `assistant/attempt` and `assistant/message` usage samples, including retries (`llm/retry-started`) and replacement of a streaming sample by the final message;
- `compaction/summary` usage, attributed to that summary's route;
- route attribution from `request/header`, `request/context`, assistant message source, and compaction summary records.

The fold stores only token buckets (split per provider/model route and peak/off-peak tariff). The projection view applies prices from Config, so changing a price changes the displayed amount without rewriting the state derived from the Session log.

The plugin also reads the displayed model's provider/model route, so a Session that switches models mid-task prices each contribution with the route that reported it.

## Account balance

The Client half optionally injects the account Remote (`account/getBalance`, owner-only in the Host's access policy) and reads it only while the current model route's provider is `deepseek-account`. Cost-driven reads are coalesced and throttled to at most one per 15 seconds (a trailing read runs after the throttle window); an explicit account refresh, window focus, or the window becoming visible requests a read immediately. A read requested while account access is still unavailable runs as soon as access arrives. Reads are skipped while the account view says the user is signed out. If the account Remote or owner access is unavailable, or the user is signed out, no parentheses are added; a read that fails while signed in shows `(—)` and the panel says the balance could not be read. Loading shows `(…)`. The balance is not read from `$DEEPSEEK_API_KEY` or any inference provider; it comes from the signed-in DeepSeek account's Platform wallet.

The parenthesized figure is the total per currency of the account's topped-up (`normal_wallets`) and granted (`bonus_wallets`) balances. The panel lists the two parts as "Topped-up balance" and "Granted balance" (Russian: "Пополненный баланс" and "Предоставленный баланс") and hides the granted row when no positive granted amount exists. Each currency total is summed exactly from the decimal wallet strings and formatted with Platform Web's rules (two decimals, digit grouping, sub-cent `<0.01`, positive amounts truncated to cents; CNY uses `¥` and USD uses `$`). Balances stay in their account currencies and are not converted to the cost currency. A wallet value is not a prediction of the provider's final invoice.

A sign-in, sign-out, or account switch (`account-ui/change` with a reset or non-signed-in status) immediately clears the displayed balance and invalidates any read still in flight for the previous account, so the previous account's balance cannot publish after the switch.

## OpenCode Go subscription usage

When the current provider is `opencode-go` (DeepSeek or any other model served through an OpenCode Go subscription), the DeepSeek wallet is hidden and the plugin reads the subscription usage endpoint documented at [OpenCode Go › Usage](https://opencode.ai/docs/console/go/#usage):

```
GET https://opencode.ai/inference/go/v1/usage
Authorization: Bearer <OPENCODE_GO_API_KEY>
```

The key is resolved on the Host through the DSH credentials service as `OPENCODE_GO_API_KEY` by default, so the secret never reaches the page. The Host proxies the read through an owner-only exact Fetch route on the authenticated harness connection, `/api/token-cost/opencode-go-usage`, which works in both the Web GUI and the Desktop carrier; the Client never receives the key or talks to OpenCode directly. The response has `rolling` (5-hour), `weekly`, and `monthly` meters with `percent` used and a `resetsAt` time. The panel shows the remaining percentage for each meter and its reset time; the parenthesized pill value is the tightest remaining limit. The service response is cached for 10 seconds on the Host and the Client refreshes it at most every 15 seconds, plus on focus, visibility, and explicit account refresh.

The usage endpoint reports percentages, not dollar remaining, so the plugin shows percentages for the subscription and keeps the token cost estimate in dollars separately. The OpenCode Go subscription applies to every model on that provider, so the same meters are shown even when the selected model is not DeepSeek. If the credential is missing, OpenCode rejects the key, the key is not covered by an active subscription, or the read fails, the pill shows `(—)` and the panel explains which condition applies.

## Default prices

Default rates are USD per 1M tokens, from the official [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) page as of 2026-12-14. Base rates are peak rates; `offPeak` rates are used when `offPeakPricing` is enabled and the reporting event falls outside DeepSeek peak hours.

| Model key | Input (cache miss) | Input (cache hit) | Output |
|---|---:|---:|---:|
| `deepseek-flash` | $0.30 | $0.006 | $1.20 |
| `deepseek-v4-pro` | $1.32 | $0.044 | $3.96 |

Legacy `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are aliases priced as Flash. Off-peak rates are half the table values.

Peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday. Chinese public holidays are **not** excluded, because the plugin has no holiday calendar.

## Configuration

The bundle inserts the `token-cost` row with an empty config. Override it through your profile's `cordis.patch.yml` (or through a bundle that overrides the row). All fields are optional:

DSH's Settings form only projects native Schemastery schemas, so this plugin's `Config` is validated by Cordis but edited in `cordis.patch.yml`, not through a Settings form.

```yaml
- id: token-cost
  name: '@local/token-cost'
  config:
    currency: '$'            # any prefix, e.g. '€', '₽', 'USD '
    offPeakPricing: true     # false always uses the base (peak) rates
    models:
      deepseek-flash:        # a model id, or "provider/model"
        input: 0.30
        output: 1.20
        cacheRead: 0.006
        cacheWrite: 0.30
        offPeak:             # optional; null disables off-peak pricing for this model
          input: 0.15
          output: 0.60
          cacheRead: 0.003
          cacheWrite: 0.15
      openrouter/deepseek-v4-pro:
        input: 1.32
        output: 3.96
        cacheRead: 0.044
        cacheWrite: 1.32
    # fallback:              # optional price for otherwise unknown models;
    #   input: 0             # omit it to mark those tokens as unpriced
    #   output: 0
    #   cacheRead: 0
    #   cacheWrite: 0
    opencodeGo:              # optional; the OpenCode Go subscription usage read
      apiKeyEnv: OPENCODE_GO_API_KEY   # DSH credential reference holding the OpenCode Go key
      baseURL: https://opencode.ai/inference/go
```

Price fields omitted for an existing default model inherit that model's default; fields omitted for a new model are zero. A route matches first by `provider/model`, then by a bare model id (any provider), then by `fallback`. A route with no matching entry (and no `fallback`) is reported as unpriced tokens: the panel shows `*` and explains that the amount is incomplete. The `*` is also used when only some tokens are unpriced.

## Limitations

- **Provider billing is authoritative.** Cost amounts are estimates from provider-reported usage and configured prices; the balance is the signed-in DeepSeek account's reported wallet total. The plugin does not read invoices, discounts, taxes, or convert currencies.
- **Only logged usage is counted.** Assistant steps and compaction summaries are included. Auxiliary model calls that never enter the Session log (for example, title generation) and non-token charges (search, file parsing, speech) are excluded.
- **Peak calendar gap.** Weekday UTC windows are applied; Chinese public holidays are not excluded. If your account's rates differ, set `offPeakPricing: false` or edit the price table.
- **Granularity.** Provider usage arrives per request attempt/message; the number updates as those events land, not token by token.
- **Sub-agents and other Sessions** have their own totals. This indicator shows the Session whose composer it sits under; it does not sum child sessions.
- **Rounding.** The pill shows four decimals below 1 and two decimals at or above 1; a positive amount below 0.0001 is shown as `<0.0001`. The panel warns when partially unpriced tokens make the starred `*` amount incomplete.
- **Balance freshness.** Cost-driven balance reads are throttled to one per 15 seconds and are also refreshed on focus/window visibility or an explicit account refresh. The balance may lag behind the latest provider charge. It is hidden while signed out or without the account Remote/owner access, and shows `(—)` when a signed-in read fails.
- **Subscription scope.** Subscription usage is read only for the `opencode-go` provider and only through its documented usage endpoint; other subscription providers fall back to the dollar cost alone. The endpoint reports percentages, not remaining dollars, and the plugin does not infer a plan tier (Go, Go Plus, or Go Teams).
- **Subscription freshness.** Usage reads are cached for 10 seconds on the Host and throttled to 15 seconds on the Client; the numbers may lag behind the latest request. The usage endpoint remains the source of truth for quota when it differs from the token estimate.
- **Placement dependency.** The host has no slot after the context meter, so the pill is visually moved after it with CSS `order` inside the composer dock's flex row. This relies on the dock staying a flex row and slot wrappers staying `display: contents`; recheck placement after DSH upgrades.
