/** Full trajectory view: Turn -> Step agent loop inspector. */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import type { SessionEventWindow } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConvViewProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { FullTrajectoryKey } from './locales.ts'
import {
  buildFullTrajectoryModel,
  computeCacheHitRate,
  describeSource,
  formatDuration,
  formatNumber,
  formatTime,
  prettyJsonString,
  safeJson,
  stepMatchesFilter,
  stepMatchesQuery,
  type AvailableToolInfo,
  type FullTrajectoryFilter,
  type FullTrajectoryStep,
  type FullTrajectoryTranslate,
  type InputMessageRecord,
  type ToolCallRecord,
} from './model.ts'
import css from './FullTrajectoryView.module.css'

/** Session-bound controls injected by the plugin into FullTrajectoryView. */
export interface FullTrajectoryViewInjected {
  readEventWindow: () => SessionEventWindow | null
  subscribeEventWindow: (listener: () => void) => (() => void) | undefined
  loadOlder: () => Promise<void>
}

/** Complete props received by FullTrajectoryView from the conversation.view slot. */
export type FullTrajectoryViewProps = ConvViewProps
  & PropsLocale<FullTrajectoryKey>
  & InjectFace<FullTrajectoryViewInjected>

function handleToggleKeyDown(e: KeyboardEvent<HTMLElement>, onToggle: () => void): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    onToggle()
  }
}

function formatInputKind(inp: InputMessageRecord, t: FullTrajectoryTranslate): string {
  if (inp.kind === 'system') return t('msg.system')
  if (inp.kind === 'developer') return t('msg.developer')
  return describeSource(inp.source, t)
}

function Chevron({ open }: { open: boolean }): ReactNode {
  return (
    <span className={`${css.chevron}${open ? ` ${css.chevronOpen}` : ''}`} aria-hidden="true">
      ▸
    </span>
  )
}

function CollapsibleText({
  text,
  mono,
  maxPreviewChars = 1200,
  t,
}: {
  text: string
  mono: boolean
  maxPreviewChars?: number
  t: FullTrajectoryTranslate
}): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const str = typeof text === 'string' ? text : ''
  const isLong = str.length > maxPreviewChars
  const shown = isLong && !expanded ? `${str.slice(0, maxPreviewChars)}…` : str

  const onCopy = useCallback((e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(str).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }).catch(() => undefined)
    }
  }, [str])

  return (
    <div className={css.stackCol}>
      {mono ? <pre className={css.pre}>{shown}</pre> : <div className={css.textBlock}>{shown}</div>}
      <div className={css.textActions}>
        {isLong && (
          <button type="button" className={css.linkBtn} onClick={() => setExpanded(v => !v)}>
            {expanded ? t('btn.showLess') : t('btn.showMore', { chars: str.length.toLocaleString() })}
          </button>
        )}
        {str.length > 0 && (
          <button type="button" className={css.linkBtn} onClick={onCopy}>
            {copied ? t('btn.copied') : t('btn.copy')}
          </button>
        )}
      </div>
    </div>
  )
}

