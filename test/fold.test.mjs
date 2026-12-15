import assert from 'node:assert/strict'
import { createTokenCostProjection, normalizeConfig, parseOpencodeGoUsage } from '../index.js'

const PEAK = Date.parse('2026-12-14T02:00:00Z') // Monday, inside DeepSeek peak hours
const OFF_PEAK = Date.parse('2026-12-14T12:00:00Z') // Monday, outside peak hours
const MESSAGE = (turn, step, provider, model, usage, time = PEAK) => ({
  type: 'assistant/message',
  time,
  data: {
    turn,
    step,
    message: { role: 'assistant', source: { kind: 'model', provider, model } },
    stream: [],
    ...(usage === undefined ? {} : { usage }),
  },
})
const ROUTE = (provider, model, time = PEAK) => ({
  type: 'request/header',
  time,
  data: { header: { config: { provider, model } }, reason: 'initial' },
})

function fresh(config = {}) {
  const definition = createTokenCostProjection(config)
  return { definition, state: definition.init() }
}

function apply(definition, state, event) {
  const next = definition.apply(state, event)
  definition.stateSchema.parse(next)
  return next
}

// Peak versus off-peak DeepSeek Flash rates.
{
  const { definition, state } = fresh()
  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }
  const start = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  const peak = apply(definition, start, MESSAGE(1, 1, 'deepseek', 'deepseek-flash', usage, PEAK))
  const peakView = definition.wire.view(peak)
  assert.equal(peakView.session.cost, 1.506)
  assert.equal(peakView.task.cost, 1.506)
  assert.equal(peakView.session.totalTokens, 3_000_000)

  const offPeak = apply(
    definition,
    apply(definition, start, { type: 'request/header', time: OFF_PEAK, data: { header: { config: { provider: 'deepseek', model: 'deepseek-flash' } }, reason: 'initial' } }),
    MESSAGE(1, 1, 'deepseek', 'deepseek-flash', usage, OFF_PEAK),
  )
  const offPeakView = definition.wire.view(offPeak)
  assert.equal(offPeakView.session.cost, 0.753)
}

// A streaming attempt sample is replaced by the final message sample; a retry
// starts a new contribution instead of replacing the earlier billed attempt.
{
  const { definition, state } = fresh()
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, ROUTE('deepseek', 'deepseek-flash'))
  s = apply(definition, s, {
    type: 'assistant/attempt',
    time: PEAK,
    data: {
      turn: 1,
      step: 1,
      stream: [{ type: 'chunk', time: PEAK, chunk: { type: 'usage', usage: { inputTokens: 1_000_000, outputTokens: 0 } } }],
    },
  })
  assert.equal(definition.wire.view(s).task.cost, 0.3)
  s = apply(definition, s, MESSAGE(1, 1, 'deepseek', 'deepseek-flash', { inputTokens: 1_000_000, outputTokens: 1_000_000 }))
  assert.equal(definition.wire.view(s).task.cost, 1.5)
  s = apply(definition, s, { type: 'llm/retry-started', time: PEAK, data: { turn: 1, step: 1 } })
  s = apply(definition, s, MESSAGE(1, 1, 'deepseek', 'deepseek-flash', { inputTokens: 1_000_000, outputTokens: 1_000_000 }))
  assert.equal(definition.wire.view(s).task.cost, 3)
  assert.equal(definition.wire.view(s).session.cost, 3)
}

// A new turn resets the task bucket but keeps the session bucket.
{
  const { definition, state } = fresh()
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, MESSAGE(1, 1, 'deepseek', 'deepseek-flash', { inputTokens: 1_000_000, outputTokens: 0 }))
  s = apply(definition, s, { type: 'turn/end', time: PEAK, data: { turn: 1, reason: { kind: 'completed' } } })
  assert.equal(definition.wire.view(s).task.cost, 0.3)
  s = apply(definition, s, { type: 'turn/start', time: PEAK, data: { turn: 2 } })
  assert.equal(definition.wire.view(s).task.totalTokens, 0)
  assert.equal(definition.wire.view(s).session.cost, 0.3)
  s = apply(definition, s, MESSAGE(2, 1, 'deepseek', 'deepseek-v4-pro', { inputTokens: 0, outputTokens: 1_000_000 }))
  assert.equal(definition.wire.view(s).task.cost, 3.96)
  assert.equal(definition.wire.view(s).session.cost, 0.3 + 3.96)
}

// Compaction summaries are billed to their own route and turn.
{
  const { definition, state } = fresh()
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, ROUTE('deepseek', 'deepseek-flash'))
  s = apply(definition, s, { type: 'compaction/start', time: PEAK, data: { compactionId: 'c1', turn: 1 } })
  s = apply(definition, s, {
    type: 'compaction/summary',
    time: PEAK,
    data: { compactionId: 'c1', provider: 'deepseek', model: 'deepseek-v4-pro', usage: { inputTokens: 1_000_000, outputTokens: 0 } },
  })
  assert.equal(definition.wire.view(s).task.cost, 1.32)
  s = apply(definition, s, { type: 'compaction/end', time: PEAK, data: { compactionId: 'c1', turn: 1 } })
  assert.deepEqual(s.activeCompactions, {})
  assert.equal(definition.wire.view(s).session.cost, 1.32)
}

