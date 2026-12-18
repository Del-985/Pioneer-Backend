import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {PDFDocument,StandardFonts,PDFTextField,PDFCheckBox,PDFRadioGroup,type PDFFont,rgb} from 'pdf-lib';
import type {OfficialAnnualForm,FormEmployer} from './payroll-annual-form-input.js';
import {type Figures,type ExternalTaxRecord,form940Figures,w2LocalRows,w3FormFigures,toledoFormFigures} from './payroll-annual-form-math.js';
type Packet={year:number;employerName:string;figures:Figures;externalRecords:ExternalTaxRecord[]};
const amount=(n:number)=>{if(!Number.isSafeInteger(n))throw Error('Unsafe form amount');return (n/100).toFixed(2);};
const employerAddress=(name:string,e:FormEmployer)=>[name,e.street,e.city+', '+e.state+' '+e.zip].join('\n');
const streetAddress=(e:Pick<FormEmployer,'street'|'city'|'state'|'zip'>)=>[e.street,e.city+', '+e.state+' '+e.zip].join('\n');
async function load(year:number,name:string,compressed=false){
 const bytes=await readFile(resolve('assets/tax/'+year+'/'+name+(compressed?'.gz':'')));
 const doc=await PDFDocument.load(compressed?gunzipSync(bytes):bytes);const form=doc.getForm();if(form.hasXFA())form.deleteXFA();
 return{doc,form,font:await doc.embedFont(StandardFonts.Helvetica)};
}
function fitText(field:PDFTextField,value:unknown,font:PDFFont,max=9){
 const v=String(value),w=field.acroField.getWidgets()[0];if(!w)throw Error('Form field widget missing');
 const rect=w.getRectangle(),lines=v.split('\n');let size=max;
 while(size>=7&&(lines.some(l=>font.widthOfTextAtSize(l,size)>rect.width-3)||lines.length*(size+2)>rect.height+1))size-=0.5;
 if(size<7)throw Error('An identity or amount does not fit the official form; verify the entry and prepare manually.');
 field.acroField.setDefaultAppearance('/Helv '+size+' Tf 0 g');field.setFontSize(size);field.setText(v);
}
function pickPages(doc:PDFDocument,keep:number[]){
 const form=doc.getForm(),pages=doc.getPages();const wanted=new Set(keep.map(i=>pages[i]!.ref.toString()));
 const pageIds=new Set(pages.map(p=>p.ref.toString()));
 for(const f of form.getFields()){
  const widgets=f.acroField.getWidgets();
  if(widgets.length&&widgets.every(w=>{const p=w.P()?.toString();return p&&pageIds.has(p)&&!wanted.has(p);}))form.acroForm.removeField(f.acroField);
 }
 for(let i=pages.length-1;i>=0;i--)if(!keep.includes(i))doc.removePage(i);
}
function onPage(d:PDFDocument,page:number,short:string,top=false){
 const p=d.getPage(page),matches=d.getForm().getFields().filter(f=>f.getName().endsWith('.'+short)&&f.acroField.getWidgets().some(w=>w.P()?.toString()===p.ref.toString()&&(!top||w.getRectangle().y>p.getHeight()/2)));
 if(matches.length!==1)throw Error('Official form field mapping does not match template.');return matches[0]!;
}
function setPage(doc:PDFDocument,page:number,short:string,val:unknown,font:PDFFont,top=false){
 const field=onPage(doc,page,short,top);if(!(field instanceof PDFTextField))throw Error('Unexpected official form field type');
 fitText(field,val,font);
}
function checkPage(doc:PDFDocument,page:number,short:string){const f=onPage(doc,page,short);if(!(f instanceof PDFCheckBox))throw Error('Unexpected checkbox');f.check();}
async function finish(doc:PDFDocument,font:PDFFont,title:string,subject:string){
 doc.getForm().updateFieldAppearances(font);doc.setTitle(title);doc.setSubject(subject);doc.setAuthor('');return doc.save();
}
export async function official940(packet:Packet,input:Extract<OfficialAnnualForm,{kind:'form-940'}>){
 if(packet.year!==2026)throw Error('Official Form 940 template not available for this tax year.');
 const {doc,font}=await load(packet.year,'f940.pdf'),e=input.employer,l=form940Figures(packet.figures,packet.externalRecords,packet.year,input.priorCreditCents);
 const text=(page:number,short:string,v:unknown)=>setPage(doc,page,short,v,font);
 const cents=(page:number,prefix:string,i:number,n:number)=>{text(page,prefix+i+'[0]',String(Math.floor(n/100)));text(page,prefix+(i+1)+'[0]',String(n%100).padStart(2,'0'));};
 const p1=(i:number,v:unknown)=>text(0,'f1_'+i+'[0]',v),p2=(i:number,v:unknown)=>text(1,'f2_'+i+'[0]',v);
 p1(1,e.ein.slice(0,2));p1(2,e.ein.slice(2));p1(3,packet.employerName);p1(5,e.street);p1(6,e.city);p1(7,e.state);p1(8,e.zip);
 if(l.line3===0)checkPage(doc,0,'c1_3[0]');else{p1(12,'O');p1(13,'H');}
 for(const [i,n] of [[14,l.line3],[18,l.line5],[20,l.line6],[22,l.line7],[24,l.line8],[32,l.line12],[34,l.line13]] as const)cents(0,'f1_',i,n);
 if(l.line14)cents(0,'f1_',36,l.line14);
 if(l.line15){cents(0,'f1_',38,l.line15);checkPage(doc,0,input.overpaymentChoice==='carry_forward'?'c1_13[0]':'c1_13[1]');}
 p2(1,packet.employerName);p2(2,e.ein.slice(0,2));p2(3,e.ein.slice(2));
 if(l.line12>50000){l.quarters.forEach((n,i)=>{if(n)cents(1,'f2_',4+i*2,n);});cents(1,'f2_',12,l.line12);}
 checkPage(doc,1,'c2_1[1]');p2(17,e.signerName);p2(18,e.signerTitle);p2(19,e.phone);
 pickPages(doc,[0,1]);
 return finish(doc,font,'Unsigned Form 940 - 2026','Review both pages and sign before filing. No payment or filing was initiated.');
}
export async function officialW2(packet:Packet,input:Extract<OfficialAnnualForm,{kind:'form-w2'}>){
 if(![2026,2027].includes(packet.year))throw Error('Official W-2 template not available.');
 const person=packet.figures.people.find(p=>p.personKey===input.employee.personKey);
 if(!person||person.qualifiedOvertimeCents===null)throw Error('Employee is not in the reviewed packet.');
 const rows=w2LocalRows(person),b=person.boxes,e=input.employer,emp=input.employee;
 if(!e.ohioAccount)throw Error('Ohio withholding account ID is required for W-2.');
 const {doc,font}=await load(packet.year,'fw2.pdf',true);
 // The official forms have two blank copies per sheet. Populate only the upper copy.
 // Copy A is never included; the black recipient copies are approved for printing.
 const filled=input.copy==='employee'?[3,5,7]:[2,9];
 const pages=input.copy==='employee'?[3,4,5,6,7,8]:[2,9];
 const short=(i:number)=>'f2_'+String(i).padStart(2,'0')+'[0]';
 for(const p of filled){
  const set=(i:number,v:unknown)=>setPage(doc,p,short(i),v,font,true),cash=(i:number,n:number)=>set(i,amount(n));
  set(1,emp.ssn.slice(0,3)+'-'+emp.ssn.slice(3,5)+'-'+emp.ssn.slice(5));set(2,e.ein.slice(0,2)+'-'+e.ein.slice(2));set(3,employerAddress(packet.employerName,e));
  set(5,emp.firstName);set(6,emp.lastName);if(emp.suffix)set(7,emp.suffix);set(8,streetAddress(emp));
  for(const [i,n] of [[9,b.box1],[10,b.box2],[11,b.box3],[12,b.box4],[13,b.box5],[14,b.box6]] as const)cash(i,n);
  if(person.qualifiedOvertimeCents>0){set(20,'TT');cash(21,person.qualifiedOvertimeCents);}
  const shift=packet.year===2027?1:0;
  set(31+shift,'OH');set(32+shift,e.ohioAccount);cash(35+shift,b.box16);cash(37+shift,b.box17);
  rows.forEach((r,i)=>{cash(39+shift+i,r.wages);cash(41+shift+i,r.tax);set(43+shift+i,r.locality);});
 }
 pickPages(doc,pages);
 return finish(doc,font,'Form W-2 '+packet.year+' - '+(input.copy==='employee'?'Copies B C 2':'Copies 1 D'),'Confidential employee tax statement. Only upper form on each two-per-page sheet is completed. Copy A is not included.');
}
export async function officialW3(packet:Packet,input:Extract<OfficialAnnualForm,{kind:'form-w3'}>){
 if(!packet.figures.people.length)throw Error('No W-2s to transmit.');
 if(!input.employer.ohioAccount)throw Error('Ohio withholding account ID is required for W-3.');
 const {doc,font}=await load(packet.year,'fw3.pdf',true),e=input.employer,b=w3FormFigures(packet.figures);
 const set=(i:number,v:unknown)=>setPage(doc,1,'f1_'+String(i).padStart(2,'0')+'[0]',v,font);
 const f=doc.getForm();f.getCheckBox(f.getFields().find(x=>x.getName().includes('.b'+input.payerKind+'[0].c1_1[0]'))!.getName()).check();
 f.getCheckBox(f.getFields().find(x=>x.getName().includes('.None[0].c1_2[0]'))!.getName()).check();
 set(2,b.count);set(4,e.ein.slice(0,2)+'-'+e.ein.slice(2));set(5,packet.employerName);set(6,streetAddress(e));
 for(const [i,n] of [[8,b.box1],[9,b.box2],[10,b.box3],[11,b.box4],[12,b.box5],[13,b.box6],[25,b.box16],[26,b.box17],[27,b.localWages],[28,b.localTax]] as const)set(i,amount(n));
 set(23,'OH');set(24,e.ohioAccount);set(29,input.contactName);set(30,e.phone);set(32,input.contactEmail);set(33,e.signerTitle);
 // Retain the IRS caution page and place a visible warning below the form, not over a data field.
 doc.getPage(1).drawText('INFORMATIONAL COPY - DO NOT FILE WITH SSA', {x:37,y:12,size:10,font,color:rgb(0.75,0,0)});
 return finish(doc,font,'Form W-3 '+packet.year+' - informational copy','Downloadable Form W-3 is not an SSA-scannable filing copy. Enter verified totals in SSA Business Services Online or use approved paper forms.');
}
export async function officialToledoW3(packet:Packet,input:Extract<OfficialAnnualForm,{kind:'toledo-w3'}>){
 if(packet.year!==2026)throw Error('Official Toledo W-3 template not available for this tax year.');
 const {doc,font,form}=await load(packet.year,'toledo-withholding.pdf'),e=input.employer,f=toledoFormFigures(packet.figures,packet.externalRecords,packet.year);
 const set=(name:string,v:unknown)=>fitText(form.getTextField(name),v,font),cash=(name:string,n:number)=>set(name,amount(n));
 set('1',f.w2Count);cash('2',f.wages);cash('AS SHOWN BY EMPLOYEES W2 FORMS SHOULD 1',f.withheld);cash('AS SHOWN BY EMPLOYEES W2 FORMS SHOULD 2',0);cash('AS SHOWN BY EMPLOYEES W2 FORMS SHOULD 3',f.withheld);
 set('FEIN_14',e.ein.slice(0,2)+'-'+e.ein.slice(2));set('TOLEDO ACCOUNT_14',input.toledoAccount);set('Name Street Address City State Zip_R',employerAddress(packet.employerName,e));
 form.getRadioGroup('SHOULD YOUR ACCOUNT BE DEACTIVATED').select('NO');form.getRadioGroup('DID YOUR EMPLOYEES REMOTE WORK DURING 2026').select('NO_2');
 f.monthly.forEach((n,i)=>cash(i===0?'1_2':i===1?'2_2':String(i+1),n));
 cash('13',f.remitted);cash('7  BALANCE OF TAX LINE 5  LINE 6',f.balance);
 if(f.balance<0){form.getCheckBox('REFUND AMOUNT').check();cash('COMMISSIONER OF TAXATION',-f.balance);}else form.getCheckBox('REFUND AMOUNT').uncheck();
 set('PRINTED NAME REQUIRED',e.signerName);set('TITLE_14',e.signerTitle);set('PHONE_14',e.phone);
 pickPages(doc,[4]);
 return finish(doc,font,'Unsigned City of Toledo W-3 - 2026','Review, sign and detach the annual reconciliation at the cut line. Attach required W-2 copies. No filing or payment initiated.');
}
