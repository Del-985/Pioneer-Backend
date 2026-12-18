import {readFile} from 'node:fs/promises';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {type Identity,fullName,street} from './personnel-input.js';
import {unavailable,type Employment} from './personnel-vault.js';
const us=(v:string)=>v.slice(5,7)+'/'+v.slice(8,10)+'/'+v.slice(0,4);
const cash=(v:number)=>v?(v/100).toFixed(2):'';
export const editions={w4:'2026',it4:'01/24',i9:'01/20/25',review:'01/20/25',report:'02/2021'};
export type FormKind=keyof typeof editions;
export async function official(kind:FormKind,p:Identity,e:Employment,d:any,signature:string,day:string,prior?:string){
 const bytes=prior?Buffer.from(prior,'base64'):await readFile(new URL('../../../assets/onboarding/'+kind+'.pdf',import.meta.url));
 const doc=await PDFDocument.load(bytes,{updateMetadata:false}),page=doc.getPage(0);
 const font=await doc.embedFont(StandardFonts.Helvetica);
 function put(x:number,y:number,width:number,value:string|number,size=9){
  const s=String(value);if(!s)return;
  try{
   size=Math.min(size,width/font.widthOfTextAtSize(s,1));
   if(size<6.5)throw Error();
   page.drawText(s,{font,x,y:page.getHeight()-y,size});
  }catch{throw unavailable('Text exceeds the official form box or uses unsupported characters. Use the paper form without shortening legal information.');}
 }
 const name=[p.firstName,p.middle[0]].filter(Boolean).join(' '),last=[p.lastName,p.suffix].filter(Boolean).join(' ');
 const location=p.city+', '+p.state+' '+p.zip;
 const ssn=p.ssn.slice(0,3)+'-'+p.ssn.slice(3,5)+'-'+p.ssn.slice(5);
 if(kind==='w4'){
  put(96,104,175,name);put(277,104,193,last);put(479,104,95,ssn);put(96,129,375,street(p));put(96,153,375,location);
  put(116,d.status==='single'?164:d.status==='married_joint'?177:188,11,'X');
  if(d.twoJobs)put(565,411,10,'X');
  put(419,488,60,cash(d.child));put(419,501,60,cash(d.other));put(513,524,60,cash(d.credits));
  put(513,560,60,cash(d.income));put(513,596,60,cash(d.deductions));put(513,614,60,cash(d.extra));
  if(d.exempt)put(565,661,10,'X');
  put(104,698,345,signature);put(465,698,105,signature?us(day):'');
 }else if(kind==='it4'){
  put(39,224,310,fullName(p));put(360,224,205,ssn);put(39,260,530,street(p)+', '+location);
  put(39,296,310,d.district);put(360,296,150,d.code);
  [d.self,d.spouse,d.dependents,d.self+d.spouse+d.dependents,cash(d.extra)].forEach((val,i)=>put(491,344+i*24,76,val));
  put(40,717,303,signature);put(363,717,155,signature?us(day):'');
 }else if(kind==='i9'){
  put(43,184,154,last);put(205,184,135,p.firstName);put(349,184,60,p.middle[0]||'');put(422,184,153,d.otherNames);
  put(42,209,185,p.street);put(234,209,66,p.apt);put(306,209,148,p.city);put(463,209,40,p.state);put(510,209,65,p.zip);
  put(42,235,92,us(p.birth));if(d.includeSSN)[...p.ssn].forEach((n,i)=>put(153+i*11.58,235,8,n));
  put(183.5,267.5+12*['citizen','national','resident','authorized'].indexOf(d.status),10,'X');
  if(d.status==='resident')put(392,291,99,d.number);
  if(d.status==='authorized'){
   put(392,304,107,d.until?us(d.until):'N/A');
   if(d.idType==='alien')put(181,345,73,d.number);
   if(d.idType==='admission')put(277,345,92,d.number);
   if(d.idType==='passport')put(398,345,172,d.number+' / '+d.country);
  }
  put(44,369,319,signature);put(373,369,169,signature?us(day):'');
 }else if(kind==='review'){
  if(!prior||!e.hire)throw unavailable('Complete Section 1 and the hire date first.');
  const entry=(v:any,x:number,width:number,dy=0)=>[v.title,v.issuer,v.number,v.expires==='N/A'?'N/A':us(v.expires)].forEach((s,i)=>put(x,445+dy+18*i,width,s));
  d.listA.forEach((v:any,i:number)=>entry(v,127,134,72*i));
  if(d.listB)entry(d.listB,278,139);
  if(d.listC)entry(d.listC,422,151);
  put(270,532,299,d.notes);put(464,677,98,us(e.hire));
  put(38,706,245,d.examiner+', '+d.title);put(296,706,186,signature);put(491,706,83,signature?us(day):'');
  put(38,736,197,e.employer);put(246,736,325,d.address);
 }else{
  const boxes=(x:number,y:number,n:number,value:string,step=22.95)=>{
   if(value.length>n)throw unavailable('A name or address exceeds the boxes on JFS 07048. Report online using the full information.');
   [...value.toUpperCase()].forEach((s,i)=>put(x+step*i,y,12,s,11));
  };
  boxes(59,217,2,d.ein.slice(0,2));boxes(128,217,7,d.ein.slice(2));boxes(59,250,22,e.employer);
  boxes(59,284,22,d.address.slice(0,22));boxes(59,306,22,d.address.slice(22));boxes(60,340,11,d.city,23.5);
  boxes(341,340,2,d.state,20);boxes(441,340,5,d.zip,24);boxes(59,440,22,d.email);
  boxes(59,490,3,p.ssn.slice(0,3),22);boxes(147,490,2,p.ssn.slice(3,5),22);boxes(213,490,4,p.ssn.slice(5),22);
  boxes(59,524,18,p.firstName);boxes(540,524,1,p.middle[0]||'');boxes(59,557,22,last);
  boxes(59,590,22,street(p));boxes(60,624,11,p.city);boxes(345,624,2,p.state,21);boxes(441,624,5,p.zip.slice(0,5),24.5);
  boxes(60,657,8,us(e.hire!).replaceAll('/',''));boxes(312,657,8,us(p.birth).replaceAll('/',''));put(221,679,8,'X');
 }
 return Buffer.from(await doc.save({useObjectStreams:false}));
}
