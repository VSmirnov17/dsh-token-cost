/**
 * Host half of the Token cost plugin.
 *
 * The plugin registers one client-visible session projection, `tokenCost`. Its
 * pure fold mirrors the durable provider-reported usage samples that the
 * shipped `tokenUsage` and `sessionStats` projections read (assistant attempts,
 * final assistant messages, retries, and compaction summaries), attributing
 * each sample to the provider/model route active when it was reported. Token
 * buckets are split into peak and off-peak tariff buckets; the projection view
 * turns those buckets into money using the plugin's Config, so changing a
 * price only changes the view, never previously cached projection state.
 */

const PER_MILLION = 1_000_000
const BUCKET_KEYS = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']
const RATE_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite']
const TARIFFS = ['peak', 'offPeak']

/** Exact Fetch route on the authenticated harness connection that proxies the usage read. */
const OPENCODE_GO_USAGE_ROUTE = '/api/token-cost/opencode-go-usage'
const OPENCODE_GO_DEFAULT_BASE_URL = 'https://opencode.ai/inference/go'
const OPENCODE_GO_DEFAULT_API_KEY_ENV = 'OPENCODE_GO_API_KEY'
const OPENCODE_GO_METERS = ['rolling', 'weekly', 'monthly']
const OPENCODE_GO_CACHE_MS = 10_000
const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Official DeepSeek API prices, in USD per 1M tokens, as published on
 * https://api-docs.deepseek.com/quick_start/pricing on 2026-12-14.
 * Base rates are peak rates; `offPeak` is half price. Legacy model names are
 * aliases served and billed as Flash.
 */
const DEEPSEEK_FLASH = {
  input: 0.3,
  output: 1.2,
  cacheRead: 0.006,
  cacheWrite: 0.3,
  offPeak: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0.15 },
}

const DEEPSEEK_PRO = {
  input: 1.32,
  output: 3.96,
  cacheRead: 0.044,
  cacheWrite: 1.32,
  offPeak: { input: 0.66, output: 1.98, cacheRead: 0.022, cacheWrite: 0.66 },
}

const DEFAULT_MODEL_PRICES = {
  'deepseek-flash': DEEPSEEK_FLASH,
  'deepseek-v4.1-flash': DEEPSEEK_FLASH,
  'deepseek-v4-flash': DEEPSEEK_FLASH,
  'deepseek-v4-flash-vision-exp': DEEPSEEK_FLASH,
  'deepseek-v4-pro': DEEPSEEK_PRO,
}

/** @param {unknown} value */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function isCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** @param {unknown} value @param {string} where */
function assertRates(value, where) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`)
  for (const key of RATE_KEYS) {
    if (!Object.hasOwn(value, key)) continue
    const rate = value[key]
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0) {
      throw new Error(`${where}.${key} must be a non-negative number`)
    }
  }
}

/** @param {unknown} value @param {string} where */
function normalizePrice(value, where, base = {}) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`)
  assertRates(value, where)
  if (value.offPeak !== undefined && value.offPeak !== null) assertRates(value.offPeak, `${where}.offPeak`)

  const rates = {}
  for (const key of RATE_KEYS) {
    // A user entry for an existing model overrides only the fields it sets;
    // fields it omits inherit the default entry. A new model starts at zero.
    const candidate = Object.hasOwn(value, key) ? value[key] : base[key]
    rates[key] = typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? candidate : 0
  }

  if (value.offPeak === null) {
    // Explicitly opt out of off-peak pricing for this model.
  } else if (value.offPeak !== undefined) {
    const offPeak = {}
    for (const key of RATE_KEYS) {
      const candidate = Object.hasOwn(value.offPeak, key) ? value.offPeak[key] : rates[key]
      offPeak[key] = candidate
    }
    rates.offPeak = offPeak
  } else if (isRecord(base.offPeak)) {
    rates.offPeak = { ...base.offPeak }
  }

  return rates
}

