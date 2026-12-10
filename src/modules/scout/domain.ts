export type Employment = {id:string;businessUnitId:string;businessName:string;displayName:string};
export type Profile = {user:{id:string;email:string;displayName:string};employment:Employment[]};
export type Session = {token:string;expiresAt:string;profile:Profile};
export const tabs = ['Map','Leads','Schedule','Stats','Settings'] as const;
export type Tab = typeof tabs[number];
export const dispositions = ['not_home','not_interested','follow_up','appointment_set','do_not_knock','existing_customer'] as const;
export type Disposition = typeof dispositions[number];
export function validSession(value:unknown, now=Date.now()):value is Session {
  if (!value || typeof value !== 'object') return false;
  const s=value as Partial<Session>;
  return typeof s.token==='string' && /^[A-Za-z0-9_-]{43,256}$/.test(s.token) && typeof s.expiresAt==='string' && Date.parse(s.expiresAt)>now+5000 && validProfile(s.profile);
}
export function validProfile(value:unknown):value is Profile {
  if (!value || typeof value!=='object') return false;
  const p=value as Partial<Profile>;
  return !!p.user && [p.user.id,p.user.email,p.user.displayName].every(v=>typeof v==='string' && v.length>0) && Array.isArray(p.employment) && p.employment.length>0 && p.employment.every(e=>!!e && [e.id,e.businessUnitId,e.businessName,e.displayName].every(v=>typeof v==='string' && v.length>0));
}
export function chooseEmployment(profile:Profile, unitId?:string):Employment|undefined {
  if (unitId) return profile.employment.find(e=>e.businessUnitId===unitId);
  return profile.employment.length===1 ? profile.employment[0] : undefined;
}
export const demoProfile:Profile={user:{id:'demo-user',email:'demo@example.invalid',displayName:'Demo Canvasser'},employment:[{id:'demo-employee',businessUnitId:'demo-unit',businessName:'Pioneer Outdoor Services (Demo)',displayName:'Demo Canvasser'}]};
