import { getTeamsState } from './state.js'

export function installTeamContext(ctx, teamId) {
  return ctx.systemPrompt.section({
    name: 'agentteams:team',
    order: 60,
    text: () => {
      try { return getTeamsState()?.controller?.teamPrompt(teamId) || '' } catch { return '' }
    },
  })
}