/** Validate the OpenCode Go subscription read settings. @param {unknown} value */
function normalizeOpencodeGo(value) {
  const raw = value === undefined || value === null ? {} : value
  if (!isRecord(raw)) throw new Error('config.opencodeGo must be an object')

  const apiKeyEnv = raw.apiKeyEnv === undefined ? OPENCODE_GO_DEFAULT_API_KEY_ENV : raw.apiKeyEnv
  if (typeof apiKeyEnv !== 'string' || !CREDENTIAL_REF_PATTERN.test(apiKeyEnv)) {
    throw new Error('config.opencodeGo.apiKeyEnv must be a credential reference name')
  }

  const baseURL = raw.baseURL === undefined ? OPENCODE_GO_DEFAULT_BASE_URL : raw.baseURL
  if (typeof baseURL !== 'string' || baseURL.length === 0) {
    throw new Error('config.opencodeGo.baseURL must be a non-empty string')
  }
  let parsed
  try {
    parsed = new URL(baseURL)
  } catch {
    throw new Error('config.opencodeGo.baseURL must be an absolute URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('config.opencodeGo.baseURL must be an http(s) URL')
  }

  return { apiKeyEnv, baseURL: baseURL.replace(/\/+$/, '') }
}

/**
 * Resolve the plugin Config: defaults for the shipped DeepSeek models, user
 * overrides layered over matching default entries, and optional provider/model
 * keys such as "openrouter/deepseek-flash". Unknown or unconfigured models are
 * priced through `fallback`; without a fallback they count as unpriced tokens.
 * @param {unknown} input raw plugin Config.
 */
export function normalizeConfig(input) {
  const raw = input === undefined || input === null ? {} : input
  if (!isRecord(raw)) throw new Error('token-cost config must be an object')

  const currency = raw.currency === undefined ? '$' : raw.currency
  if (typeof currency !== 'string' || currency.length === 0) {
    throw new Error('config.currency must be a non-empty string')
  }

  const offPeakPricing = raw.offPeakPricing === undefined ? true : raw.offPeakPricing
  if (typeof offPeakPricing !== 'boolean') {
    throw new Error('config.offPeakPricing must be a boolean')
  }

  const models = {}
  for (const [key, price] of Object.entries(DEFAULT_MODEL_PRICES)) {
    models[key] = normalizePrice(price, `models.${key}`)
  }
  if (raw.models !== undefined) {
    if (!isRecord(raw.models)) throw new Error('config.models must be an object')
    for (const [key, value] of Object.entries(raw.models)) {
      if (key.length === 0) throw new Error('config.models keys must be non-empty')
      const base = Object.hasOwn(models, key) ? models[key] : {}
      models[key] = normalizePrice(value, `models.${key}`, base)
    }
  }

  let fallback = null
  if (raw.fallback !== undefined && raw.fallback !== null) {
    fallback = normalizePrice(raw.fallback, 'fallback')
  }

  const opencodeGo = normalizeOpencodeGo(raw.opencodeGo)

  return { currency, offPeakPricing, models, fallback, opencodeGo }
}

/** A Standard Schema V1 object Cordis uses for both Config validation and `parse`. */
function makeSchema(transform) {
  return {
    parse(value) {
      return transform(value)
    },
    '~standard': {
      version: 1,
      vendor: 'token-cost',
      validate(value) {
        try {
          return { value: transform(value) }
        } catch (error) {
          return {
            issues: [{ message: error instanceof Error ? error.message : String(error) }],
          }
        }
      },
    },
  }
}

/** Validated plugin configuration. Tunable values live here, not in the fold. */
export const Config = makeSchema(normalizeConfig)

/** Cordis plugin name. */
export const name = 'token-cost'
/** The session-projection registry is the plugin's purpose; without it the fiber stays pending. */
export const inject = ['sessionProjections']

/** @param {unknown} value */
function isBuckets(value) {
  return isRecord(value) && BUCKET_KEYS.every(key => isCount(value[key]))
}

/** @param {unknown} value */
function validateState(value) {
  if (!isRecord(value)) throw new Error('tokenCost state must be an object')
  if (value.route !== null) {
    if (!isRecord(value.route) || typeof value.route.provider !== 'string' || typeof value.route.model !== 'string') {
      throw new Error('tokenCost state.route must be null or { provider, model }')
    }
  }
  if (value.last !== null) {
    const last = value.last
    if (!isRecord(last) || !isCount(last.turn) || !isCount(last.step)
      || typeof last.key !== 'string' || !TARIFFS.includes(last.tariff) || !isBuckets(last.buckets)) {
      throw new Error('tokenCost state.last is malformed')
    }
  }
  if (value.currentTurn !== null && !isCount(value.currentTurn)) {
    throw new Error('tokenCost state.currentTurn must be null or a token-turn number')
  }
  for (const side of ['task', 'session']) {
    if (!isRecord(value[side])) throw new Error(`tokenCost state.${side} must be an object`)
    for (const [key, split] of Object.entries(value[side])) {
      if (!isRecord(split)) throw new Error(`tokenCost state.${side}.${key} must be an object`)
      for (const tariff of TARIFFS) {
        const bucket = split[tariff]
        if (bucket !== null && bucket !== undefined && !isBuckets(bucket)) {
          throw new Error(`tokenCost state.${side}.${key}.${tariff} is malformed`)
        }
      }
    }
  }
  if (!isRecord(value.activeCompactions)) throw new Error('tokenCost state.activeCompactions must be an object')
  for (const [id, turn] of Object.entries(value.activeCompactions)) {
    if (turn !== null && !isCount(turn)) throw new Error(`tokenCost state.activeCompactions.${id} is malformed`)
  }
  return value
}

/** @param {unknown} value */
function validateView(value) {
  if (!isRecord(value)) throw new Error('tokenCost view must be an object')
  if (typeof value.currency !== 'string') throw new Error('tokenCost view.currency must be a string')
  if (value.turn !== null && !isCount(value.turn)) throw new Error('tokenCost view.turn must be null or a number')
  if (value.provider !== null && typeof value.provider !== 'string') {
    throw new Error('tokenCost view.provider must be null or a string')
  }
  if (value.model !== null && typeof value.model !== 'string') {
    throw new Error('tokenCost view.model must be null or a string')
  }
  for (const side of ['task', 'session']) {
    const part = value[side]
    if (!isRecord(part)) throw new Error(`tokenCost view.${side} must be an object`)
    if (typeof part.cost !== 'number' || !Number.isFinite(part.cost) || part.cost < 0) {
      throw new Error(`tokenCost view.${side}.cost must be a non-negative number`)
    }
    if (!isBuckets(part.tokens)) throw new Error(`tokenCost view.${side}.tokens is malformed`)
    if (!isCount(part.totalTokens)) throw new Error(`tokenCost view.${side}.totalTokens is malformed`)
    if (!isCount(part.unpricedTokens)) throw new Error(`tokenCost view.${side}.unpricedTokens is malformed`)
  }
  return value
}

const stateSchema = makeSchema(validateState)
const viewSchema = makeSchema(validateView)

function emptyBuckets() {
  return {
    uncachedInputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  }
}

function cloneBuckets(buckets) {
  return {
    uncachedInputTokens: buckets.uncachedInputTokens,
    outputTokens: buckets.outputTokens,
    cacheReadTokens: buckets.cacheReadTokens,
    cacheWriteTokens: buckets.cacheWriteTokens,
  }
}

function bucketTotal(buckets) {
  return buckets.uncachedInputTokens + buckets.outputTokens + buckets.cacheReadTokens + buckets.cacheWriteTokens
}

function addBucketValues(left, right, sign) {
  return {
    uncachedInputTokens: Math.max(0, left.uncachedInputTokens + sign * right.uncachedInputTokens),
    outputTokens: Math.max(0, left.outputTokens + sign * right.outputTokens),
    cacheReadTokens: Math.max(0, left.cacheReadTokens + sign * right.cacheReadTokens),
    cacheWriteTokens: Math.max(0, left.cacheWriteTokens + sign * right.cacheWriteTokens),
  }
}

function addBucketsToMap(map, routeKey, tariff, buckets, sign) {
  const current = map[routeKey] ?? { peak: null, offPeak: null }
  const existing = current[tariff] ?? null
  let nextBucket
  if (sign < 0 && existing === null) {
    nextBucket = null
  } else if (existing === null) {
    nextBucket = cloneBuckets(buckets)
  } else {
    nextBucket = addBucketValues(existing, buckets, sign)
  }
  const nextEntry = { ...current, [tariff]: nextBucket && bucketTotal(nextBucket) > 0 ? nextBucket : null }
  const next = { ...map }
  if (nextEntry.peak === null && nextEntry.offPeak === null) {
    delete next[routeKey]
  } else {
    next[routeKey] = nextEntry
  }
  return next
}

function routeKey(provider, model) {
  return `${provider}\u0000${model}`
}

function parseRouteKey(key) {
  const separator = key.indexOf('\u0000')
  if (separator < 0) return ['', key]
  return [key.slice(0, separator), key.slice(separator + 1)]
}

function setRoute(state, provider, model) {
  if (state.route !== null && state.route.provider === provider && state.route.model === model) return state
  return { ...state, route: { provider, model } }
}

function advanceTurn(state, turn) {
  if (!isCount(turn)) return state
  if (state.currentTurn === null || turn > state.currentTurn) {
    return { ...state, currentTurn: turn, task: {} }
  }
  return state
}

function bucketsFromUsage(usage) {
  if (!isRecord(usage)) return null
  const input = usage.inputTokens
  const output = usage.outputTokens
  const cacheRead = usage.cacheReadTokens ?? 0
  const cacheWrite = usage.cacheWriteTokens ?? 0
  if (!isCount(input) || !isCount(output) || !isCount(cacheRead) || !isCount(cacheWrite)) return null
  return {
    uncachedInputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  }
}

function lastUsageInStream(stream) {
  if (!Array.isArray(stream)) return null
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record && record.type === 'chunk' && record.chunk && record.chunk.type === 'usage') {
      return bucketsFromUsage(record.chunk.usage)
    }
  }
  return null
}

