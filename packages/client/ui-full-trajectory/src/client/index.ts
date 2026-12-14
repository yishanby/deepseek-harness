/**
 * Browser full-trajectory plugin contributing a Turn -> Step inspection tab
 * beside Chat and Trajectory in the `conversation.view` slot.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { de, en, es, fr, ja, NS, pt, ru, zh, type FullTrajectoryKey } from './locales.ts'
import { FullTrajectoryView, type FullTrajectoryViewInjected } from './FullTrajectoryView.tsx'

export type { FullTrajectoryKey } from './locales.ts'
export { FullTrajectoryView } from './FullTrajectoryView.tsx'
export type { FullTrajectoryViewInjected, FullTrajectoryViewProps } from './FullTrajectoryView.tsx'
export { buildFullTrajectoryModel } from './model.ts'
export type {
  AvailableToolInfo,
  FullTrajectoryFilter,
  FullTrajectoryModel,
  FullTrajectoryStep,
  FullTrajectoryTurn,
  ToolCallRecord,
  UsageTotals,
} from './model.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Full trajectory view copy. */
    'full-trajectory': FullTrajectoryKey
  }
}

/** Required services: slots, sessions, and locale. */
export const inject = ['slots', 'sessions', 'locale']

/**
 * Client plugin body: register the Full Trajectory tab in `conversation.view`.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-full-trajectory: dictionaries')
  const t = ctx.locale.bind(NS)

  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'full-trajectory',
    order: 15,
    locale: NS,
    label: () => t('tab.label'),
    inject: (sessionId: SessionId): FullTrajectoryViewInjected => ({
      readEventWindow: () => ctx.sessions.binding(sessionId)?.eventSource.getSnapshot() ?? null,
      subscribeEventWindow: listener => ctx.sessions.binding(sessionId)?.eventSource.subscribe(listener),
      loadOlder: async () => {
        await ctx.sessions.binding(sessionId)?.session.loadOlder()
      },
    }),
  }, FullTrajectoryView))
}
