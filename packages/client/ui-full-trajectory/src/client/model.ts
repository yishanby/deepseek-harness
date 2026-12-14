/** Event stream -> Turn -> Step model builder, formatters, and search/filter predicates. */

import type { SessionEventLikeEntry } from '@deepseek-ai/dsh-api-session-controller/client'
import type { FullTrajectoryKey } from './locales.ts'

/** Filter chip identifier for the Full Trajectory toolbar. */
export type FullTrajectoryFilter =
  | 'all'
  | 'system'
  | 'toolsCatalog'
  | 'reasoning'
  | 'output'
  | 'toolCalls'
  | 'errors'

/** Token usage counters accumulated per step, turn, and session. */
export interface UsageTotals {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens: number
}

/** Arbitrary record shape used for dynamically inspected session event payloads. */
type LooseRecord = Record<string, unknown>

/** One tool descriptor from a `request/header` event. */
export interface AvailableToolInfo {
  name: string
  description?: string
  parameters?: unknown
}

/** One system prompt update recorded inside a step. */
export interface SystemDeltaRecord {
  seq: number
  time: number
  text: string
  reset: boolean
  surfaceOp: unknown
  source: LooseRecord | undefined
}

/** One user, steering, context, developer, or system input message. */
export interface InputMessageRecord {
  seq: number
  time: number
  kind: 'user' | 'steering' | 'context' | 'developer' | 'system'
  text: string
  source: LooseRecord | undefined
}

/** One tool call (or nested PTC sub-call) paired with its result. */
export interface ToolCallRecord {
  callId: string
  name: string
  argsRaw: string
  callSeq: number | null
  callTime: number | null
  resultSeq: number | null
  resultTime: number | null
  status: 'preparing' | 'running' | 'ok' | 'error'
  resultText: string
  isError: boolean
  error: { code?: string; message?: string } | null
  subCalls: ToolCallRecord[]
}

/** One LLM retry event attached to a step. */
export interface RetryRecord {
  seq: number
  time: number
  type: string
  retry: number | undefined
  maxRetries: number | undefined
  delayMs: number | undefined
  message: string
  code: string | undefined
}

/** One LLM attempt record attached to a step. */
export interface AttemptRecord {
  seq: number
  time: number
  streamLen: number
}

/** One uncategorized session event retained for inspection. */
export interface OtherEventRecord {
  seq: number
  time: number
  type: string
  data: LooseRecord
}

/** One Turn end reason payload. */
export interface TurnEndReason {
  kind?: string
  error?: { code?: string; message?: string }
}

/** One Step inside a Turn. */
export interface FullTrajectoryStep {
  key: string
  turn: number | null
  step: number
  startSeq: number
  startTime: number
  endTime: number | null
  completedTime: number | null
  firstTokenTime: number | null
  status: string
  interrupted: boolean
  systemPrompt: string
  systemPromptUpdated: boolean
  systemDeltas: SystemDeltaRecord[]
  contextDeltas: InputMessageRecord[]
  requestConfig: { model?: string } | null
  providerMetadata?: { model?: string }
  availableTools: AvailableToolInfo[]
  toolsChanged: boolean
  requestHeaderReason: string | null
  reasoningBlocks: string[]
  textBlocks: string[]
  otherBlocks: unknown[]
  isStreaming: boolean
  toolCalls: ToolCallRecord[]
  retries: RetryRecord[]
  attempts: AttemptRecord[]
  otherEvents: OtherEventRecord[]
  usage: Partial<UsageTotals> | null
}

/** One Turn (or turn-less session event group). */
export interface FullTrajectoryTurn {
  key: string
  turn: number | null
  startSeq: number
  startTime: number
  endTime: number | null
  status: string
  endReason: TurnEndReason | null
  inputs: InputMessageRecord[]
  steps: FullTrajectoryStep[]
  stepMap: Map<string, FullTrajectoryStep>
  otherEvents: OtherEventRecord[]
  usage: UsageTotals
  hasUsage: boolean
  toolCallCount: number
  errorCount: number
}

/** Complete assembled trajectory model for one Session event window. */
export interface FullTrajectoryModel {
  turns: FullTrajectoryTurn[]
  totals: {
    turns: number
    steps: number
    toolCalls: number
    usage: UsageTotals
    hasUsage: boolean
    durationMs: number
  }
}

