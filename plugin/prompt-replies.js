import {createHash} from 'node:crypto'

// A reply acknowledges one question. It never accepts a plan, approves a
// tool, clears a failed run or retries work. Only keep the message reference.
export function initReplies(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS group_prompt_replies(
    session TEXT NOT NULL,binding TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,
    revision TEXT NOT NULL,reply TEXT NOT NULL,
    PRIMARY KEY(session,binding,kind,target))`)
}

export const promptKey=(session,binding,kind,target,version)=>createHash('sha256')
  .update(JSON.stringify([session,binding,kind,target,version])).digest('hex').slice(0,24)
export const intentRevision=r=>createHash('sha256').update(JSON.stringify([r.digest,r.updatedAt,r.rule,r.proposal])).digest('hex')
export const replyTag=text=>/^【答复((?: #[0-9a-f]{24}){1,256})】[^\n]*\n\s*\S/u.exec(text)?.[1].slice(2).split(' #')

// Shared between live projection, cold badges and leader context.
export const answeredSQL=(sid,binding,run,revision)=>`EXISTS(
  SELECT 1 FROM group_prompt_replies pr WHERE pr.session=${sid} AND pr.binding=${binding}
    AND pr.kind='review' AND pr.target=${run} AND pr.revision=${revision}
    AND NOT EXISTS(SELECT 1 FROM group_marks gm WHERE gm.session=pr.session AND gm.item=pr.reply
      AND (json_extract(gm.data,'$.deleted')=1 OR json_extract(gm.data,'$.edited')=1)))`
