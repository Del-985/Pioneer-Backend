const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const slug='[a-z0-9]+(?:-[a-z0-9]+)*';
const unit='/business-units/'+uuid;
const exact=(path:string)=>new RegExp('^'+path+'/?$','i');
const reads=[
 exact(unit+'/employees/'+uuid+'/onboarding/checklist'),
 exact('/overview'),exact('/legal-entities'),exact('/business-units'),exact('/users'),
 exact('/reporting/consolidated'),exact('/access/(roles|permissions)'),exact('/sites/'+slug),
 exact('/users/'+uuid+'/(role-assignments|security/sessions)'),
 exact(unit+'/(estimates|invoices|payments)'),exact(unit+'/(estimates|invoices)/'+uuid),
 exact(unit+'/customer-portal/(availability|bookings|requests)'),
 exact(unit+'/forms/'+uuid+'/(content|download)'),exact(unit+'/field/reports/'+uuid+'/photos'),exact(unit+'/field/photos/'+uuid+'/content'),
 exact(unit+'/payroll/(tax/external-records|paid-report|filings/context|annual/context)'),exact(unit+'/payroll/filings/'+uuid+'(?:/form-941|/worksheet)?'),
 exact(unit+'/payroll/annual/'+uuid+'(?:/worksheet)?'),exact(unit+'/payroll/tax/external-records/'+uuid+'/settlement'),exact(unit+'/payroll/payments/'+uuid+'/(statement|settlement)'),exact(unit+'/payroll/adjustments/'+uuid+'/events'),exact(unit+'/payroll/runs/'+uuid+'/(tax/openings|tax/known-wages|provider/export)'),
 exact('/health'),exact('/health/ready'),
 exact(unit+'/(features|site|contacts|customers|employees|schedule|work-orders|forms|scout)'),
 exact(unit+'/reports/(summary|trial-balance)'),
 exact(unit+'/field/time/entries/'+uuid+'/history'),exact(unit+'/field/time/clock'),
 exact(unit+'/payroll/runs/'+uuid+'(?:/(native|tax|provider))?'),
 exact(unit+'/payroll/(native/deductions|tax/elections)'),
 exact(unit+'/field/(reports|availability|shifts|routes|time)'),
 exact(unit+'/payroll/(rates|runs|accounts|labor-costs|adjustments|native/calculations|tax/calculations|payments|leave/balances|leave/requests|filings|annual|compensation|provider-batches)'),
];
const writes:Record<string,RegExp[]>={
 POST:[exact('/users'),exact('/users/'+uuid+'/role-assignments'),exact('/users/'+uuid+'/security/(password-reset|sessions/revoke-all)'),exact('/sites/'+slug+'/pages'),
 exact(unit+'/(estimates|invoices|payments)'),exact(unit+'/estimates/'+uuid+'/(schedule|invoice)'),exact(unit+'/customer-portal/availability'),
 exact(unit+'/forms/upload-intent'),exact(unit+'/forms/'+uuid+'/(content|complete)'),
 exact(unit+'/payroll/(adjustments|native/deductions|tax/elections|tax/external-records|filings|annual)'),
 exact(unit+'/payroll/adjustments/'+uuid+'/(approve|void|post|reverse)'),
 exact(unit+'/payroll/runs/'+uuid+'/(tax/openings|tax/prepare|tax/approve|tax/void|payments|provider/prepare|provider/submitted|provider/import)'),
 exact(unit+'/payroll/payments/'+uuid+'/(reverse|settlement)'),exact(unit+'/payroll/(filings|annual)/'+uuid+'/review'),exact(unit+'/payroll/tax/external-records/'+uuid+'/settlement'),
 exact('/legal-entities'),exact('/business-units'),exact(unit+'/(customers|employees|schedule|work-orders|forms)'),exact(unit+'/contacts/'+uuid+'/convert-to-customer'),exact(unit+'/field/reports/'+uuid+'/review'),exact(unit+'/field/time/entries/'+uuid+'/review'),exact(unit+'/payroll/leave/requests/'+uuid+'/review'),
 exact(unit+'/employees/'+uuid+'/(invite|password-reset)'),exact(unit+'/field/(shifts|routes|time/entries)'),
 exact(unit+'/field/time/clock/'+uuid+'/(in|out)'),
 exact(unit+'/field/shifts/'+uuid+'/offers'),exact(unit+'/field/time/entries/'+uuid+'/close'),
 exact(unit+'/payroll/(rates|runs|compensation)'),exact(unit+'/payroll/runs/'+uuid+'/(approve|void|post|native/prepare|native/approve|native/void)'),
 exact(unit+'/scout/(territories|interactions/remove)'),exact(unit+'/scout/territories/'+uuid+'/archive')],
 PATCH:[exact('/users/'+uuid),exact(unit+'/(estimates|invoices|payments)/'+uuid),exact(unit+'/customer-portal/(availability|bookings|requests)/'+uuid),exact('/legal-entities/'+uuid),exact(unit),exact(unit+'/(customers|employees|schedule|work-orders|forms)/'+uuid),exact(unit+'/contacts/'+uuid+'/status'),exact(unit+'/field/(shifts|routes)/'+uuid),exact(unit+'/field/time/entries/'+uuid)],
 PUT:[exact(unit+'/features'),exact('/sites/'+slug+'/(profile|pages/'+slug+'|business-units/'+slug+')'),exact(unit+'/scout/(grants|territories)/'+uuid)],
 DELETE:[exact('/users/'+uuid+'/role-assignments/'+uuid),exact('/users/'+uuid+'/security/sessions/'+uuid)],
};
export function allowedMobileOperation(method:string,path:string):boolean {
 return (method==='GET'?reads:writes[method]??[]).some(r=>r.test(path));
}
export function hasMobileAdminAccess(access:ReadonlyArray<{role:{key:string};permissions:string[]}>):boolean{
 return access.some(a=>a.role.key!=='employee'&&a.permissions.length>0);
}
