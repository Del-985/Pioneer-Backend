import {z} from 'zod';
import type {Snapshot} from './field-domain.js';

export const interactionRemovalInput=z.object({
 propertyId:z.string().min(5).max(300),
 visitId:z.string().uuid(),
 expectedLeadRevision:z.number().int().positive().max(2147483646).nullable(),
 confirmDoNotKnock:z.boolean()
}).strict();
export type InteractionRemovalInput=z.infer<typeof interactionRemovalInput>;

// Remove exactly one visit, preserving every unrelated property, lead and appointment.
// If this removes the last supporting appointment-set visit, the caller must explicitly
// confirm deletion of the unchanged associated lead. Scheduled and historical
// appointments are never deleted here.
export function removeInteraction(snapshot:Snapshot,input:InteractionRemovalInput){
 const property=snapshot.properties.find(p=>p.id===input.propertyId);
 const visit=property?.history.find(v=>v.id===input.visitId);
 if(!property||!visit)throw Error('Interaction no longer exists. Refresh and try again.');
 if(visit.disposition==='do_not_knock'&&!input.confirmDoNotKnock)throw Error('A Do Not Knock restriction requires explicit correction confirmation.');
 const remaining=property.history.filter(v=>v.id!==visit.id);
 const lead=snapshot.leads.find(l=>l.propertyId===property.id);
 const orphaned=lead&&(!remaining.length||(visit.disposition==='appointment_set'&&!remaining.some(v=>v.disposition==='appointment_set')))?lead:undefined;
 if(orphaned){
  if((snapshot.appointments??[]).some(a=>a.leadId===orphaned.id))throw Error('This interaction supports a lead with appointment records. It cannot be removed through interaction history.');
  if(input.expectedLeadRevision!==orphaned.revision)throw Error('Associated lead removal requires confirmation of the current lead revision. Refresh and try again.');
 }else if(input.expectedLeadRevision!==null)throw Error('Linked lead changed. Refresh before removing the interaction.');
 const next:Snapshot={...snapshot,properties:snapshot.properties.flatMap(p=>p.id===property.id?(remaining.length?[{...p,history:remaining}]:[]):[p]),leads:orphaned?snapshot.leads.filter(l=>l.id!==orphaned.id):snapshot.leads};
 return {snapshot:next,visit,removedLeadId:orphaned?.id??null,propertyRemoved:!remaining.length};
}