function sampleOfEvent(event) {
  switch (event.type) {
    case 'assistant/attempt':
      return lastUsageInStream(event.data.stream)
    case 'assistant/message':
      if (event.data.usage !== undefined) return bucketsFromUsage(event.data.usage)
      return lastUsageInStream(event.data.stream)
    case 'compaction/summary':
      return bucketsFromUsage(event.data.usage)
    default:
      return null
  }
}

/**
 * DeepSeek peak hours: 01:00-04:00 and 06:00-10:00 UTC, Monday-Friday. Chinese
 * public holidays are not excluded; the plugin's README states that limit.
 * @param {number} time event timestamp in ms.
 */
function tariffAt(time) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return 'peak'
  const date = new Date(time)
  const weekday = date.getUTCDay() >= 1 && date.getUTCDay() <= 5
  const hour = date.getUTCHours()
  const peak = weekday && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10))
  return peak ? 'peak' : 'offPeak'
}

function addSample(state, turn, step, sample, route, time) {
  const provider = route !== null && typeof route.provider === 'string' ? route.provider : ''
  const model = route !== null && typeof route.model === 'string' ? route.model : ''
  const key = routeKey(provider, model)
  const tariff = tariffAt(time)
  const buckets = cloneBuckets(sample)

  let next = state
  const previous = state.last
  if (previous !== null && previous.turn === turn && previous.step === step) {
    next = {
      ...next,
      session: addBucketsToMap(next.session, previous.key, previous.tariff, previous.buckets, -1),
      task: next.currentTurn !== null && previous.turn === next.currentTurn
        ? addBucketsToMap(next.task, previous.key, previous.tariff, previous.buckets, -1)
        : next.task,
    }
  }

  next = {
    ...next,
    session: addBucketsToMap(next.session, key, tariff, buckets, 1),
    task: next.currentTurn !== null && turn === next.currentTurn
      ? addBucketsToMap(next.task, key, tariff, buckets, 1)
      : next.task,
    last: { turn, step, key, tariff, buckets },
  }
  return next
}

