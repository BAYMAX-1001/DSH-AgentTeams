import {createHash} from 'node:crypto'

export const automationTool=name=>['group_history','group_read_attachment','group_knowledge'].includes(name)

// A resaved team or member (including a permission or model change) needs
// fresh consent. Never redirect a rule to the newest chat of the same team.
export function automationScope(db,route){
  const roster=db.all(`SELECT id,revision FROM profiles WHERE id=? OR id IN
    (SELECT agent FROM roster WHERE team=?) ORDER BY id`,route.team,route.team)
  return createHash('sha256').update(JSON.stringify([route.session,route.bindingId,route.bindingRevision,
    route.team,route.leader,route.workspaceId,route.workspace,route.generation,roster])).digest('hex')
}

// Run provenance outlives the rule. Deleting/pausing a timer can never
// promote an already submitted worker to a normally privileged branch.
export function automationJob(db,run){
  return db.get(`SELECT session,team,member,fingerprint FROM team_session_runs
    WHERE run=? AND kind='mention' AND request LIKE '["automation",%'`,run)
}

export function automationAllowed(db,job,route,member){
  return route?.kind==='team'&&route.active&&!route.denied&&!route.pending&&!route.archived&&
    route.session===job.session&&route.team===job.team&&job.member===member&&
    job.fingerprint===automationScope(db,route)
}
