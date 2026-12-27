import {textOf,digestOf} from './group-followups.js'

// The public timeline renders files inline. Keep the original text and
// attachment identity separate, even in the text-only timeline projection.
// Nothing extra is serialized to the client or copied into a change note.
const originals=new WeakMap()
export function bindStepText(item,m){
  if(m.content.some(b=>b.type==='image'||b.type==='file'))
    originals.set(item,{text:textOf(m),mediaDigest:digestOf(m)})
  return item
}
export const stepSource=item=>originals.get(item)||item
