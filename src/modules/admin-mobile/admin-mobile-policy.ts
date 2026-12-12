const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const unit='/business-units/'+uuid;
const exact=(path:string)=>new RegExp('^'+path+'/?$','i');
const reads=[
 exact('/overview'),exact('/legal-entities'),exact('/business-units'),exact('/users'),
 exact('/health'),exact('/health/ready'),
 exact(unit+'/(features|site|contacts|customers|employees|schedule|work-orders|forms|scout)'),
 exact(unit+'/reports/(summary|trial-balance)'),
 exact(unit+'/field/(reports|availability|shifts|routes|time)'),
 exact(unit+'/payroll/(rates|runs|accounts|labor-costs|adjustments|native/calculations|tax/calculations|payments|leave/balances|leave/requests|filings|compensation|provider-batches)'),
];
const writes:Record<string,RegExp[]>={
 POST:[exact('/legal-entities'),exact('/business-units'),exact(unit+'/(customers|employees|schedule|work-orders|forms)'),exact(unit+'/contacts/'+uuid+'/convert-to-customer'),exact(unit+'/field/reports/'+uuid+'/review'),exact(unit+'/field/time/entries/'+uuid+'/review'),exact(unit+'/payroll/leave/requests/'+uuid+'/review')],
 PATCH:[exact('/legal-entities/'+uuid),exact(unit),exact(unit+'/(customers|employees|schedule|work-orders|forms)/'+uuid),exact(unit+'/contacts/'+uuid+'/status')],
};
export function allowedMobileOperation(method:string,path:string):boolean {
 return (method==='GET'?reads:writes[method]??[]).some(r=>r.test(path));
}
export function hasMobileAdminAccess(access:ReadonlyArray<{role:{key:string};permissions:string[]}>):boolean{
 return access.some(a=>a.role.key!=='employee'&&a.permissions.length>0);
}