function applyEvent(state, event) {
  switch (event.type) {
    case 'turn/start':
      return advanceTurn(state, event.data.turn)

    case 'request/header': {
      const config = event.data.header && event.data.header.config
      if (!config || typeof config.provider !== 'string' || typeof config.model !== 'string') return state
      return setRoute(state, config.provider, config.model)
    }

    case 'request/context': {
      const { provider, model } = event.data
      if (typeof provider !== 'string' || typeof model !== 'string') return state
      return setRoute(state, provider, model)
    }

    case 'llm/retry-started': {
      const last = state.last
      if (last !== null && last.turn === event.data.turn && last.step === event.data.step) {
        return { ...state, last: null }
      }
      return state
    }

    case 'assistant/message':
    case 'assistant/attempt': {
      let next = state
      if (event.type === 'assistant/message') {
        const source = event.data.message && event.data.message.source
        if (source && source.kind === 'model'
          && typeof source.provider === 'string' && typeof source.model === 'string') {
          next = setRoute(next, source.provider, source.model)
        }
      }
      const turn = event.data.turn
      next = advanceTurn(next, turn)
      const sample = sampleOfEvent(event)
      if (sample === null) return next
      return addSample(next, turn, event.data.step, sample, next.route, event.time)
    }

    case 'compaction/start': {
      const id = event.data.compactionId
      if (typeof id !== 'string') return state
      const turn = isCount(event.data.turn) ? event.data.turn : null
      if (Object.hasOwn(state.activeCompactions, id) && state.activeCompactions[id] === turn) return state
      return {
        ...state,
        activeCompactions: { ...state.activeCompactions, [id]: turn },
      }
    }

    case 'compaction/summary': {
      const sample = sampleOfEvent(event)
      if (sample === null) return state
      const id = event.data.compactionId
      const turn = typeof id === 'string' && Object.hasOwn(state.activeCompactions, id)
        ? state.activeCompactions[id]
        : null
      const provider = typeof event.data.provider === 'string' ? event.data.provider : ''
      const model = typeof event.data.model === 'string' ? event.data.model : ''
      const key = routeKey(provider, model)
      const tariff = tariffAt(event.time)
      let next = turn === null ? state : advanceTurn(state, turn)
      return {
        ...next,
        session: addBucketsToMap(next.session, key, tariff, sample, 1),
        task: turn !== null && next.currentTurn === turn
          ? addBucketsToMap(next.task, key, tariff, sample, 1)
          : next.task,
      }
    }

    case 'compaction/end': {
      const id = event.data.compactionId
      if (typeof id !== 'string' || !Object.hasOwn(state.activeCompactions, id)) return state
      const remaining = { ...state.activeCompactions }
      delete remaining[id]
      return { ...state, activeCompactions: remaining }
    }

    default:
      return state
  }
}