/** Translation callback signature matching `ctx.locale.bind(NS)`. */
export type FullTrajectoryTranslate = (
  key: FullTrajectoryKey,
  params?: Record<string, string | number>,
) => string

interface LiveBlockBuffer {
  type: string
  text: string
  callId: string
  name: string
  args: string
}

interface LiveStepBuffer {
  turn: number
  step: number
  time: number
  seq: number
  firstTokenTime: number | null
  blocks: (LiveBlockBuffer | undefined)[]
  settled: boolean
}

function asRecord(value: unknown): LooseRecord | undefined {
  return value !== null && typeof value === 'object' ? (value as LooseRecord) : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Format millisecond durations into a compact human-readable string. */
export function formatDuration(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`
  const mins = Math.floor(ms / 60000)
  const secs = ((ms % 60000) / 1000).toFixed(1)
  return `${mins}m ${secs}s`
}

/** Format finite numbers with locale thousands separators. */
export function formatNumber(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return n.toLocaleString()
}

/** Format epoch millisecond timestamps as 24-hour HH:MM:SS. */
export function formatTime(ts: number | null | undefined): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
  try {
    const d = new Date(ts)
    return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return ''
  }
}

/** Compute cache hit percentage [0, 100] when cache counters are present. */
export function computeCacheHitRate(usage: Partial<UsageTotals> | null | undefined): number | null {
  if (!usage) return null
  const input = typeof usage.inputTokens === 'number' ? usage.inputTokens : 0
  const cacheRead = typeof usage.cacheReadTokens === 'number' ? usage.cacheReadTokens : 0
  const cacheWrite = typeof usage.cacheWriteTokens === 'number' ? usage.cacheWriteTokens : 0
  if (cacheRead <= 0 && cacheWrite <= 0) return null
  const denom = Math.max(input, cacheRead + cacheWrite)
  if (denom <= 0) return null
  return Math.min(100, (cacheRead / denom) * 100)
}

/** Safe JSON stringification that falls back to `String(val)`. */
export function safeJson(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}

/** Pretty-print a JSON string when valid, returning the original string otherwise. */
export function prettyJsonString(str: unknown): string {
  if (typeof str !== 'string') return safeJson(str)
  const trimmed = str.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      return str
    }
  }
  return str
}

/** Extract readable text from string or structured content blocks. */
export function extractContentText(content: unknown): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return safeJson(content)
  const parts: string[] = []
  for (const item of content) {
    const block = asRecord(item)
    if (!block) continue
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    } else if (block.type === 'reasoning' && typeof block.text === 'string') {
      parts.push(`[reasoning] ${block.text}`)
    } else if (block.type === 'image') {
      const att = asRecord(block.attachment)
      const name = asString(att?.name) || asString(att?.mediaType) || asString(att?.id)
      parts.push(`[image${name ? `: ${name}` : ''}]`)
    } else if (block.type === 'tool-call') {
      parts.push(`[tool-call: ${asString(block.name) ?? ''}]`)
    } else {
      parts.push(safeJson(block))
    }
  }
  return parts.join('\n')
}

/** Produce a localized label for a message source descriptor. */
export function describeSource(source: LooseRecord | undefined, t: FullTrajectoryTranslate): string {
  if (!source) return t('msg.user')
  const kind = asString(source.kind)
  if (kind === 'human' || kind === 'user') return t('msg.user')
  if (kind === 'steering') return t('msg.steering')
  if (kind === 'skill-invocation') return `${t('msg.context')} · skill:${asString(source.name) ?? ''}`
  if (kind === 'agent-instructions') return `${t('msg.context')} · instructions`
  if (kind === 'session-reference') return `${t('msg.context')} · recall`
  if (kind === 'goal-continuation') return `${t('msg.context')} · goal`
  if (kind) return `${t('msg.context')} · ${kind}`
  return t('msg.context')
}

function isContextMessage(source: LooseRecord | undefined): boolean {
  if (!source) return false
  const kind = asString(source.kind)
  return typeof kind === 'string' && kind !== 'human' && kind !== 'user'
}

function extractFirstTokenTime(stream: unknown): number | null {
  if (!Array.isArray(stream)) return null
  for (const item of stream) {
    const rec = asRecord(item)
    if (!rec) continue
    const c = asRecord(rec.chunk) ?? rec
    const type = asString(c.type)
    if (
      type === 'text-delta'
      || type === 'reasoning-delta'
      || type === 'tool-call-delta'
      || type === 'tool-call-start'
    ) {
      const time = asNumber(rec.time)
      if (time !== undefined) return time
    }
  }
  return null
}

function emptyUsage(): UsageTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
  }
}

function parseUsage(raw: unknown): Partial<UsageTotals> | null {
  const u = asRecord(raw)
  if (!u) return null
  return {
    inputTokens: asNumber(u.inputTokens),
    outputTokens: asNumber(u.outputTokens),
    cacheReadTokens: asNumber(u.cacheReadTokens),
    cacheWriteTokens: asNumber(u.cacheWriteTokens),
    reasoningTokens: asNumber(u.reasoningTokens),
  }
}

function accumulateUsage(acc: UsageTotals, u: Partial<UsageTotals> | null | undefined): UsageTotals {
  if (!u) return acc
  return {
    inputTokens: acc.inputTokens + (u.inputTokens ?? 0),
    outputTokens: acc.outputTokens + (u.outputTokens ?? 0),
    cacheReadTokens: acc.cacheReadTokens + (u.cacheReadTokens ?? 0),
    cacheWriteTokens: acc.cacheWriteTokens + (u.cacheWriteTokens ?? 0),
    reasoningTokens: acc.reasoningTokens + (u.reasoningTokens ?? 0),
  }
}

function parseErrorInfo(raw: unknown): { code?: string; message?: string } | null {
  const err = asRecord(raw)
  if (!err) return null
  return {
    code: asString(err.code),
    message: asString(err.message),
  }
}

/**
 * Fold a contiguous Session event window into a Turn -> Step model.
 * Transient `assistant/live-chunk` streaming fragments are aggregated into the
 * owning Step's live reasoning/output/tool-call preview without emitting raw rows.
 */
export function buildFullTrajectoryModel(entries: readonly SessionEventLikeEntry[]): FullTrajectoryModel {
  const turns: FullTrajectoryTurn[] = []
  const turnMap = new Map<string, FullTrajectoryTurn>()
  let currentTurn: FullTrajectoryTurn | null = null
  let currentStep: FullTrajectoryStep | null = null

  let effectiveSystemText = ''
  let effectiveSystemSeq: number | null = null
  let effectiveTools: AvailableToolInfo[] = []
  let effectiveConfig: { model?: string } | null = null
  let effectiveToolsSig = ''

  const callIndex = new Map<string, ToolCallRecord>()
  const liveBuffers = new Map<string, LiveStepBuffer>()

  function ensureTurn(turnNum: number | null | undefined, time: number, seq: number): FullTrajectoryTurn {
    const key = turnNum === null || turnNum === undefined ? 'session' : String(turnNum)
    let turn = turnMap.get(key)
    if (!turn) {
      turn = {
        key,
        turn: turnNum === null || turnNum === undefined ? null : turnNum,
        startSeq: seq,
        startTime: time,
        endTime: null,
        status: turnNum === null || turnNum === undefined ? 'session' : 'running',
        endReason: null,
        inputs: [],
        steps: [],
        stepMap: new Map(),
        otherEvents: [],
        usage: emptyUsage(),
        hasUsage: false,
        toolCallCount: 0,
        errorCount: 0,
      }
      turnMap.set(key, turn)
      turns.push(turn)
    }
    return turn
  }

  function ensureStep(turnObj: FullTrajectoryTurn, stepNum: number, time: number, seq: number): FullTrajectoryStep {
    const sKey = String(stepNum)
    let step = turnObj.stepMap.get(sKey)
    if (!step) {
      step = {
        key: `${turnObj.key}:step:${sKey}`,
        turn: turnObj.turn,
        step: stepNum,
        startSeq: seq,
        startTime: time,
        endTime: null,
        completedTime: null,
        firstTokenTime: null,
        status: 'running',
        interrupted: false,
        systemPrompt: effectiveSystemText,
        systemPromptUpdated: false,
        systemDeltas: [],
        contextDeltas: [],
        requestConfig: effectiveConfig,
        availableTools: effectiveTools,
        toolsChanged: false,
        requestHeaderReason: null,
        reasoningBlocks: [],
        textBlocks: [],
        otherBlocks: [],
        isStreaming: false,
        toolCalls: [],
        retries: [],
        attempts: [],
        otherEvents: [],
        usage: null,
      }
      turnObj.stepMap.set(sKey, step)
      turnObj.steps.push(step)
    }
    return step
  }

  function getTargetStepForSeq(
    turnHint: number | undefined,
    stepHint: number | undefined,
    time: number,
    seq: number,
  ): FullTrajectoryStep | null {
    if (typeof turnHint === 'number' && typeof stepHint === 'number') {
      const tObj = ensureTurn(turnHint, time, seq)
      return ensureStep(tObj, stepHint, time, seq)
    }
    return currentStep
  }

  for (const entry of entries) {
    if (!entry || !entry.event) continue

    // 1. Transient streaming fragments
    if (entry.type === 'transient' || entry.event.type === 'assistant/live-chunk') {
      const ev = entry.event
      const d = asRecord(ev.data)
      const turnNum = asNumber(d?.turn)
      const stepNum = asNumber(d?.step)
      if (turnNum === undefined || stepNum === undefined) continue
      const bufKey = `${turnNum}:${stepNum}`
      let buf = liveBuffers.get(bufKey)
      if (!buf) {
        buf = {
          turn: turnNum,
          step: stepNum,
          time: ev.time,
          seq: ev.seq,
          firstTokenTime: null,
          blocks: [],
          settled: false,
        }
        liveBuffers.set(bufKey, buf)
      }
      const chunk = asRecord(d?.chunk)
      if (chunk) {
        const idx = asNumber(chunk.index) ?? 0
        const chunkType = asString(chunk.type)
        if (chunkType === 'block-start') {
          buf.blocks[idx] = {
            type: asString(chunk.blockType) ?? 'text',
            text: '',
            callId: '',
            name: '',
            args: '',
          }
        } else if (chunkType === 'text-delta' || chunkType === 'text') {
          buf.blocks[idx] ??= { type: 'text', text: '', callId: '', name: '', args: '' }
          buf.blocks[idx]!.text += asString(chunk.delta) ?? asString(chunk.text) ?? ''
          if (buf.firstTokenTime === null) buf.firstTokenTime = ev.time
        } else if (chunkType === 'reasoning-delta' || chunkType === 'reasoning') {
          buf.blocks[idx] ??= { type: 'reasoning', text: '', callId: '', name: '', args: '' }
          buf.blocks[idx]!.text += asString(chunk.delta) ?? asString(chunk.text) ?? ''
          if (buf.firstTokenTime === null) buf.firstTokenTime = ev.time
        } else if (chunkType === 'tool-call-start') {
          buf.blocks[idx] = {
            type: 'tool-call',
            text: '',
            callId: String(chunk.id ?? chunk.callId ?? ''),
            name: String(chunk.name ?? ''),
            args: '',
          }
          if (buf.firstTokenTime === null) buf.firstTokenTime = ev.time
        } else if (chunkType === 'tool-call-delta') {
          buf.blocks[idx] ??= { type: 'tool-call', text: '', callId: '', name: '', args: '' }
          buf.blocks[idx]!.args += asString(chunk.delta) ?? asString(chunk.argumentsDelta) ?? ''
          if (buf.firstTokenTime === null) buf.firstTokenTime = ev.time
        }
      }
      continue
    }

    // 2. Durable session events
    const ev = entry.event
    const type: string = ev.type
    const data = asRecord(ev.data) ?? {}
    const seq = ev.seq
    const time = ev.time
    const dataTurn = asNumber(data.turn)
    const dataStep = asNumber(data.step)

    if (type === 'turn/start') {
      currentTurn = ensureTurn(dataTurn, time, seq)
      currentTurn.startTime = time
      currentTurn.status = 'running'
      currentStep = null
      continue
    }

    if (type === 'turn/end') {
      const tObj = ensureTurn(dataTurn, time, seq)
      tObj.endTime = time
      const reasonRec = asRecord(data.reason)
      const reasonKind = asString(reasonRec?.kind) ?? 'completed'
      tObj.status = reasonKind
      tObj.endReason = reasonRec
        ? { kind: reasonKind, error: parseErrorInfo(reasonRec.error) ?? undefined }
        : null
      if (reasonKind === 'error') tObj.errorCount += 1
      if (currentTurn === tObj) {
        currentTurn = null
        currentStep = null
      }
      continue
    }

    if (type === 'step/start') {
      const tObj = ensureTurn(dataTurn, time, seq)
      currentTurn = tObj
      const step = ensureStep(tObj, dataStep ?? 0, time, seq)
      step.startTime = time
      step.status = 'running'
      currentStep = step
      continue
    }

    if (type === 'step/end') {
      const tObj = ensureTurn(dataTurn, time, seq)
      const step = ensureStep(tObj, dataStep ?? 0, time, seq)
      step.endTime = time
      if (step.status === 'running') step.status = 'completed'
      if (currentStep === step) currentStep = null
      continue
    }

    if (type === 'system/message') {
      const msg = asRecord(data.message)
      const source = asRecord(msg?.source)
      const text = extractContentText(msg?.content)
      const isReset = Boolean(source?.reset)
      if (isReset || effectiveSystemSeq === null) {
        effectiveSystemText = text
      } else if (text) {
        effectiveSystemText = effectiveSystemText ? `${effectiveSystemText}\n\n${text}` : text
      }
      effectiveSystemSeq = seq

      const step = getTargetStepForSeq(dataTurn, dataStep, time, seq)
      if (step) {
        step.systemPrompt = effectiveSystemText
        step.systemPromptUpdated = true
        step.systemDeltas.push({
          seq,
          time,
          text,
          reset: isReset,
          surfaceOp: asRecord(ev)?.surfaceOp,
          source,
        })
      } else {
        const tObj = currentTurn ?? ensureTurn(dataTurn ?? null, time, seq)
        tObj.inputs.push({ seq, time, kind: 'system', text, source })
      }
      continue
    }

    if (type === 'request/header') {
      const header = asRecord(data.header) ?? {}
      const rawTools = Array.isArray(header.tools) ? header.tools : []
      const tools: AvailableToolInfo[] = rawTools
        .map((item, idx) => {
          const rec = asRecord(item)
          return {
            name: asString(rec?.name) ?? `tool-${idx}`,
            description: asString(rec?.description),
            parameters: rec?.parameters,
          }
        })
      const rawConfig = asRecord(header.config)
      const config = rawConfig ? { model: asString(rawConfig.model) } : null
      const toolsSig = tools.map(t => t.name).join(',')
      const toolsChanged = effectiveToolsSig !== '' && toolsSig !== effectiveToolsSig
      effectiveTools = tools
      effectiveConfig = config
      effectiveToolsSig = toolsSig

      if (currentStep) {
        currentStep.requestConfig = config
        currentStep.availableTools = tools
        const reason = asString(data.reason) ?? null
        currentStep.toolsChanged = toolsChanged || reason === 'initial' || reason === 'change'
        currentStep.requestHeaderReason = reason
        if (!currentStep.systemPrompt && effectiveSystemText) {
          currentStep.systemPrompt = effectiveSystemText
        }
      }
      continue
    }

    if (type === 'user/message') {
      const text = extractContentText(data.content)
      const source = asRecord(data.source)
      const isCtx = isContextMessage(source)
      let msgKind: InputMessageRecord['kind'] = 'user'
      if (isCtx) msgKind = 'context'
      else if (asString(source?.kind) === 'steering') msgKind = 'steering'
      const msgObj: InputMessageRecord = {
        seq,
        time,
        kind: msgKind,
        text,
        source,
      }
      if (currentStep) {
        currentStep.contextDeltas.push(msgObj)
      } else if (currentTurn) {
        currentTurn.inputs.push(msgObj)
      } else {
        const tObj = ensureTurn(null, time, seq)
        tObj.inputs.push(msgObj)
      }
      continue
    }

    if (type === 'developer/message') {
      const msg = asRecord(data.message)
      const text = extractContentText(msg?.content)
      const msgObj: InputMessageRecord = {
        seq,
        time,
        kind: 'developer',
        text,
        source: asRecord(msg?.source),
      }
      const step = getTargetStepForSeq(dataTurn, dataStep, time, seq)
      if (step) {
        step.contextDeltas.push(msgObj)
      } else {
        const tObj = currentTurn ?? ensureTurn(dataTurn ?? null, time, seq)
        tObj.inputs.push(msgObj)
      }
      continue
    }

    if (type === 'assistant/message') {
      const tObj = ensureTurn(dataTurn, time, seq)
      const step = ensureStep(tObj, dataStep ?? 0, time, seq)
      const bufKey = `${dataTurn}:${dataStep}`
      const buf = liveBuffers.get(bufKey)
      if (buf) buf.settled = true

      step.completedTime = time
      step.isStreaming = false
      step.interrupted = Boolean(data.interrupted)
      if (step.status === 'running') step.status = data.interrupted ? 'interrupted' : 'completed'

      const firstTok = extractFirstTokenTime(data.stream)
      if (firstTok !== null) step.firstTokenTime = firstTok
      else if (buf && buf.firstTokenTime !== null) step.firstTokenTime = buf.firstTokenTime

      const msg = asRecord(data.message)
      const content = Array.isArray(msg?.content) ? msg.content : []
      step.reasoningBlocks = []
      step.textBlocks = []
      step.otherBlocks = []
      for (const item of content) {
        const block = asRecord(item)
        if (!block) continue
        if (block.type === 'reasoning' && typeof block.text === 'string' && block.text.trim()) {
          step.reasoningBlocks.push(block.text)
        } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
          step.textBlocks.push(block.text)
        } else if (block.type !== 'tool-call') {
          step.otherBlocks.push(block)
        }
      }

      const usage = parseUsage(data.usage)
      if (usage) {
        step.usage = usage
        tObj.usage = accumulateUsage(tObj.usage, usage)
        tObj.hasUsage = true
      }
      const providerMeta = asRecord(msg?.providerMetadata)
      if (providerMeta) {
        step.providerMetadata = { model: asString(providerMeta.model) }
      }
      continue
    }

    if (type === 'assistant/attempt') {
      const step = getTargetStepForSeq(dataTurn, dataStep, time, seq)
      if (step) {
        step.attempts.push({ seq, time, streamLen: Array.isArray(data.stream) ? data.stream.length : 0 })
      }
      continue
    }

    if (type === 'tool/call') {
      const tObj = ensureTurn(dataTurn, time, seq)
      const step = ensureStep(tObj, dataStep ?? 0, time, seq)
      const callId = String(data.callId ?? seq)
      let call = callIndex.get(callId)
      const argsRaw = typeof data.arguments === 'string' ? data.arguments : safeJson(data.arguments)
      if (!call) {
        call = {
          callId,
          name: String(data.name ?? ''),
          argsRaw,
          callSeq: seq,
          callTime: time,
          resultSeq: null,
          resultTime: null,
          status: 'running',
          resultText: '',
          isError: false,
          error: null,
          subCalls: [],
        }
        callIndex.set(callId, call)
        step.toolCalls.push(call)
        tObj.toolCallCount += 1
      } else {
        call.name = asString(data.name) ?? call.name
        call.argsRaw = argsRaw
        call.callSeq = seq
        call.callTime = time
      }
      continue
    }

    if (type === 'tool/result') {
      const tObj = ensureTurn(dataTurn, time, seq)
      const step = ensureStep(tObj, dataStep ?? 0, time, seq)
      const msg = asRecord(data.message) ?? {}
      const callId = String(msg.toolCallId ?? msg.callId ?? seq)
      const isError = Boolean(msg.isError)
      const resultText = extractContentText(msg.content)
      const error = parseErrorInfo(data.error)
      let call = callIndex.get(callId)
      if (!call) {
        call = {
          callId,
          name: String(msg.toolName ?? msg.name ?? 'tool'),
          argsRaw: '',
          callSeq: null,
          callTime: null,
          resultSeq: seq,
          resultTime: time,
          status: isError ? 'error' : 'ok',
          resultText,
          isError,
          error,
          subCalls: [],
        }
        callIndex.set(callId, call)
        step.toolCalls.push(call)
        tObj.toolCallCount += 1
      } else {
        call.resultSeq = seq
        call.resultTime = time
        call.status = isError ? 'error' : 'ok'
        call.resultText = resultText
        call.isError = isError
        call.error = error
      }
      if (isError) tObj.errorCount += 1
      continue
    }

    if (type === 'tool/ptc-dispatch-start') {
      const parentId = data.parentCallId ? String(data.parentCallId) : null
      const callId = String(data.callId ?? seq)
      const sub: ToolCallRecord = {
        callId,
        name: String(data.name ?? ''),
        argsRaw: typeof data.arguments === 'string' ? data.arguments : safeJson(data.arguments),
        callSeq: seq,
        callTime: time,
        resultSeq: null,
        resultTime: null,
        status: 'running',
        resultText: '',
        isError: false,
        error: null,
        subCalls: [],
      }
      callIndex.set(callId, sub)
      const parent = parentId ? callIndex.get(parentId) : undefined
      if (parent) {
        parent.subCalls.push(sub)
      } else if (currentStep) {
        currentStep.toolCalls.push(sub)
      }
      if (currentTurn) currentTurn.toolCallCount += 1
      continue
    }

    if (type === 'tool/ptc-dispatch') {
      const callId = String(data.callId ?? seq)
      const sub = callIndex.get(callId)
      const isError = Boolean(data.isError)
      const resText = extractContentText(data.content ?? data.result)
      if (sub) {
        sub.resultSeq = seq
        sub.resultTime = time
        sub.status = isError ? 'error' : 'ok'
        sub.resultText = resText
        sub.isError = isError
        sub.error = parseErrorInfo(data.error)
      }
      if (isError && currentTurn) currentTurn.errorCount += 1
      continue
    }

    if (type === 'llm/retry' || type === 'llm/retry-started') {
      const step = getTargetStepForSeq(dataTurn, dataStep, time, seq)
      const errRec = asRecord(data.error)
      const retryItem: RetryRecord = {
        seq,
        time,
        type,
        retry: asNumber(data.retry),
        maxRetries: asNumber(data.maxRetries),
        delayMs: asNumber(data.delayMs),
        message: asString(errRec?.message) ?? asString(data.message) ?? '',
        code: asString(errRec?.code) ?? asString(data.code),
      }
      if (step) {
        step.retries.push(retryItem)
      } else if (currentTurn) {
        currentTurn.otherEvents.push({ seq, time, type, data })
      }
      if (currentTurn) currentTurn.errorCount += 1
      continue
    }

    if (type === 'compaction/start' || type === 'compaction/end' || type === 'compaction/summary') {
      const tObj = currentTurn ?? ensureTurn(null, time, seq)
      tObj.otherEvents.push({ seq, time, type, data })
      continue
    }

    if (type === 'agent/inbox/spliced' || type === 'request/context' || type === 'session/end-seed') {
      continue
    }

    if (currentStep) {
      currentStep.otherEvents.push({ seq, time, type, data })
    } else if (currentTurn) {
      currentTurn.otherEvents.push({ seq, time, type, data })
    }
  }

  // 3. Apply unsettled live streaming buffers into their respective Steps
  for (const buf of liveBuffers.values()) {
    if (buf.settled) continue
    const tObj = ensureTurn(buf.turn, buf.time, buf.seq)
    const step = ensureStep(tObj, buf.step, buf.time, buf.seq)
    step.isStreaming = true
    if (buf.firstTokenTime !== null && step.firstTokenTime === null) {
      step.firstTokenTime = buf.firstTokenTime
    }
    const liveReasoning: string[] = []
    const liveText: string[] = []
    const liveCalls: ToolCallRecord[] = []
    for (const blk of buf.blocks) {
      if (!blk) continue
      if (blk.type === 'reasoning' && blk.text) liveReasoning.push(blk.text)
      else if (blk.type === 'text' && blk.text) liveText.push(blk.text)
      else if (blk.type === 'tool-call' && blk.name) {
        liveCalls.push({
          callId: blk.callId || `live-${blk.name}`,
          name: blk.name,
          argsRaw: blk.args || '',
          callSeq: null,
          callTime: buf.time,
          resultSeq: null,
          resultTime: null,
          status: 'preparing',
          resultText: '',
          isError: false,
          error: null,
          subCalls: [],
        })
      }
    }
    if (liveReasoning.length > 0) step.reasoningBlocks = liveReasoning
    if (liveText.length > 0) step.textBlocks = liveText
    for (const lc of liveCalls) {
      if (!step.toolCalls.some(c => c.callId === lc.callId)) {
        step.toolCalls.push(lc)
      }
    }
  }

  // Compute overall session totals
  let totalSteps = 0
  let totalToolCalls = 0
  let totalUsage = emptyUsage()
  let hasAnyUsage = false
  let totalDurationMs = 0

  for (const t of turns) {
    totalSteps += t.steps.length
    totalToolCalls += t.toolCallCount
    if (t.hasUsage) {
      totalUsage = accumulateUsage(totalUsage, t.usage)
      hasAnyUsage = true
    }
    if (typeof t.startTime === 'number' && typeof t.endTime === 'number' && t.endTime >= t.startTime) {
      totalDurationMs += t.endTime - t.startTime
    } else {
      for (const s of t.steps) {
        const endT = s.endTime ?? s.completedTime
        if (typeof s.startTime === 'number' && typeof endT === 'number' && endT >= s.startTime) {
          totalDurationMs += endT - s.startTime
        }
      }
    }
  }

  return {
    turns,
    totals: {
      turns: turns.filter(t => t.turn !== null).length,
      steps: totalSteps,
      toolCalls: totalToolCalls,
      usage: totalUsage,
      hasUsage: hasAnyUsage,
      durationMs: totalDurationMs,
    },
  }
}

/** Check whether a step satisfies the active category filter. */
export function stepMatchesFilter(step: FullTrajectoryStep, filter: FullTrajectoryFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'system') {
    return Boolean(step.systemPromptUpdated || step.systemDeltas.length > 0 || step.contextDeltas.length > 0)
  }
  if (filter === 'toolsCatalog') return step.availableTools.length > 0
  if (filter === 'reasoning') return step.reasoningBlocks.length > 0
  if (filter === 'output') return step.textBlocks.length > 0 || step.otherBlocks.length > 0
  if (filter === 'toolCalls') return step.toolCalls.length > 0
  if (filter === 'errors') {
    return step.retries.length > 0 || step.interrupted || step.toolCalls.some(c => c.isError)
  }
  return true
}

function callMatchesQuery(call: ToolCallRecord, q: string): boolean {
  if (call.name && call.name.toLowerCase().includes(q)) return true
  if (call.callId && call.callId.toLowerCase().includes(q)) return true
  if (call.argsRaw && call.argsRaw.toLowerCase().includes(q)) return true
  if (call.resultText && call.resultText.toLowerCase().includes(q)) return true
  for (const sub of call.subCalls) {
    if (callMatchesQuery(sub, q)) return true
  }
  return false
}

/** Check whether a step matches a lowercased search query. */
export function stepMatchesQuery(step: FullTrajectoryStep, q: string): boolean {
  if (!q) return true
  if (step.systemPrompt && step.systemPrompt.toLowerCase().includes(q)) return true
  if (step.requestConfig?.model && step.requestConfig.model.toLowerCase().includes(q)) return true
  for (const d of step.contextDeltas) {
    if (d.text && d.text.toLowerCase().includes(q)) return true
  }
  for (const tool of step.availableTools) {
    if (tool.name && tool.name.toLowerCase().includes(q)) return true
  }
  for (const r of step.reasoningBlocks) {
    if (r.toLowerCase().includes(q)) return true
  }
  for (const txt of step.textBlocks) {
    if (txt.toLowerCase().includes(q)) return true
  }
  for (const c of step.toolCalls) {
    if (callMatchesQuery(c, q)) return true
  }
  for (const rt of step.retries) {
    if (
      (rt.message && rt.message.toLowerCase().includes(q))
      || (rt.code && rt.code.toLowerCase().includes(q))
    ) return true
  }
  return false
}
