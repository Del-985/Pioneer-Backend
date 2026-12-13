// Emergency controls are independent of OTA signing and publication credentials.
type Env=Record<string,string|undefined>;
export function scoutUpdatePolicy(env:Env){
 const invalidFlag=(v:string|undefined)=>v!==undefined&&v!==''&&v!=='true'&&v!=='false';
 const hashes=(env.SCOUT_REVOKED_UPDATE_SHA256??'').split(',').map(s=>s.trim()).filter(Boolean);
 const invalid=invalidFlag(env.SCOUT_UPDATE_DISTRIBUTION_PAUSED)||invalidFlag(env.SCOUT_UPDATE_PUBLICATION_PAUSED)||hashes.some(s=>!/^[a-f0-9]{64}$/.test(s));
 const distributionPaused=invalid||env.SCOUT_UPDATE_DISTRIBUTION_PAUSED==='true';
 const publicationPaused=distributionPaused||env.SCOUT_UPDATE_PUBLICATION_PAUSED==='true';
 const revokedSet=new Set(hashes);
 return {distributionPaused,publicationPaused,revoked:(sha:string)=>invalid||revokedSet.has(sha)};
}