function buildPriceIndex(models) {
  const index = new Map()
  for (const [key, price] of Object.entries(models)) {
    const lower = key.toLowerCase()
    index.set(lower, price)
    if (!lower.includes('/')) index.set(`*/${lower}`, price)
  }
  return index
}

function resolvePrice(index, fallback, provider, model) {
  const providerKey = typeof provider === 'string' ? provider.toLowerCase() : ''
  const modelKey = typeof model === 'string' ? model.toLowerCase() : ''
  if (providerKey !== '' && modelKey !== '') {
    const exact = index.get(`${providerKey}/${modelKey}`)
    if (exact !== undefined) return exact
  }
  if (modelKey !== '') {
    const wildcard = index.get(`*/${modelKey}`)
    if (wildcard !== undefined) return wildcard
  }
  return fallback
}

function computeSide(record, config, index) {
  const tokens = emptyBuckets()
  let cost = 0
  let unpricedTokens = 0
  for (const [key, split] of Object.entries(record)) {
    if (!isRecord(split)) continue
    const [provider, model] = parseRouteKey(key)
    const price = resolvePrice(index, config.fallback, provider, model)
    for (const tariff of TARIFFS) {
      const buckets = split[tariff]
      if (!buckets) continue
      for (const bucketKey of BUCKET_KEYS) tokens[bucketKey] += buckets[bucketKey]
      if (price === null) {
        unpricedTokens += bucketTotal(buckets)
        continue
      }
      const rates = tariff === 'offPeak' && config.offPeakPricing && isRecord(price.offPeak)
        ? price.offPeak
        : price
      cost += (
        buckets.uncachedInputTokens * rates.input
        + buckets.outputTokens * rates.output
        + buckets.cacheReadTokens * rates.cacheRead
        + buckets.cacheWriteTokens * rates.cacheWrite
      ) / PER_MILLION
    }
  }
  return { cost, tokens, totalTokens: bucketTotal(tokens), unpricedTokens }
}

function computeView(state, config, index) {
  const task = computeSide(state.task, config, index)
  const session = computeSide(state.session, config, index)
  const route = state.route
  return {
    currency: config.currency,
    turn: state.currentTurn,
    provider: route === null ? null : route.provider,
    model: route === null ? null : route.model,
    task: {
      cost: task.cost,
      tokens: task.tokens,
      totalTokens: task.totalTokens,
      unpricedTokens: task.unpricedTokens,
    },
    session: {
      cost: session.cost,
      tokens: session.tokens,
      totalTokens: session.totalTokens,
      unpricedTokens: session.unpricedTokens,
    },
  }
}

