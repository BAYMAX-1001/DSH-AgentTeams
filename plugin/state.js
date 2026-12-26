export const AGENT_PRESET_PREFIX = 'agentteams-agent-'
export const TEAM_PRESET_PREFIX = 'agentteams-team-'
// Publish only a duplicate-load marker. Keep the live services and database private.
const KEY=Symbol.for('dsh.agent-teams-local.state')
let current,marker
export function setTeamsState(state){
  if(state){
    current=state
    marker=Object.freeze({version:state.version})
    globalThis[KEY]=marker
  }else{
    if(globalThis[KEY]===marker)delete globalThis[KEY]
    current=marker=undefined
  }
}
export function getTeamsState(){return current}
export function activeTeamsVersion(){return current||globalThis[KEY]}
