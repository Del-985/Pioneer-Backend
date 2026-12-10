import type {Coordinate,MapProperty} from './map-domain.js';
import type {Disposition} from './domain.js';
export const labels:Record<Disposition,string>={not_home:'Not Home',not_interested:'Not Interested',follow_up:'Follow-Up',appointment_set:'Appointment Set',do_not_knock:'Do Not Knock',existing_customer:'Existing Customer'};
export const colors:Record<Disposition,string>={not_home:'#d4a72c',not_interested:'#dc5252',follow_up:'#9871d4',appointment_set:'#27965c',do_not_knock:'#35383e',existing_customer:'#4084cc'};
export type Visit={id:string;employeeId:string;at:string;disposition:Disposition;note:string};
export type Property=MapProperty & {history:Visit[]};
export type RecordInput={id:string;address:string;coordinate:Coordinate;disposition:Disposition;note:string};
export function addressKey(address:string){return address.normalize('NFKC').toLowerCase().replace(/[.,]/g,' ').replace(/\s+/g,' ').trim();}
export function cleanAddress(address:string){const a=address.trim();if(a.length<5||a.length>300||/unverified|address unavailable/i.test(a))throw Error('Confirm the full street address before saving.');return a;}
export function current(p:Property){return p.history[p.history.length-1]?.disposition;}
export function addVisit(properties:Property[],input:RecordInput,employeeId:string,at:string):Property[]{
 if(!Object.prototype.hasOwnProperty.call(labels,input.disposition)||input.note.length>1000||!input.id||!employeeId||!Number.isFinite(Date.parse(at))||!Number.isFinite(input.coordinate.latitude)||Math.abs(input.coordinate.latitude)>90||!Number.isFinite(input.coordinate.longitude)||Math.abs(input.coordinate.longitude)>180)throw Error('Invalid interaction.');
 const address=cleanAddress(input.address),id=addressKey(address),prior=properties.find(p=>p.id===id);
 if(properties.some(p=>p.history.some(v=>v.id===input.id)))return properties;
 if(prior&&current(prior)==='do_not_knock')throw Error('Do not knock: this property is blocked.');
 const next:Property={id,address:prior?.address??address,coordinate:prior?.coordinate??input.coordinate,history:[...(prior?.history??[]),{id:input.id,employeeId,at,disposition:input.disposition,note:input.note.trim()}]};
 return [...properties.filter(p=>p.id!==id),next];
}
export function counts(properties:Property[],employeeId:string,day:string){const visits=properties.flatMap(p=>p.history).filter(v=>v.employeeId===employeeId&&localDay(v.at)===day);return {interactions:visits.length,contacts:visits.filter(v=>['not_interested','follow_up','appointment_set'].includes(v.disposition)).length,sets:visits.filter(v=>v.disposition==='appointment_set').length};}
export function localDay(at:string){const d=new Date(at);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export function ledgerKey(user:string,unit:string){return `scout.ledger.demo.v1:${encodeURIComponent(user)}:${encodeURIComponent(unit)}`;}
