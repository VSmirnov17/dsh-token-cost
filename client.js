window.__ModuleLoader__.load({
  id: '@local/token-cost',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useRef, useState, useSyncExternalStore } = React

    const NS = 'token-cost'
    const ACCOUNT_PROVIDER = 'deepseek-account'
    const QUOTA_PROVIDER = 'opencode-go'
    const QUOTA_ENDPOINT = '/api/token-cost/opencode-go-usage'
    const QUOTA_METERS = ['rolling', 'weekly', 'monthly']

    const EN = {
      title: 'Token cost',
      task: 'Task',
      session: 'Session total',
      input: 'Input',
      cacheRead: 'Cache read',
      cacheWrite: 'Cache write',
      output: 'Output',
      unpriced: 'Some tokens use a model without a configured price, so the starred amount is incomplete.',
      note: 'Amounts are estimates from configured prices per 1M tokens, rounded for display. The provider bill may differ.',
      balance: 'Total balance',
      toppedUp: 'Topped-up balance',
      bonus: 'Granted balance',
      balanceLoading: 'Loading',
      balanceUnavailable: 'Unavailable',
      balanceNote: 'Account balance is read from your DeepSeek account and may lag behind the latest charge.',
      balanceFailedNote: 'Could not read the account balance.',
      quotaTitle: 'OpenCode Go subscription',
      quotaRolling: '5-hour limit',
      quotaWeekly: 'Weekly limit',
      quotaMonthly: 'Monthly limit',
      quotaLeft: '{percent}% left',
      quotaLoading: 'Loading',
      quotaUnavailable: 'Unavailable',
      quotaNote: 'Subscription usage is read from your OpenCode account and may lag behind the latest request.',
      quotaFailedNote: 'Could not read the OpenCode Go subscription usage.',
      quotaMissingKey: 'The OpenCode Go API key is not configured in your DSH credentials.',
      quotaUnauthorized: 'The OpenCode Go API key was rejected.',
      quotaNotSubscribed: 'The OpenCode Go subscription is not active for this key.',
      aria: 'Estimated token cost: task {task}, session {session}',
      ariaBalance: 'Estimated token cost: task {task}, session {session}, total account balance: {balance}',
      ariaQuota: 'Estimated token cost: task {task}, session {session}, OpenCode Go remaining: {quota}',
    }

    const RU = {
      title: 'Стоимость токенов',
      task: 'Задача',
      session: 'Всего за сессию',
      input: 'Ввод',
      cacheRead: 'Чтение кэша',
      cacheWrite: 'Запись кэша',
      output: 'Вывод',
      unpriced: 'У части токенов модель без настроенной цены — сумма со звёздочкой неполная.',
      note: 'Суммы рассчитаны по настроенным ценам за 1 млн токенов и округлены для показа. Счёт провайдера может отличаться.',
      balance: 'Общий баланс',
      toppedUp: 'Пополненный баланс',
      bonus: 'Предоставленный баланс',
      balanceLoading: 'Загружается',
      balanceUnavailable: 'Недоступен',
      balanceNote: 'Баланс берётся из аккаунта DeepSeek и может отставать от последнего списания.',
      balanceFailedNote: 'Не удалось прочитать баланс аккаунта.',
      quotaTitle: 'Подписка OpenCode Go',
      quotaRolling: 'Лимит на 5 часов',
      quotaWeekly: 'Недельный лимит',
      quotaMonthly: 'Месячный лимит',
      quotaLeft: 'осталось {percent}%',
      quotaLoading: 'Загружается',
      quotaUnavailable: 'Недоступно',
      quotaNote: 'Остаток подписки берётся из аккаунта OpenCode и может отставать от последних запросов.',
      quotaFailedNote: 'Не удалось прочитать остатки подписки OpenCode Go.',
      quotaMissingKey: 'Ключ API OpenCode Go не настроен в учётных данных DSH.',
      quotaUnauthorized: 'Ключ API OpenCode Go отклонён.',
      quotaNotSubscribed: 'Подписка OpenCode Go не активна для этого ключа.',
      aria: 'Примерная стоимость токенов: задача {task}, за сессию {session}',
      ariaBalance: 'Примерная стоимость токенов: задача {task}, за сессию {session}, общий баланс аккаунта: {balance}',
      ariaQuota: 'Примерная стоимость токенов: задача {task}, за сессию {session}, осталось по подписке OpenCode Go: {quota}',
    }

    const CSS = `
      .dshtc-root {
        display: inline-flex;
        order: 1;
        align-items: center;
        min-width: 0;
        max-width: 100%;
        font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
        line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
      }
      .dshtc-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        box-sizing: border-box;
        max-width: 100%;
        padding: 1px 8px;
        border: none;
        border-radius: var(--dsw-radius-sm, 6px);
        background: transparent;
        color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
        font: inherit;
        font-variant-numeric: tabular-nums;
        line-height: inherit;
        white-space: nowrap;
        cursor: pointer;
      }
      .dshtc-pill[aria-expanded='true'] {
        background: var(--dsw-alias-interactive-bg-hover);
        color: var(--dsw-alias-label-secondary);
      }
      @media (hover: hover) {
        .dshtc-pill:hover {
          background: var(--dsw-alias-interactive-bg-hover);
          color: var(--dsw-alias-label-secondary);
        }
      }
      .dshtc-icon {
        width: 14px;
        height: 14px;
        flex: none;
        display: block;
      }
      .dshtc-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .dshtc-panel {
        position: fixed;
        z-index: 1100;
        box-sizing: border-box;
        max-width: calc(100vw - 24px);
        padding: 16px;
        border: 0;
        border-radius: var(--dsw-radius-lg, 12px);
        background: var(--dsw-specific-menu, var(--dsw-alias-bg-overlay));
        backdrop-filter: var(--dsw-menu-backdrop-filter);
        --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
        color: var(--dsw-alias-label-secondary);
        box-shadow: var(--dsw-elevation-prominent);
        font-size: 12px;
        line-height: 18px;
        overflow-x: hidden;
        overflow-y: auto;
        --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
        --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
      }
      .dshtc-head {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--dsw-alias-label-primary);
        font-weight: 500;
      }
      .dshtc-rule {
        height: 1px;
        margin: 8px 0 2px;
        background: var(--dsw-alias-border-l1);
      }
      .dshtc-section {
        padding-top: 8px;
      }
      .dshtc-section + .dshtc-section {
        margin-top: 8px;
        border-top: 1px solid var(--dsw-alias-border-l1);
      }
      .dshtc-total {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .dshtc-total strong {
        color: var(--dsw-alias-label-primary);
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .dshtc-dl {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 2px 12px;
        margin: 4px 0 0;
      }
      .dshtc-dl dt {
        margin: 0;
        color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
      }
      .dshtc-dl dd {
        margin: 0;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .dshtc-warning {
        margin-top: 10px;
        color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary));
      }
      .dshtc-note {
        margin-top: 6px;
        color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
        font-size: 11px;
        line-height: 16px;
      }
      .dshtc-note + .dshtc-note {
        margin-top: 4px;
      }
    `

    function CoinIcon() {
      return h('svg', {
        className: 'dshtc-icon',
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        'aria-hidden': true,
        focusable: 'false',
      },
      h('circle', {
        cx: 8,
        cy: 8,
        r: 6.25,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
      }),
      h('path', {
        d: 'M8 4.2v7.6',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.35,
        strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M6.1 5.65h2.5a1.15 1.15 0 0 1 0 2.3H7.2a1.15 1.15 0 0 0 0 2.3h2.7',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.55,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function formatTokens(value, t) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      const scaled = (candidate) => candidate >= 100
        ? String(Math.round(candidate))
        : String(Math.round(candidate * 10) / 10)
      if (value < 1_000) return String(Math.round(value))
      if (value < 1_000_000) return t('number.thousand', { value: scaled(value / 1_000) })
      return t('number.million', { value: scaled(value / 1_000_000) })
    }

    function formatMoney(cost, currency) {
      if (!Number.isFinite(cost) || cost <= 0) return `${currency}0`
      if (cost < 0.0001) return `<${currency}0.0001`
      if (cost < 1) return `${currency}${cost.toFixed(4)}`
      return `${currency}${cost.toFixed(2)}`
    }

    function formatSide(side, currency) {
      const unpricedAll = side.totalTokens > 0 && side.cost === 0 && side.unpricedTokens === side.totalTokens
      const amount = unpricedAll ? '—' : formatMoney(side.cost, currency)
      return side.unpricedTokens > 0 ? `${amount}*` : amount
    }

    const BALANCE_REFRESH_MS = 15_000
    const BALANCE_SCALE = 12
    const BALANCE_CENT_UNITS = 10n ** BigInt(BALANCE_SCALE - 2)

    // The account service returns decimal strings. Parse them into fixed-point
    // BigInt units so summing wallets and formatting currency totals never
    // passes through binary floating point.
    function parseBalanceUnits(value) {
      let text = typeof value === 'number'
        ? String(value)
        : (typeof value === 'string' ? value.trim() : '')
      if (text === '') return null
      if (/[eE]/.test(text)) {
        const numeric = Number(text)
        if (!Number.isFinite(numeric)) return null
        text = numeric.toFixed(BALANCE_SCALE)
      }
      const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text)
      if (!match || (match[2] === '' && (match[3] ?? '') === '')) return null
      const whole = match[2] === '' ? '0' : match[2]
      const fraction = match[3] ?? ''
      const digits = `${fraction}${'0'.repeat(BALANCE_SCALE)}`.slice(0, BALANCE_SCALE)
      const units = BigInt(`${whole}${digits}`)
      return match[1] === '-' ? -units : units
    }

    function groupCents(cents) {
      const padded = cents.toString().padStart(3, '0')
      const whole = padded.slice(0, -2)
      const fraction = padded.slice(-2)
      return `${Number(whole).toLocaleString()}.${fraction}`
    }

    // Platform Web's two-decimal and sub-cent balance rules: positive amounts
    // truncate to cents, tiny positive amounts read <0.01, and negatives keep
    // at least one cent of magnitude.
    function formatBalanceUnits(units, currency) {
      if (typeof units !== 'bigint') return null
      const symbol = currency === 'CNY'
        ? '¥'
        : currency === 'USD'
          ? '$'
          : (typeof currency === 'string' && currency.length > 0 ? `${currency} ` : '')
      if (units === 0n) return `${symbol}0.00`
      if (units < 0n) {
        const absolute = -units
        if (absolute < BALANCE_CENT_UNITS) return `-${symbol}0.01`
        const cents = (absolute + (BALANCE_CENT_UNITS / 2n)) / BALANCE_CENT_UNITS
        return `-${symbol}${groupCents(cents)}`
      }
      if (units < BALANCE_CENT_UNITS) return `<${symbol}0.01`
      return `${symbol}${groupCents(units / BALANCE_CENT_UNITS)}`
    }

    function sumWallets(wallets) {
      const totals = new Map()
      if (!Array.isArray(wallets)) return totals
      for (const wallet of wallets) {
        if (!wallet || typeof wallet !== 'object') continue
        const currency = typeof wallet.currency === 'string' && wallet.currency.length > 0
          ? wallet.currency
          : 'USD'
        const units = parseBalanceUnits(wallet.balance)
        if (units === null) continue
        totals.set(currency, (totals.get(currency) ?? 0n) + units)
      }
      return totals
    }

    function formatWalletTotals(totals) {
      const parts = []
      for (const [currency, units] of totals) {
        const formatted = formatBalanceUnits(units, currency)
        if (formatted !== null) parts.push(formatted)
      }
      return parts.join(', ')
    }

    function signedInFromAccountUi(scope) {
      const accountUi = scope && typeof scope.get === 'function' ? scope.get('accountUi') : undefined
      if (!accountUi || typeof accountUi.getSnapshot !== 'function') {
        return { known: false, signedIn: null }
      }
      try {
        const snapshot = accountUi.getSnapshot()
        const view = snapshot && typeof snapshot === 'object' ? snapshot.view : undefined
        if (view === undefined || view === null) return { known: true, signedIn: null }
        return { known: true, signedIn: view.status === 'credential-stored' }
      } catch (_error) {
        return { known: false, signedIn: null }
      }
    }

    function balanceDisplay(state) {
      if (state.status === 'ready') {
        const totals = sumWallets([...state.normal, ...state.bonus])
        const text = formatWalletTotals(totals)
        return text === '' ? '—' : text
      }
      if (state.status === 'loading') return '…'
      if (state.status === 'unavailable') return '—'
      return null
    }

    function quotaMeterLabel(name, t) {
      if (name === 'rolling') return t('quotaRolling')
      if (name === 'weekly') return t('quotaWeekly')
      return t('quotaMonthly')
    }

    function remainingPercent(usage, name) {
      const meter = usage && typeof usage === 'object' ? usage[name] : null
      if (!meter || typeof meter !== 'object') return null
      const used = typeof meter.percent === 'number' && Number.isFinite(meter.percent)
        ? Math.min(100, Math.max(0, meter.percent))
        : 0
      return Math.max(0, 100 - used)
    }

    // The tightest remaining limit is the headroom left before any limit blocks
    // the subscription; the panel lists all three meters separately.
    function quotaDisplay(state, t) {
      if (state.status === 'idle' || state.status === 'loading') return '…'
      if (state.status !== 'ready' || !state.usage) return '—'
      const values = QUOTA_METERS.map((name) => remainingPercent(state.usage, name))
        .filter((value) => value !== null)
      if (values.length === 0) return '—'
      const percent = Math.round(Math.min(...values))
      return t('quotaLeft', { percent: String(percent) })
    }

    function quotaAria(state, t) {
      if (state.status === 'idle' || state.status === 'loading') return t('quotaLoading')
      if (state.status !== 'ready' || !state.usage) return t('quotaUnavailable')
      const parts = []
      for (const name of QUOTA_METERS) {
        const remaining = remainingPercent(state.usage, name)
        if (remaining === null) continue
        parts.push(`${quotaMeterLabel(name, t)}: ${Math.round(remaining)}%`)
      }
      return parts.length === 0 ? t('quotaUnavailable') : parts.join(', ')
    }

    function quotaFailureText(reason, t) {
      if (reason === 'missing-key') return t('quotaMissingKey')
      if (reason === 'unauthorized') return t('quotaUnauthorized')
      if (reason === 'not-subscribed') return t('quotaNotSubscribed')
      return t('quotaFailedNote')
    }

    function formatResetTime(iso) {
      if (typeof iso !== 'string') return null
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return null
      const now = new Date()
      const sameDay = date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth()
        && date.getDate() === now.getDate()
      try {
        return sameDay
          ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
      } catch (_error) {
        return date.toISOString().slice(0, 10)
      }
    }

    function createBalanceStore() {
      let snapshot = { status: 'idle', normal: [], bonus: [], updatedAt: 0 }
      const listeners = new Set()
      let handle = null
      let timer = null
      let inFlight = false
      let queued = false
      let queuedForce = false
      let generation = 0
      let lastAttemptAt = 0
      let wantRefresh = false

      function publish(next) {
        snapshot = next
        for (const listener of [...listeners]) listener()
      }

      function metadataFor(current) {
        const locale = current.locale && typeof current.locale.getSnapshot === 'function'
          ? (current.locale.getSnapshot().active || 'en')
          : 'en'
        const accountUi = typeof current.scope.get === 'function' ? current.scope.get('accountUi') : undefined
        if (accountUi && typeof accountUi.clientMetadata === 'function') {
          try {
            return accountUi.clientMetadata(locale)
          } catch (_error) {
            // fall through to the boot-release fallback
          }
        }
        const boot = typeof globalThis === 'object' ? globalThis.__DSH_BOOT__ : undefined
        const release = boot && typeof boot === 'object' ? boot.release : undefined
        const version = release && typeof release.version === 'string' ? release.version : 'unknown'
        return {
          version,
          locale,
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        }
      }

      function invalidate(status) {
        generation += 1
        inFlight = false
        queued = false
        queuedForce = false
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        publish({ status, normal: [], bonus: [], updatedAt: Date.now() })
      }

      async function refresh() {
        if (handle === null || inFlight) return
        const current = handle
        const account = signedInFromAccountUi(current.scope)
        if (account.known && account.signedIn !== true) {
          lastAttemptAt = Date.now()
          if (snapshot.status !== 'idle') {
            publish({ status: 'idle', normal: [], bonus: [], updatedAt: Date.now() })
          }
          return
        }
        const run = ++generation
        inFlight = true
        lastAttemptAt = Date.now()
        if (snapshot.status !== 'ready') publish({ ...snapshot, status: 'loading' })
        try {
          const result = await current.scope.remote.account.getBalance(metadataFor(current))
          if (current !== handle || run !== generation) return
          if (!result || result.ok !== true) {
            publish({ status: 'unavailable', normal: [], bonus: [], updatedAt: Date.now() })
            return
          }
          const value = result.value
          if (value === null || value === undefined) {
            // Signed out or the account grant changed without a client error;
            // hide the parenthesized balance rather than inventing a zero.
            publish({ status: 'idle', normal: [], bonus: [], updatedAt: Date.now() })
            return
          }
          if (value.status !== 'ready') {
            publish({ status: 'unavailable', normal: [], bonus: [], updatedAt: Date.now() })
            return
          }
          publish({
            status: 'ready',
            normal: Array.isArray(value.value) ? value.value : [],
            bonus: Array.isArray(value.bonusWallets) ? value.bonusWallets : [],
            updatedAt: Date.now(),
          })
        } catch (_error) {
          if (current === handle && run === generation) {
            publish({ status: 'unavailable', normal: [], bonus: [], updatedAt: Date.now() })
          }
        } finally {
          if (current === handle && run === generation) {
            inFlight = false
            if (queued) {
              const forceNext = queuedForce
              queued = false
              queuedForce = false
              requestRefresh(forceNext)
            }
          }
        }
      }

      function requestRefresh(force) {
        wantRefresh = true
        if (handle === null) return
        if (inFlight) {
          queued = true
          if (force) queuedForce = true
          return
        }
        const wait = BALANCE_REFRESH_MS - (Date.now() - lastAttemptAt)
        if (!force && wait > 0) {
          if (timer === null) {
            timer = setTimeout(() => {
              timer = null
              requestRefresh(false)
            }, wait)
          }
          return
        }
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        void refresh()
      }

      function accountChanged(state, reset) {
        const view = state && typeof state === 'object' ? state.view : undefined
        const signedIn = Boolean(view && view.status === 'credential-stored')
        if (!reset && signedIn) return
        // A credential/account change invalidates any read started for the
        // previous account and clears its displayed balance immediately.
        invalidate(signedIn ? 'loading' : 'idle')
        if (signedIn && wantRefresh) requestRefresh(true)
      }

      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() {
          return snapshot
        },
        requestRefresh,
        accountChanged,
        attach(scope, locale) {
          if (handle !== null) return
          handle = { scope, locale }
          if (wantRefresh) requestRefresh(true)
        },
        detach() {
          if (handle === null) return
          handle = null
          invalidate('idle')
        },
      }
    }

    function createQuotaStore() {
      let snapshot = { status: 'idle', usage: null, reason: null, updatedAt: 0 }
      const listeners = new Set()
      let timer = null
      let inFlight = false
      let queued = false
      let queuedForce = false
      let generation = 0
      let lastAttemptAt = 0

      function publish(next) {
        snapshot = next
        for (const listener of [...listeners]) listener()
      }

      async function refresh() {
        if (inFlight) return
        const run = ++generation
        inFlight = true
        lastAttemptAt = Date.now()
        if (snapshot.status !== 'ready') publish({ ...snapshot, status: 'loading', reason: null })
        try {
          const response = await fetch(QUOTA_ENDPOINT, {
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (run !== generation) return
          if (!response.ok) {
            publish({ status: 'unavailable', usage: null, reason: 'unavailable', updatedAt: Date.now() })
            return
          }
          const body = await response.json().catch(() => null)
          if (run !== generation) return
          if (body && body.ok === true && body.usage && typeof body.usage === 'object') {
            publish({ status: 'ready', usage: body.usage, reason: null, updatedAt: Date.now() })
            return
          }
          const reason = body && typeof body.reason === 'string' ? body.reason : 'unavailable'
          publish({ status: 'unavailable', usage: null, reason, updatedAt: Date.now() })
        } catch (_error) {
          if (run === generation) {
            publish({ status: 'unavailable', usage: null, reason: 'unavailable', updatedAt: Date.now() })
          }
        } finally {
          if (run === generation) {
            inFlight = false
            if (queued) {
              const forceNext = queuedForce
              queued = false
              queuedForce = false
              requestRefresh(forceNext)
            }
          }
        }
      }

      function requestRefresh(force) {
        if (inFlight) {
          queued = true
          if (force) queuedForce = true
          return
        }
        const wait = BALANCE_REFRESH_MS - (Date.now() - lastAttemptAt)
        if (!force && wait > 0) {
          if (timer === null) {
            timer = setTimeout(() => {
              timer = null
              requestRefresh(false)
            }, wait)
          }
          return
        }
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        void refresh()
      }

      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() {
          return snapshot
        },
        requestRefresh,
      }
    }

    const balanceStore = createBalanceStore()
    const quotaStore = createQuotaStore()

    function CostRow({ label, value }) {
      return h(React.Fragment, null,
        h('dt', null, label),
        h('dd', null, value))
    }

    function CostSection({ title, total, side, t }) {
      const tokens = side.tokens
      return h('section', { className: 'dshtc-section' },
        h('div', { className: 'dshtc-total' },
          h('span', null, title),
          h('strong', null, total)),
        h('dl', { className: 'dshtc-dl' },
          h(CostRow, { label: t('input'), value: formatTokens(tokens.uncachedInputTokens, t) }),
          h(CostRow, { label: t('cacheRead'), value: formatTokens(tokens.cacheReadTokens, t) }),
          tokens.cacheWriteTokens !== 0
            ? h(CostRow, { label: t('cacheWrite'), value: formatTokens(tokens.cacheWriteTokens, t) })
            : null,
          h(CostRow, { label: t('output'), value: formatTokens(tokens.outputTokens, t) })))
    }

    function BalanceSection({ state, t }) {
      if (state.status === 'idle') return null
      const ready = state.status === 'ready'
      const totals = ready ? sumWallets([...state.normal, ...state.bonus]) : new Map()
      const normal = ready ? sumWallets(state.normal) : new Map()
      const bonus = ready ? sumWallets(state.bonus) : new Map()
      const totalText = ready
        ? (formatWalletTotals(totals) || '—')
        : state.status === 'loading'
          ? t('balanceLoading')
          : t('balanceUnavailable')
      const bonusPositive = [...bonus.values()].some(value => value > 0n)
      const hasBreakdown = ready && (normal.size > 0 || bonusPositive)
      return h('section', { className: 'dshtc-section' },
        h('div', { className: 'dshtc-total' },
          h('span', null, t('balance')),
          h('strong', null, totalText)),
        hasBreakdown
          ? h('dl', { className: 'dshtc-dl' },
            normal.size > 0
              ? h(CostRow, { label: t('toppedUp'), value: formatWalletTotals(normal) || '—' })
              : null,
            bonusPositive
              ? h(CostRow, { label: t('bonus'), value: formatWalletTotals(bonus) || '—' })
              : null)
          : null)
    }

    function QuotaSection({ state, t }) {
      if (state.status === 'idle') return null
      const ready = state.status === 'ready' && state.usage
      const totalText = ready
        ? quotaDisplay(state, t)
        : state.status === 'loading'
          ? t('quotaLoading')
          : t('quotaUnavailable')
      const rows = []
      if (ready) {
        for (const name of QUOTA_METERS) {
          const remaining = remainingPercent(state.usage, name)
          if (remaining === null) continue
          const meter = state.usage[name]
          const reset = formatResetTime(meter && meter.resetsAt)
          const left = t('quotaLeft', { percent: String(Math.round(remaining)) })
          rows.push(h(CostRow, {
            key: name,
            label: quotaMeterLabel(name, t),
            value: reset === null ? left : `${left} · ${reset}`,
          }))
        }
      }
      return h('section', { className: 'dshtc-section' },
        h('div', { className: 'dshtc-total' },
          h('span', null, t('quotaTitle')),
          h('strong', null, totalText)),
        rows.length > 0 ? h('dl', { className: 'dshtc-dl' }, rows) : null)
    }

    function TokenCostPill({ useProjection, useDocumentPortal, t, sessionId }) {
      const view = useProjection('tokenCost')
      const Portal = useDocumentPortal()
      const balanceState = useSyncExternalStore(balanceStore.subscribe, balanceStore.getSnapshot)
      const quotaState = useSyncExternalStore(quotaStore.subscribe, quotaStore.getSnapshot)
      const panelId = useId()
      const [open, setOpen] = useState(false)
      const [position, setPosition] = useState(null)
      const rootRef = useRef(null)
      const buttonRef = useRef(null)
      const panelRef = useRef(null)
      const hasTokens = Boolean(view && view.session && view.session.totalTokens > 0)
      const costSignature = hasTokens && view && view.session
        ? `${view.session.totalTokens}:${view.session.cost}:${view.session.unpricedTokens}`
        : ''
      const accountMode = Boolean(view && view.provider === ACCOUNT_PROVIDER)
      const quotaMode = Boolean(view && view.provider === QUOTA_PROVIDER)

      useEffect(() => {
        setOpen(false)
        setPosition(null)
      }, [sessionId])

      useEffect(() => {
        if (hasTokens && accountMode) balanceStore.requestRefresh(false)
      }, [hasTokens, accountMode, costSignature])

      useEffect(() => {
        if (hasTokens && quotaMode) quotaStore.requestRefresh(false)
      }, [hasTokens, quotaMode, costSignature])

      useEffect(() => {
        if (!hasTokens) return undefined
        const onFocus = () => {
          if (accountMode) balanceStore.requestRefresh(true)
          if (quotaMode) quotaStore.requestRefresh(true)
        }
        const onVisibility = () => {
          if (document.visibilityState !== 'visible') return
          if (accountMode) balanceStore.requestRefresh(true)
          if (quotaMode) quotaStore.requestRefresh(true)
        }
        window.addEventListener('focus', onFocus)
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          window.removeEventListener('focus', onFocus)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [hasTokens, accountMode, quotaMode])

      useEffect(() => {
        if (!hasTokens && open) setOpen(false)
      }, [hasTokens, open])

      useEffect(() => {
        if (!open) return undefined

        const updatePosition = () => {
          const button = buttonRef.current
          if (!button) return
          const rect = button.getBoundingClientRect()
          const width = Math.min(320, Math.max(160, window.innerWidth - 24))
          const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))
          const bottom = Math.max(12, window.innerHeight - rect.top + 8)
          const maxHeight = Math.max(120, Math.min(420, rect.top - 24))
          setPosition({ left, bottom, width, maxHeight })
        }

        const onPointerDown = (event) => {
          const target = event.target
          if (rootRef.current && rootRef.current.contains(target)) return
          if (panelRef.current && panelRef.current.contains(target)) return
          setOpen(false)
        }
        // Keyboard activation of a sibling dialog fires click without
        // pointerdown. Capture-phase click closes this dialog before that
        // sibling opens, matching the host statistics dialogs.
        const onClick = (event) => {
          const target = event.target
          if (rootRef.current && rootRef.current.contains(target)) return
          if (panelRef.current && panelRef.current.contains(target)) return
          setOpen(false)
        }

        updatePosition()
        window.addEventListener('resize', updatePosition)
        window.addEventListener('scroll', updatePosition, true)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('click', onClick, true)
        return () => {
          window.removeEventListener('resize', updatePosition)
          window.removeEventListener('scroll', updatePosition, true)
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('click', onClick, true)
        }
      }, [open, view, balanceState, quotaState])

      if (!view || !view.session || view.session.totalTokens === 0) return null

      const task = view.task
      const session = view.session
      const currency = view.currency || '$'
      const taskText = formatSide(task, currency)
      const sessionText = formatSide(session, currency)
      // The value always means the current (or last finished) task. Never
      // swap it to the session total without changing the label: a new task
      // legitimately reads $0 until its first provider usage sample lands.
      const primaryText = taskText
      const balanceText = accountMode ? balanceDisplay(balanceState) : null
      const quotaText = quotaMode ? quotaDisplay(quotaState, t) : null
      const pillText = balanceText !== null
        ? `${primaryText} (${balanceText})`
        : quotaText !== null
          ? `${primaryText} (${quotaText})`
          : primaryText
      const balanceAriaText = !accountMode
        ? null
        : balanceState.status === 'loading'
          ? t('balanceLoading')
          : balanceState.status === 'unavailable'
            ? t('balanceUnavailable')
            : balanceText
      const ariaLabel = quotaMode
        ? t('ariaQuota', { task: taskText, session: sessionText, quota: quotaAria(quotaState, t) })
        : balanceAriaText === null
          ? t('aria', { task: taskText, session: sessionText })
          : t('ariaBalance', { task: taskText, session: sessionText, balance: balanceAriaText })

      const panel = open && position
        ? h(Portal, {
          onKeyDown: (event) => {
            if (event.key === 'Escape') setOpen(false)
          },
        },
          h('div', {
            ref: panelRef,
            id: panelId,
            className: 'dshtc-panel',
            role: 'dialog',
            'aria-label': t('title'),
            tabIndex: -1,
            style: position,
          },
          h('div', { className: 'dshtc-head' },
            h(CoinIcon),
            h('span', null, t('title'))),
          h('div', { className: 'dshtc-rule' }),
          h(CostSection, { title: t('task'), total: taskText, side: task, t }),
          h(CostSection, { title: t('session'), total: sessionText, side: session, t }),
          accountMode ? h(BalanceSection, { state: balanceState, t }) : null,
          quotaMode ? h(QuotaSection, { state: quotaState, t }) : null,
          (task.unpricedTokens > 0 || session.unpricedTokens > 0)
            ? h('div', { className: 'dshtc-warning', role: 'status' }, t('unpriced'))
            : null,
          h('div', { className: 'dshtc-note' }, t('note')),
          accountMode
            ? (balanceState.status === 'unavailable'
              ? h('div', { className: 'dshtc-note' }, t('balanceFailedNote'))
              : balanceState.status !== 'idle'
                ? h('div', { className: 'dshtc-note' }, t('balanceNote'))
                : null)
            : quotaMode
              ? (quotaState.status === 'unavailable'
                ? h('div', { className: 'dshtc-note' }, quotaFailureText(quotaState.reason, t))
                : quotaState.status !== 'idle'
                  ? h('div', { className: 'dshtc-note' }, t('quotaNote'))
                  : null)
              : null))
        : null

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('span', { className: 'dshtc-root', ref: rootRef },
          h('button', {
            ref: buttonRef,
            type: 'button',
            className: 'dshtc-pill',
            title: ariaLabel,
            'aria-label': ariaLabel,
            'aria-haspopup': 'dialog',
            'aria-controls': open ? panelId : undefined,
            'aria-expanded': open,
            onClick: () => { setOpen((value) => !value) },
          },
          h(CoinIcon),
          h('span', { className: 'dshtc-label' }, pillText)),
          panel))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', EN))
        ctx.effect(() => ctx.locale.register(NS, 'ru', RU))
        // The account Remote is optional: without a signed-in DeepSeek account
        // (or without the account feature) the cost pill still works, just
        // without the parenthesized balance.
        ctx.inject(['remote', 'remote.account', 'remoteAccess'], (scope) => {
          scope.effect(() => scope.remoteAccess.whenAccess('account/getBalance', () => {
            balanceStore.attach(scope, ctx.locale)
            return () => balanceStore.detach()
          }), 'token-cost: account balance')
          // Account settings publish explicit refreshes and account-state
          // changes; follow them so a top-up or sign-in updates the balance.
          scope.on('account-ui/refresh', () => { balanceStore.requestRefresh(true) })
          scope.on('account-ui/change', (state, reset) => { balanceStore.accountChanged(state, reset) })
        })
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'token-cost',
          order: 2,
          locale: NS,
        }, TokenCostPill))
      },
    }
  },
})