function SectionBox({
  title,
  badge,
  defaultOpen,
  children,
}: {
  title: string
  badge?: ReactNode
  defaultOpen: boolean
  children: ReactNode
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const toggle = useCallback(() => setOpen(v => !v), [])
  return (
    <div className={css.section}>
      <div
        className={`${css.sectionHead}${open ? '' : ` ${css.sectionHeadCollapsed}`}`}
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={e => handleToggleKeyDown(e, toggle)}
      >
        <Chevron open={open} />
        <span>{title}</span>
        {badge ? <span className={css.sectionBadgeWrap}>{badge}</span> : null}
      </div>
      {open ? <div className={css.sectionBody}>{children}</div> : null}
    </div>
  )
}

function ToolCallItem({
  call,
  t,
  defaultOpen,
}: {
  call: ToolCallRecord
  t: FullTrajectoryTranslate
  defaultOpen: boolean
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const toggle = useCallback(() => setOpen(v => !v), [])
  const dur = (typeof call.callTime === 'number' && typeof call.resultTime === 'number' && call.resultTime >= call.callTime)
    ? formatDuration(call.resultTime - call.callTime)
    : null

  let statusBadge: ReactNode
  if (call.status === 'preparing') {
    statusBadge = <span className={`${css.badge} ${css.badgeBrand}`}>{t('tool.preparing')}</span>
  } else if (call.status === 'running') {
    statusBadge = <span className={`${css.badge} ${css.badgeBrand}`}>{t('tool.running')}</span>
  } else if (call.isError) {
    statusBadge = <span className={`${css.badge} ${css.badgeErr}`}>{t('tool.error')}</span>
  } else {
    statusBadge = <span className={`${css.badge} ${css.badgeOk}`}>{t('tool.ok')}</span>
  }

  return (
    <div className={css.callCard}>
      <div
        className={css.callHead}
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={e => handleToggleKeyDown(e, toggle)}
      >
        <Chevron open={open} />
        <span className={css.callName}>{call.name || 'tool'}</span>
        <span className={css.callId}>{call.callId}</span>
        <span className={css.callStatusWrap}>
          {dur ? <span className={css.badge}>{dur}</span> : null}
          {statusBadge}
        </span>
      </div>
      {open && (
        <div className={css.callBody}>
          {call.argsRaw && (
            <div>
              <div className={css.sublabel}>{t('tool.args')}</div>
              <CollapsibleText text={prettyJsonString(call.argsRaw)} mono maxPreviewChars={1400} t={t} />
            </div>
          )}
          {(call.resultText || call.error) && (
            <div>
              <div className={css.sublabel}>
                <span>{t('tool.result')}</span>
                {call.error?.code ? <span className={`${css.badge} ${css.badgeErr}`}>{call.error.code}</span> : null}
              </div>
              <CollapsibleText
                text={call.resultText || (call.error ? safeJson(call.error) : '')}
                mono
                maxPreviewChars={1600}
                t={t}
              />
            </div>
          )}
          {call.subCalls.length > 0 && (
            <div>
              <div className={`${css.sublabel} ${css.subcallsLabel}`}>
                {t('tool.subcalls', { count: call.subCalls.length })}
              </div>
              <div className={css.subcalls}>
                {call.subCalls.map(sub => (
                  <ToolCallItem key={sub.callId} call={sub} t={t} defaultOpen={false} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function AvailableToolsViewer({
  tools,
  t,
}: {
  tools: readonly AvailableToolInfo[]
  t: FullTrajectoryTranslate
}): ReactNode {
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const selectedTool = useMemo(
    () => tools.find(item => item.name === selectedName) ?? null,
    [tools, selectedName],
  )
  if (tools.length === 0) {
    return <span className={css.secondaryText}>{t('badge.noTools')}</span>
  }
  return (
    <div className={css.stackColLg}>
      <div className={css.toolsGrid}>
        {tools.map((tool, idx) => {
          const active = selectedName === tool.name
          return (
            <button
              key={`${tool.name}-${idx}`}
              type="button"
              className={`${css.toolPill}${active ? ` ${css.toolPillActive}` : ''}`}
              onClick={() => setSelectedName(active ? null : tool.name)}
              title={tool.description || tool.name}
            >
              {tool.name}
            </button>
          )
        })}
      </div>
      {selectedTool && (
        <div className={css.msgCard}>
          <div className={css.sublabel}>
            <span className={css.callName}>{selectedTool.name}</span>
            <button type="button" className={css.linkBtn} onClick={() => setSelectedName(null)}>
              ×
            </button>
          </div>
          {selectedTool.description ? <div className={css.toolDesc}>{selectedTool.description}</div> : null}
          {selectedTool.parameters !== undefined && (
            <CollapsibleText text={safeJson(selectedTool.parameters)} mono maxPreviewChars={1400} t={t} />
          )}
        </div>
      )}
    </div>
  )
}

function StepCard({
  step,
  t,
  expanded,
  onToggle,
  activeFilter,
}: {
  step: FullTrajectoryStep
  t: FullTrajectoryTranslate
  expanded: boolean
  onToggle: () => void
  activeFilter: FullTrajectoryFilter
}): ReactNode {
  const endT = step.endTime ?? step.completedTime
  const totalDur = (typeof step.startTime === 'number' && typeof endT === 'number' && endT >= step.startTime)
    ? endT - step.startTime
    : null
  const ttft = (typeof step.startTime === 'number' && typeof step.firstTokenTime === 'number' && step.firstTokenTime >= step.startTime)
    ? step.firstTokenTime - step.startTime
    : null
  const cacheRate = computeCacheHitRate(step.usage)
  const modelName = step.providerMetadata?.model || step.requestConfig?.model || ''
  const showSection = (kind: FullTrajectoryFilter): boolean => activeFilter === 'all' || activeFilter === kind

  return (
    <div className={css.step}>
      <div
        className={css.stepHeader}
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={e => handleToggleKeyDown(e, onToggle)}
      >
        <Chevron open={expanded} />
        <span className={css.stepTitle}>{t('step.title', { step: step.step })}</span>
        {modelName ? <span className={css.stepModel}>{modelName}</span> : null}
        {step.isStreaming ? <span className={`${css.badge} ${css.badgeBrand}`}>{t('step.streaming')}</span> : null}
        {step.interrupted ? <span className={`${css.badge} ${css.badgeWarn}`}>{t('step.interrupted')}</span> : null}
        {step.systemPromptUpdated ? <span className={css.badge}>{t('filter.system')}</span> : null}
        {step.toolCalls.length > 0 && (
          <span className={css.badge}>{t('badge.callsCount', { count: step.toolCalls.length })}</span>
        )}
        {step.retries.length > 0 && (
          <span className={`${css.badge} ${css.badgeWarn}`}>{t('badge.retry', { retry: step.retries.length })}</span>
        )}
        <div className={css.stepMetrics}>
          {totalDur !== null && <span className={css.badge}>{`${t('step.duration')} ${formatDuration(totalDur)}`}</span>}
          {ttft !== null && <span className={css.badge}>{`${t('step.ttft')} ${formatDuration(ttft)}`}</span>}
          {step.usage && (
            <span className={css.badge}>
              {`${t('step.tokensIn')} ${formatNumber(step.usage.inputTokens)} / ${t('step.tokensOut')} ${formatNumber(step.usage.outputTokens)}`}
            </span>
          )}
          {cacheRate !== null && (
            <span className={`${css.badge} ${css.badgeOk}`}>{`${t('step.cacheRate')} ${cacheRate.toFixed(1)}%`}</span>
          )}
          {step.startTime ? <span className={css.stepTime}>{formatTime(step.startTime)}</span> : null}
        </div>
      </div>

      {expanded && (
        <div className={css.stepBody}>
          {(step.usage || totalDur !== null || ttft !== null) && (
            <div className={css.metaGrid}>
              <div className={css.metaBox}>
                <span className={css.metaKey}>{t('step.duration')}</span>
                <span className={css.metaVal}>{formatDuration(totalDur)}</span>
              </div>
              <div className={css.metaBox}>
                <span className={css.metaKey}>{t('step.ttft')}</span>
                <span className={css.metaVal}>{formatDuration(ttft)}</span>
              </div>
              {step.usage && (
                <div className={css.metaBox}>
                  <span className={css.metaKey}>{`${t('step.tokensIn')} / ${t('step.tokensOut')}`}</span>
                  <span className={css.metaVal}>
                    {`${formatNumber(step.usage.inputTokens)} / ${formatNumber(step.usage.outputTokens)}`}
                  </span>
                </div>
              )}
              {step.usage && typeof step.usage.reasoningTokens === 'number' && (
                <div className={css.metaBox}>
                  <span className={css.metaKey}>{t('step.reasoningTok')}</span>
                  <span className={css.metaVal}>{formatNumber(step.usage.reasoningTokens)}</span>
                </div>
              )}
              {step.usage && (typeof step.usage.cacheReadTokens === 'number' || typeof step.usage.cacheWriteTokens === 'number') && (
                <div className={css.metaBox}>
                  <span className={css.metaKey}>{`${t('step.cacheRead')} / ${t('step.cacheWrite')}`}</span>
                  <span className={css.metaVal}>
                    {`${formatNumber(step.usage.cacheReadTokens ?? 0)} / ${formatNumber(step.usage.cacheWriteTokens ?? 0)}${cacheRate !== null ? ` (${cacheRate.toFixed(1)}%)` : ''}`}
                  </span>
                </div>
              )}
            </div>
          )}

          {showSection('system') && (step.systemPrompt || step.systemDeltas.length > 0 || step.contextDeltas.length > 0) && (
            <SectionBox
              title={t('section.systemAndContext')}
              defaultOpen={step.systemPromptUpdated || step.contextDeltas.length > 0 || activeFilter === 'system'}
              badge={step.systemPromptUpdated
                ? <span className={`${css.badge} ${css.badgeBrand}`}>{t('section.systemUpdated')}</span>
                : null}
            >
              {step.systemDeltas.length > 0 && step.systemDeltas.map((sd, idx) => (
                <div key={`sd-${sd.seq}-${idx}`} className={css.msgCard}>
                  <div className={css.msgMeta}>
                    <span className={`${css.badge} ${css.badgeBrand}`}>{t('msg.system')}</span>
                    <span>{`#${sd.seq}`}</span>
                    {sd.time ? <span>{formatTime(sd.time)}</span> : null}
                  </div>
                  <CollapsibleText text={sd.text} mono={false} maxPreviewChars={1000} t={t} />
                </div>
              ))}
              {step.systemDeltas.length === 0 && step.systemPrompt && (
                <SectionBox title={t('section.systemInherited')} defaultOpen={false}>
                  <CollapsibleText text={step.systemPrompt} mono={false} maxPreviewChars={1200} t={t} />
                </SectionBox>
              )}
              {step.contextDeltas.length > 0 && (
                <div className={css.stackColMd}>
                  <div className={css.sublabel}>{t('section.contextDeltas')}</div>
                  {step.contextDeltas.map((cd, idx) => (
                    <div key={`cd-${cd.seq}-${idx}`} className={css.msgCard}>
                      <div className={css.msgMeta}>
                        <span className={css.badge}>
                          {cd.kind === 'developer' ? t('msg.developer') : describeSource(cd.source, t)}
                        </span>
                        <span>{`#${cd.seq}`}</span>
                        {cd.time ? <span>{formatTime(cd.time)}</span> : null}
                      </div>
                      <CollapsibleText text={cd.text} mono={false} maxPreviewChars={1000} t={t} />
                    </div>
                  ))}
                </div>
              )}
            </SectionBox>
          )}

          {showSection('toolsCatalog') && step.availableTools.length > 0 && (
            <SectionBox
              title={t('section.availableTools')}
              defaultOpen={activeFilter === 'toolsCatalog'}
              badge={(
                <>
                  {step.toolsChanged && (
                    <span className={`${css.badge} ${css.badgeBrand}`}>{t('section.toolsChanged')}</span>
                  )}
                  <span className={css.badge}>{t('badge.toolsCount', { count: step.availableTools.length })}</span>
                </>
              )}
            >
              <AvailableToolsViewer tools={step.availableTools} t={t} />
            </SectionBox>
          )}

          {showSection('reasoning') && step.reasoningBlocks.length > 0 && (
            <SectionBox
              title={t('section.reasoning')}
              defaultOpen
              badge={step.usage && typeof step.usage.reasoningTokens === 'number'
                ? <span className={css.badge}>{`${formatNumber(step.usage.reasoningTokens)} tok`}</span>
                : null}
            >
              {step.reasoningBlocks.map((txt, idx) => (
                <CollapsibleText key={`r-${idx}`} text={txt} mono={false} maxPreviewChars={1600} t={t} />
              ))}
            </SectionBox>
          )}

          {showSection('output') && (step.textBlocks.length > 0 || step.otherBlocks.length > 0) && (
            <SectionBox title={t('section.output')} defaultOpen>
              {step.textBlocks.map((txt, idx) => (
                <CollapsibleText key={`o-${idx}`} text={txt} mono={false} maxPreviewChars={2000} t={t} />
              ))}
              {step.otherBlocks.map((blk, idx) => (
                <CollapsibleText key={`ob-${idx}`} text={safeJson(blk)} mono maxPreviewChars={1000} t={t} />
              ))}
            </SectionBox>
          )}

          {showSection('toolCalls') && step.toolCalls.length > 0 && (
            <SectionBox
              title={t('section.toolCalls')}
              defaultOpen
              badge={<span className={css.badge}>{t('badge.callsCount', { count: step.toolCalls.length })}</span>}
            >
              {step.toolCalls.map(call => (
                <ToolCallItem key={call.callId} call={call} t={t} defaultOpen={step.toolCalls.length <= 3} />
              ))}
            </SectionBox>
          )}

          {showSection('errors') && step.retries.length > 0 && (
            <SectionBox
              title={t('section.retriesAndErrors')}
              defaultOpen
              badge={<span className={`${css.badge} ${css.badgeWarn}`}>{String(step.retries.length)}</span>}
            >
              {step.retries.map((rt, idx) => (
                <div key={`rt-${rt.seq}-${idx}`} className={css.msgCard}>
                  <div className={css.msgMeta}>
                    <span className={`${css.badge} ${css.badgeWarn}`}>
                      {t('badge.retry', { retry: rt.retry ?? idx + 1 })}
                    </span>
                    {rt.code ? <span className={`${css.badge} ${css.badgeErr}`}>{rt.code}</span> : null}
                    {typeof rt.delayMs === 'number' ? <span>{formatDuration(rt.delayMs)}</span> : null}
                  </div>
                  {rt.message ? <div className={css.textBlock}>{rt.message}</div> : null}
                </div>
              ))}
            </SectionBox>
          )}
        </div>
      )}
    </div>
  )
}

/** Full Trajectory tab component registered into the `conversation.view` slot. */
export function FullTrajectoryView(props: FullTrajectoryViewProps): ReactNode {
  const { sessionId, useSession, t, readEventWindow, subscribeEventWindow, loadOlder } = props

  const running = useSession(s => Boolean(s.running))
  const hasMore = useSession(s => Boolean(s.hasMore))
  const loadingOlder = useSession(s => Boolean(s.loadingOlder))

  const [eventWindow, setEventWindow] = useState<SessionEventWindow | null>(() => readEventWindow())
  const [searchQuery, setSearchQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState<FullTrajectoryFilter>('all')
  const [collapsedTurns, setCollapsedTurns] = useState<Set<string>>(() => new Set())
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(() => new Set())
  const [autoExpandLatest, setAutoExpandLatest] = useState(true)
  const lastSessionRef = useRef(sessionId)

  useEffect(() => {
    if (lastSessionRef.current !== sessionId) {
      lastSessionRef.current = sessionId
      setSearchQuery('')
      setActiveFilter('all')
      setCollapsedTurns(new Set())
      setExpandedSteps(new Set())
      setAutoExpandLatest(true)
    }
    setEventWindow(readEventWindow())
    const unsub = subscribeEventWindow(() => {
      setEventWindow(readEventWindow())
    })
    return () => {
      unsub?.()
    }
  }, [sessionId, readEventWindow, subscribeEventWindow])

  const model = useMemo(() => {
    const entries = eventWindow?.entries ?? []
    return buildFullTrajectoryModel(entries)
  }, [eventWindow])

  const latestStepKey = useMemo(() => {
    for (let i = model.turns.length - 1; i >= 0; i -= 1) {
      const steps = model.turns[i]!.steps
      if (steps.length > 0) return steps[steps.length - 1]!.key
    }
    return null
  }, [model])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredTurns = useMemo(() => {
    const out = []
    for (const turn of model.turns) {
      const matchedSteps = turn.steps.filter(step =>
        stepMatchesFilter(step, activeFilter) && stepMatchesQuery(step, normalizedQuery),
      )
      const inputMatches = turn.inputs.some(inp =>
        (!normalizedQuery || inp.text.toLowerCase().includes(normalizedQuery))
        && (activeFilter === 'all' || activeFilter === 'system'),
      )
      if (matchedSteps.length > 0 || (turn.steps.length === 0 && inputMatches) || (!normalizedQuery && activeFilter === 'all')) {
        out.push({ ...turn, steps: matchedSteps })
      }
    }
    return out
  }, [model.turns, activeFilter, normalizedQuery])

  const toggleTurn = useCallback((turnKey: string) => {
    setCollapsedTurns(prev => {
      const next = new Set(prev)
      if (next.has(turnKey)) next.delete(turnKey)
      else next.add(turnKey)
      return next
    })
  }, [])

  const toggleStep = useCallback((stepKey: string) => {
    setAutoExpandLatest(false)
    setExpandedSteps(prev => {
      const next = new Set(prev)
      if (next.has(stepKey)) next.delete(stepKey)
      else next.add(stepKey)
      return next
    })
  }, [])

  const handleExpandAll = useCallback(() => {
    setAutoExpandLatest(false)
    setCollapsedTurns(new Set())
    const allSteps = new Set<string>()
    for (const turn of model.turns) {
      for (const step of turn.steps) allSteps.add(step.key)
    }
    setExpandedSteps(allSteps)
  }, [model.turns])

  const handleCollapseAll = useCallback(() => {
    setAutoExpandLatest(false)
    setExpandedSteps(new Set())
  }, [])

  const handleLoadOlder = useCallback(() => {
    loadOlder().catch(() => undefined)
  }, [loadOlder])

  const filterDefs: readonly { id: FullTrajectoryFilter; label: string }[] = [
    { id: 'all', label: t('filter.all') },
    { id: 'system', label: t('filter.system') },
    { id: 'toolsCatalog', label: t('filter.toolsCatalog') },
    { id: 'reasoning', label: t('filter.reasoning') },
    { id: 'output', label: t('filter.output') },
    { id: 'toolCalls', label: t('filter.toolCalls') },
    { id: 'errors', label: t('filter.errors') },
  ]

  const totalCacheRate = model.totals.hasUsage ? computeCacheHitRate(model.totals.usage) : null

  function renderTurnStatus(status: string): ReactNode {
    if (status === 'session') return null
    if (status === 'running') return <span className={`${css.badge} ${css.badgeBrand}`}>{t('turn.status.running')}</span>
    if (status === 'completed') return <span className={`${css.badge} ${css.badgeOk}`}>{t('turn.status.completed')}</span>
    if (status === 'error') return <span className={`${css.badge} ${css.badgeErr}`}>{t('turn.status.error')}</span>
    if (status === 'aborted') return <span className={`${css.badge} ${css.badgeWarn}`}>{t('turn.status.aborted')}</span>
    if (status === 'max-tokens') return <span className={`${css.badge} ${css.badgeWarn}`}>{t('turn.status.maxTokens')}</span>
    if (status === 'interrupted') return <span className={`${css.badge} ${css.badgeWarn}`}>{t('turn.status.interrupted')}</span>
    if (status === 'forked') return <span className={css.badge}>{t('turn.status.forked')}</span>
    return <span className={css.badge}>{status}</span>
  }

  let bodyContent: ReactNode
  if (eventWindow === null) {
    bodyContent = <div className={css.empty}>{t('empty.noSession')}</div>
  } else if (model.turns.length === 0) {
    bodyContent = <div className={css.empty}>{t('empty.noEvents')}</div>
  } else if (filteredTurns.length === 0) {
    bodyContent = <div className={css.empty}>{t('empty.noMatch')}</div>
  } else {
    bodyContent = filteredTurns.map(turn => {
      const turnCollapsed = collapsedTurns.has(turn.key)
      const turnDur = (typeof turn.startTime === 'number' && typeof turn.endTime === 'number' && turn.endTime >= turn.startTime)
        ? formatDuration(turn.endTime - turn.startTime)
        : null
      const firstUserInput = turn.inputs.find(inp => inp.kind === 'user') ?? turn.inputs[0]
      const previewText = firstUserInput?.text ? firstUserInput.text.replace(/\s+/g, ' ').slice(0, 120) : ''
      const turnCacheRate = turn.hasUsage ? computeCacheHitRate(turn.usage) : null

      return (
        <div key={turn.key} className={css.turn}>
          <div
            className={`${css.turnHeader}${turnCollapsed ? ` ${css.turnHeaderCollapsed}` : ''}`}
            onClick={() => toggleTurn(turn.key)}
            role="button"
            tabIndex={0}
            onKeyDown={e => handleToggleKeyDown(e, () => toggleTurn(turn.key))}
          >
            <Chevron open={!turnCollapsed} />
            <span className={css.turnTitle}>
              {turn.turn === null ? t('turn.between') : t('turn.title', { turn: turn.turn })}
            </span>
            {renderTurnStatus(turn.status)}
            {previewText ? <span className={css.turnPreview}>{previewText}</span> : null}
            <div className={css.turnMetrics}>
              <span className={css.badge}>{t('turn.stepsCount', { count: turn.steps.length })}</span>
              {turn.toolCallCount > 0 && (
                <span className={css.badge}>{t('badge.callsCount', { count: turn.toolCallCount })}</span>
              )}
              {turnDur ? <span className={css.badge}>{turnDur}</span> : null}
              {turn.hasUsage && (
                <span className={css.badge}>
                  {`${formatNumber(turn.usage.inputTokens)} → ${formatNumber(turn.usage.outputTokens)}`}
                </span>
              )}
              {turnCacheRate !== null && (
                <span className={`${css.badge} ${css.badgeOk}`}>{`${turnCacheRate.toFixed(0)}%`}</span>
              )}
            </div>
          </div>

          {!turnCollapsed && (
            <div className={css.turnBody}>
              {turn.inputs.length > 0 && (
                <div className={css.turnInputs}>
                  {turn.inputs.map((inp, idx) => (
                    <div key={`inp-${inp.seq}-${idx}`} className={css.msgCard}>
                      <div className={css.msgMeta}>
                        <span className={css.badge}>{formatInputKind(inp, t)}</span>
                        <span>{`#${inp.seq}`}</span>
                        {inp.time ? <span>{formatTime(inp.time)}</span> : null}
                      </div>
                      <CollapsibleText text={inp.text} mono={false} maxPreviewChars={1000} t={t} />
                    </div>
                  ))}
                </div>
              )}

              {turn.steps.map(step => {
                const isStepOpen = expandedSteps.has(step.key)
                  || (autoExpandLatest && step.key === latestStepKey)
                  || Boolean(normalizedQuery)
                return (
                  <StepCard
                    key={step.key}
                    step={step}
                    t={t}
                    expanded={isStepOpen}
                    onToggle={() => toggleStep(step.key)}
                    activeFilter={activeFilter}
                  />
                )
              })}

              {turn.endReason?.kind === 'error' && turn.endReason.error && (
                <div className={css.msgCard}>
                  <div className={css.msgMeta}>
                    <span className={`${css.badge} ${css.badgeErr}`}>{t('turn.status.error')}</span>
                    {turn.endReason.error.code && (
                      <span className={`${css.badge} ${css.badgeErr}`}>{turn.endReason.error.code}</span>
                    )}
                  </div>
                  <div className={css.textBlock}>
                    {turn.endReason.error.message || safeJson(turn.endReason.error)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )
    })
  }

  return (
    <div className={css.root}>
      <div className={css.toolbar}>
        <div className={css.toolbarRow}>
          <div className={css.searchWrap}>
            <input
              type="text"
              className={css.searchInput}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('toolbar.searchPlaceholder')}
              aria-label={t('toolbar.searchPlaceholder')}
            />
            {searchQuery && (
              <button
                type="button"
                className={css.searchClear}
                onClick={() => setSearchQuery('')}
                title={t('toolbar.clearSearch')}
              >
                ×
              </button>
            )}
          </div>
          <div className={css.filters}>
            {filterDefs.map(f => (
              <button
                key={f.id}
                type="button"
                className={`${css.chip}${activeFilter === f.id ? ` ${css.chipActive}` : ''}`}
                aria-pressed={activeFilter === f.id}
                onClick={() => setActiveFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className={css.actions}>
            <button type="button" className={css.btn} onClick={handleExpandAll}>
              {t('toolbar.expandAll')}
            </button>
            <button type="button" className={css.btn} onClick={handleCollapseAll}>
              {t('toolbar.collapseAll')}
            </button>
          </div>
        </div>

        <div className={css.summaryBar}>
          <span className={css.summaryStat}>
            <span className={`${css.statusDot}${running ? ` ${css.statusDotRunning}` : ''}`} />
            <span>{running ? t('toolbar.running') : t('toolbar.idle')}</span>
          </span>
          <span className={css.summaryStat}>
            <span className={css.summaryVal}>{t('summary.turns', { count: model.totals.turns })}</span>
          </span>
          <span className={css.summaryStat}>
            <span className={css.summaryVal}>{t('summary.steps', { count: model.totals.steps })}</span>
          </span>
          <span className={css.summaryStat}>
            <span className={css.summaryVal}>{t('summary.tools', { count: model.totals.toolCalls })}</span>
          </span>
          {model.totals.durationMs > 0 && (
            <span className={css.summaryStat}>
              {`${t('summary.duration')}: `}
              <span className={css.summaryVal}>{formatDuration(model.totals.durationMs)}</span>
            </span>
          )}
          {model.totals.hasUsage && (
            <span className={css.summaryStat}>
              {`${t('summary.input')}: `}
              <span className={css.summaryVal}>{formatNumber(model.totals.usage.inputTokens)}</span>
            </span>
          )}
          {model.totals.hasUsage && (
            <span className={css.summaryStat}>
              {`${t('summary.output')}: `}
              <span className={css.summaryVal}>{formatNumber(model.totals.usage.outputTokens)}</span>
            </span>
          )}
          {totalCacheRate !== null && (
            <span className={css.summaryStat}>
              {`${t('summary.cacheHit')}: `}
              <span className={css.summaryVal}>
                {`${totalCacheRate.toFixed(1)}% (${formatNumber(model.totals.usage.cacheReadTokens)})`}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className={css.scroll}>
        {(hasMore || Boolean(eventWindow?.hasMore)) && (
          <div className={css.loadOlderBar}>
            <button type="button" className={css.btn} disabled={loadingOlder} onClick={handleLoadOlder}>
              {loadingOlder ? t('toolbar.loadingOlder') : t('toolbar.loadOlder')}
            </button>
          </div>
        )}
        {bodyContent}
      </div>
    </div>
  )
}
