const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const unit='/business-units/'+uuid;
const exact=(path:string)=>new RegExp('^'+path+'/?$','i');
const reads=[
 exact('/overview'),exact('/legal-entities'),exact('/business-units'),exact('/users'),
 exact('/health'),exact('/health/ready'),
 exact(unit+'/(features|site|contacts|customers|employees|schedule|work-orders|forms|scout)'),
 exact(unit+'/reports/(summary|trial-balance)'),
 exact(unit+'/field/time/entries/'+uuid+'/history'),
 exact(unit+'/payroll/runs/'+uuid+'(?:/(native|tax|provider))?'),
 exact(unit+'/payroll/(native/deductions|tax/elections)'),
 exact(unit+'/field/(reports|availability|shifts|routes|time)'),
 exact(unit+'/payroll/(rates|runs|accounts|labor-costs|adjustments|native/calculations|tax/calculations|payments|leave/balances|leave/requests|filings|compensation|provider-batches)'),
];
const writes:Record<string,RegExp[]>={
 POST:[exact('/legal-entities'),exact('/business-units'),exact(unit+'/(customers|employees|schedule|work-orders|forms)'),exact(unit+'/contacts/'+uuid+'/convert-to-customer'),exact(unit+'/field/reports/'+uuid+'/review'),exact(unit+'/field/time/entries/'+uuid+'/review'),exact(unit+'/payroll/leave/requests/'+uuid+'/review'),
 exact(unit+'/employees/'+uuid+'/(invite|password-reset)'),exact(unit+'/field/(shifts|routes|time/entries)'),
 exact(unit+'/field/shifts/'+uuid+'/offers'),exact(unit+'/field/time/entries/'+uuid+'/close'),
 exact(unit+'/payroll/(rates|runs|compensation)'),exact(unit+'/payroll/runs/'+uuid+'/(approve|void|post|native/prepare|native/approve|native/void)'),
 exact(unit+'/scout/(territories|interactions/remove)'),exact(unit+'/scout/territories/'+uuid+'/archive')],
 PATCH:[exact('/legal-entities/'+uuid),exact(unit),exact(unit+'/(customers|employees|schedule|work-orders|forms)/'+uuid),exact(unit+'/contacts/'+uuid+'/status'),exact(unit+'/field/(shifts|routes)/'+uuid),exact(unit+'/field/time/entries/'+uuid)],
 PUT:[exact(unit+'/scout/(grants|territories)/'+uuid)],
};
export function allowedMobileOperation(method:string,path:string):boolean {
 return (method==='GET'?reads:writes[method]??[]).some(r=>r.test(path));
}
export function hasMobileAdminAccess(access:ReadonlyArray<{role:{key:string};permissions:string[]}>):boolean{
 return access.some(a=>a.role.key!=='employee'&&a.permissions.length>0);
}
