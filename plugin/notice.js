// Keep user-facing errors independent of Store, authorization and team
// generation. The host may load those modules in different orders.
export class Notice extends Error {}
export function need(ok, text) { if (!ok) throw new Notice(text) }
