export const AGENT_PRESET_PREFIX = 'agentteams-agent-'
export const TEAM_PRESET_PREFIX = 'agentteams-team-'
const KEY = Symbol.for('dsh.agent-teams-local.state')

export function setTeamsState(state) { globalThis[KEY] = state }
export function getTeamsState() { return globalThis[KEY] }
