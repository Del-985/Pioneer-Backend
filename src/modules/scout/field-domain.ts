import {changeAppointment} from './appointment-domain.js';
import type {Appointment,AppointmentInput} from './appointment-domain.js';
import {addVisit, current} from './canvass-domain.js';
import type {Property,RecordInput} from './canvass-domain.js';
export const services=['Lawn Mowing','Trimming','Landscaping','Flower Beds','Brick Borders','Yard Cleanup','Snow Removal','Salting','Other'] as const;
export const statuses=['new','follow_up','estimate_requested','appointment_requested'] as const;
export type Lead={id:string;propertyId:string;name:string;label?:string|undefined;phone:string;email:string;services:string[];frequency:'one_time'|'recurring'|'undecided';status:typeof statuses[number];notes:string;followUp:string;consent:boolean;photo?:string;employeeId:string;updatedAt:string;revision:number};
export type LeadInput=Omit<Lead,'employeeId'|'updatedAt'|'revision'>;
export type Mutation={id:string;kind:'visit';input:RecordInput;at:string}|{id:string;kind:'lead';input:LeadInput;expectedRevision:number;at:string}|{id:string;kind:'appointment';input:AppointmentInput;expectedRevision:number;at:string};
export type Snapshot={properties:Property[];leads:Lead[];appointments?:Appointment[]};
export type Pending={mutation:Mutation;error?:string};
export type FieldState={snapshot:Snapshot;queue:Pending[];lastSync:string|null};
export const emptyState=():FieldState=>({snapshot:{properties:[],leads:[],appointments:[]},queue:[],lastSync:null});
// Older Scout clients did not send a label. Preserve their service-based categorization.
export function leadLabel(l:LeadInput){return l.label===undefined?(l.services[0]??''):l.label.trim();}
export function validateLead(l:LeadInput){
 const label=leadLabel(l),phone=l.phone;
 if(!l.id||!l.propertyId||!l.name.trim()||l.name.length>150||!label||label.length>150||!/^\+?[\d ().-]{7,25}$/.test(phone)||phone.replace(/\D/g,'').length<7||(l.email!==''&&!/^\S+@\S+\.\S+$/.test(l.email))||l.email.length>254||new Set(l.services).size!==l.services.length||l.services.some(s=>!services.includes(s as typeof services[number]))||!['one_time','recurring','undecided'].includes(l.frequency)||!statuses.includes(l.status)||l.notes.length>2000||(l.followUp!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(l.followUp))||(l.photo!==undefined&&(!/^[A-Za-z0-9+/]+={0,2}$/.test(l.photo)||l.photo.length>350000)))throw Error('Check name, phone, label and any optional information provided.');
}
export function applyMutation(snapshot:Snapshot,m:Mutation,employeeId:string):Snapshot{
 if(m.kind==='visit')return {...snapshot,properties:addVisit(snapshot.properties,m.input,employeeId,m.at)};
 if(m.kind==='appointment'){const lead=snapshot.leads.find(l=>l.id===m.input.leadId);if(!lead)throw Error('Appointment requires a recorded lead.');const property=snapshot.properties.find(p=>p.id===lead.propertyId);return {...snapshot,appointments:changeAppointment(snapshot.appointments??[],m.input,m.expectedRevision,employeeId,m.at,!!property&&current(property)!=='do_not_knock'&&lead.consent)};}
 const l=m.input;validateLead(l);const property=snapshot.properties.find(p=>p.id===l.propertyId);if(!property||current(property)==='do_not_knock')throw Error('Select an eligible recorded property.');
 const prior=snapshot.leads.find(x=>x.id===l.id);if((prior?.revision??0)!==m.expectedRevision)throw Error('Lead changed elsewhere. Review the server record.');
 if(prior&&prior.propertyId!==l.propertyId)throw Error('Cannot move a lead to another property.');
 if(snapshot.leads.some(x=>x.id!==l.id&&x.propertyId===l.propertyId))throw Error('A lead already exists for this property. Edit that lead instead.');
 return {...snapshot,leads:[...snapshot.leads.filter(x=>x.id!==l.id),{...l,label:leadLabel(l),employeeId:prior?.employeeId??employeeId,updatedAt:m.at,revision:m.expectedRevision+1}]};
}
export function projection(state:FieldState,employee:string):Snapshot{let s=state.snapshot;for(const p of state.queue){if(p.error)continue;try{s=applyMutation(s,p.mutation,employee);}catch{/* retained in outbox for explicit server resolution */}}return s;}
export function queueMutation(state:FieldState,m:Mutation,employee:string):FieldState{if(state.queue.some(p=>p.mutation.id===m.id))return state;applyMutation(projection(state,employee),m,employee);return {...state,queue:[...state.queue,{mutation:m}]};}
export function acknowledge(state:FieldState,id:string,snapshot:Snapshot):FieldState{return {...state,snapshot,queue:state.queue.filter(p=>p.mutation.id!==id),lastSync:new Date().toISOString()};}
export function reject(state:FieldState,id:string,error:string):FieldState{return {...state,queue:state.queue.map(p=>p.mutation.id===id?{...p,error}:p)};}
export function matchesLead(l:Lead,q:string){return [l.name,leadLabel(l),l.phone,l.email,l.propertyId,...l.services].join(' ').toLowerCase().includes(q.trim().toLowerCase());}

// Apply both records before writing the encrypted demo snapshot; a failed lead leaves no visit behind.
export function applyAppointmentSet(snapshot:Snapshot,visit:RecordInput,lead:LeadInput,employeeId:string,at:string,expectedRevision:number):Snapshot{
 if(visit.disposition!=='appointment_set')throw Error('Appointment Set is required.');
 const next=applyMutation(snapshot,{id:visit.id,kind:'visit',input:visit,at},employeeId);
 const property=next.properties.find(p=>p.history.some(v=>v.id===visit.id));
 if(!property||property.id!==lead.propertyId)throw Error('Lead must match the confirmed property.');
 const prior=snapshot.leads.find(l=>l.propertyId===property.id);
 if(prior){if(prior.id!==lead.id)throw Error('A lead already exists for this property.');}
 return applyMutation(next,{id:lead.id,kind:'lead',input:lead,expectedRevision,at},employeeId);
}
