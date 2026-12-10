export const appointmentStatuses=['scheduled','completed','cancelled','no_show'] as const;
export type AppointmentStatus=typeof appointmentStatuses[number];
export type AppointmentInput={id:string;leadId:string;start:string;end:string;notes:string;status:AppointmentStatus};
export type Appointment=AppointmentInput & {employeeId:string;revision:number;updatedAt:string};
export function validateAppointment(a:AppointmentInput){
 const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
 const start=Date.parse(a.start),end=Date.parse(a.end);
 if(!a.id||!a.leadId||!iso.test(a.start)||!iso.test(a.end)||!Number.isFinite(start)||!Number.isFinite(end)||end-start<15*60000||end-start>8*3600000||a.notes.length>2000||!appointmentStatuses.includes(a.status))throw Error('Appointment must have a valid UTC start, 15-minute to 8-hour duration, and valid status.');
}
export function overlaps(a:AppointmentInput,b:AppointmentInput){return Date.parse(a.start)<Date.parse(b.end)&&Date.parse(b.start)<Date.parse(a.end);}
export function changeAppointment(items:Appointment[],input:AppointmentInput,expectedRevision:number,employeeId:string,at:string,eligible:boolean){
 validateAppointment(input);const previous=items.find(a=>a.id===input.id);
 if((previous?.revision??0)!==expectedRevision)throw Error('Appointment changed elsewhere. Refresh before editing.');
 if(previous&&(previous.employeeId!==employeeId||previous.leadId!==input.leadId))throw Error('Cannot change another employee’s appointment or move it to another lead.');
 if(!previous&&input.status!=='scheduled')throw Error('New appointments must be scheduled.');
 if(previous&&previous.status!=='scheduled')throw Error('Closed appointments cannot be edited.');
 if(input.status==='scheduled'){
  if(!eligible)throw Error('This lead cannot be scheduled.');
  if(Date.parse(input.start)<Date.parse(at))throw Error('Appointment start must be in the future.');
  if(items.some(a=>a.id!==input.id&&a.status==='scheduled'&&(a.employeeId===employeeId||a.leadId===input.leadId)&&overlaps(a,input)))throw Error('Appointment overlaps an existing booking.');
 }else if(input.status!=='cancelled'&&Date.parse(input.start)>Date.parse(at))throw Error('Cannot close a future appointment as completed or no show.');
 if(previous&&input.status!=='scheduled'&&(input.start!==previous.start||input.end!==previous.end))throw Error('Closing an appointment must preserve its scheduled time.');
 return [...items.filter(a=>a.id!==input.id),{...input,employeeId,revision:expectedRevision+1,updatedAt:at}];
}
// Parse explicit local device wall time. Reject invalid days and DST gaps rather than silently shifting them.
export function localAppointmentTime(value:string){const m=/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(value);if(!m)throw Error('Use YYYY-MM-DD HH:mm in your device time zone.');const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]),h=Number(m[4]),mi=Number(m[5]);const t=new Date(y,mo-1,d,h,mi,0,0);if(t.getFullYear()!==y||t.getMonth()!==mo-1||t.getDate()!==d||t.getHours()!==h||t.getMinutes()!==mi)throw Error('Invalid or unavailable local time.');return t.toISOString();}
export function formatLocalAppointment(value:string){const t=new Date(value),p=(n:number)=>String(n).padStart(2,'0');return `${t.getFullYear()}-${p(t.getMonth()+1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;}