// Unknown routes accumulate unpriced tokens; a fallback prices them.
{
  const { definition, state } = fresh()
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, MESSAGE(1, 1, 'other', 'mystery', { inputTokens: 1_000_000, outputTokens: 0 }))
  const view = definition.wire.view(s)
  assert.equal(view.session.cost, 0)
  assert.equal(view.session.unpricedTokens, 1_000_000)
  assert.equal(view.session.totalTokens, 1_000_000)

  const fallback = createTokenCostProjection({ fallback: { input: 1 } })
  assert.equal(fallback.wire.view(s).session.cost, 1)
  assert.equal(fallback.wire.view(s).session.unpricedTokens, 0)
}

// Provider-qualified keys win over bare model keys; offPeakPricing false uses
// the base rates; currency and price edits change the view without the state.
{
  const config = normalizeConfig({
    currency: '€',
    offPeakPricing: false,
    models: {
      'deepseek-flash': { input: 1 },
      'openrouter/route-model': { input: 2, output: 3 },
    },
    fallback: { input: 0.1 },
  })
  assert.equal(config.models['deepseek-flash'].input, 1)
  assert.equal(config.models['deepseek-flash'].output, 1.2)
  assert.equal(config.models['deepseek-flash'].cacheRead, 0.006)
  assert.equal(config.models['deepseek-flash'].offPeak.input, 0.15)

  const { definition, state } = fresh(config)
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, MESSAGE(1, 1, 'openrouter', 'route-model', { inputTokens: 1_000_000, outputTokens: 1_000_000 }, OFF_PEAK))
  const view = definition.wire.view(s)
  assert.equal(view.currency, '€')
  assert.equal(view.task.cost, 5)

  const cheaper = createTokenCostProjection({
    currency: '€',
    offPeakPricing: false,
    models: { 'openrouter/route-model': { input: 0.5, output: 0.5 } },
  })
  assert.equal(cheaper.wire.view(s).task.cost, 1)
}

// view() is reference-stable for one unchanged state reference.
{
  const { definition, state } = fresh()
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, MESSAGE(1, 1, 'deepseek', 'deepseek-flash', { inputTokens: 100, outputTokens: 20 }))
  const first = definition.wire.view(s)
  assert.equal(definition.wire.view(s), first)
  const ignored = apply(definition, s, { type: 'some/unrelated-event', time: PEAK, data: {} })
  assert.equal(ignored, s)
}

// The view reports the active route so the Client can choose the DeepSeek
// account balance or an external provider's subscription usage.
{
  const { definition, state } = fresh()
  assert.equal(definition.wire.view(state).provider, null)
  let s = apply(definition, state, { type: 'turn/start', time: PEAK, data: { turn: 1 } })
  s = apply(definition, s, ROUTE('opencode-go', 'deepseek-v4.1-flash'))
  s = apply(definition, s, MESSAGE(1, 1, 'opencode-go', 'deepseek-v4.1-flash', { inputTokens: 1_000_000, outputTokens: 0 }))
  const view = definition.wire.view(s)
  assert.equal(view.provider, 'opencode-go')
  assert.equal(view.model, 'deepseek-v4.1-flash')
  assert.equal(view.session.cost, 0.3)
}

// OpenCode Go usage responses: percentages are clamped to whole numbers and
// only recognized meters with a numeric percent are kept.
{
  const usage = parseOpencodeGoUsage({
    usage: {
      rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
      weekly: { status: 'rate-limited', percent: 100.4, resetsAt: '2026-11-23T00:00:00.000Z' },
      monthly: { status: 'ok', percent: -5 },
      unknown: { status: 'ok', percent: 1 },
    },
  })
  assert.deepEqual(usage, {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 0, resetsAt: null },
  })
  assert.equal(parseOpencodeGoUsage({ usage: {} }), null)
  assert.equal(parseOpencodeGoUsage({}), null)
}

// OpenCode Go read settings have safe defaults and reject bad credential names.
{
  const config = normalizeConfig({})
  assert.deepEqual(config.opencodeGo, {
    apiKeyEnv: 'OPENCODE_GO_API_KEY',
    baseURL: 'https://opencode.ai/inference/go',
  })
  const custom = normalizeConfig({ opencodeGo: { apiKeyEnv: 'MY_GO_KEY', baseURL: 'https://example.test/go/' } })
  assert.deepEqual(custom.opencodeGo, { apiKeyEnv: 'MY_GO_KEY', baseURL: 'https://example.test/go' })
  assert.throws(() => normalizeConfig({ opencodeGo: { apiKeyEnv: 'not a key' } }))
  assert.throws(() => normalizeConfig({ opencodeGo: { baseURL: 'ftp://example.test' } }))
}

console.log('token-cost fold tests passed')