/**
 * Parse the OpenCode Go usage response into whole-number percentages. The
 * endpoint reports how much of each limit is used; remaining amounts are
 * derived by the Client. Exported for tests.
 * @param {unknown} payload
 */
export function parseOpencodeGoUsage(payload) {
  if (!isRecord(payload) || !isRecord(payload.usage)) return null
  const usage = {}
  for (const name of OPENCODE_GO_METERS) {
    const meter = payload.usage[name]
    if (!isRecord(meter)) continue
    const percent = meter.percent
    if (typeof percent !== 'number' || !Number.isFinite(percent)) continue
    usage[name] = {
      status: meter.status === 'rate-limited' ? 'rate-limited' : 'ok',
      percent: Math.min(100, Math.max(0, Math.round(percent))),
      resetsAt: typeof meter.resetsAt === 'string' && Number.isFinite(Date.parse(meter.resetsAt))
        ? meter.resetsAt
        : null,
    }
  }
  return Object.keys(usage).length === 0 ? null : usage
}

function initialState() {
  return {
    route: null,
    last: null,
    currentTurn: null,
    task: {},
    session: {},
    activeCompactions: {},
  }
}

/**
 * Build the `tokenCost` projection definition for one resolved configuration.
 * Exported for tests; `apply` registers the same definition.
 * @param {unknown} config plugin Config; normalized here too.
 */
export function createTokenCostProjection(config) {
  const resolved = normalizeConfig(config)
  const priceIndex = buildPriceIndex(resolved.models)
  const viewCache = new WeakMap()
  return {
    key: 'tokenCost',
    stateVersion: 1,
    stateSchema,
    init: initialState,
    apply: applyEvent,
    wire: {
      viewSchema,
      view(state) {
        if (viewCache.has(state)) return viewCache.get(state)
        const view = computeView(state, resolved, priceIndex)
        viewCache.set(state, view)
        return view
      },
      summary: false,
    },
  }
}

/**
 * Register the `tokenCost` unit; the registration is an effect on this
 * plugin's fiber, so unloading removes the key.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {unknown} config
 */
export async function apply(ctx, config) {
  await ctx.sessionProjections.register(createTokenCostProjection(config))

  // The subscription read is optional: profiles without the connection or
  // credential store still get the token-cost projections and the dollar pill.
  const resolved = normalizeConfig(config)
  ctx.inject(['connection', 'credentials'], (scope) => {
    const cache = { at: 0, result: null }

    async function readOpencodeGoUsage() {
      const now = Date.now()
      if (cache.result !== null && now - cache.at < OPENCODE_GO_CACHE_MS) return cache.result
      const settings = resolved.opencodeGo
      let result
      try {
        const credential = await scope.credentials.resolve(settings.apiKeyEnv)
        const token = credential && typeof credential.value === 'string' ? credential.value.trim() : ''
        if (token === '') {
          result = { ok: false, reason: 'missing-key' }
        } else {
          const response = await fetch(`${settings.baseURL}/v1/usage`, {
            headers: {
              authorization: `Bearer ${token}`,
              accept: 'application/json',
            },
            signal: AbortSignal.timeout(10_000),
          })
          if (response.status === 401) {
            result = { ok: false, reason: 'unauthorized' }
          } else if (response.status === 403) {
            result = { ok: false, reason: 'not-subscribed' }
          } else if (!response.ok) {
            result = { ok: false, reason: 'unavailable', status: response.status }
          } else {
            const usage = parseOpencodeGoUsage(await response.json())
            result = usage === null
              ? { ok: false, reason: 'malformed' }
              : { ok: true, usage }
          }
        }
      } catch {
        result = { ok: false, reason: 'unavailable' }
      }
      cache.result = result
      cache.at = Date.now()
      return result
    }

    scope.effect(() => scope.connection.fetch.register({
      path: OPENCODE_GO_USAGE_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async () => {
        const result = await readOpencodeGoUsage()
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          },
        })
      },
    }), `token-cost: GET ${OPENCODE_GO_USAGE_ROUTE}`)
  })
}
