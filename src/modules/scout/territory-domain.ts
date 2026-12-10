export type Point={latitude:number;longitude:number};
export type Territory={id:string;name:string;color:string;boundary:Point[];revision:number};
export function validBoundary(p:Point[]):boolean{
 if(p.length<3||p.length>100||p.some(v=>!Number.isFinite(v.latitude)||!Number.isFinite(v.longitude)||v.latitude<24||v.latitude>50||v.longitude< -126||v.longitude> -66))return false;
 if(new Set(p.map(v=>v.latitude+','+v.longitude)).size!==p.length)return false;
 const orient=(a:Point,b:Point,c:Point)=>(b.longitude-a.longitude)*(c.latitude-a.latitude)-(b.latitude-a.latitude)*(c.longitude-a.longitude);
 const between=(a:Point,b:Point,c:Point)=>Math.min(a.latitude,b.latitude)<=c.latitude&&c.latitude<=Math.max(a.latitude,b.latitude)&&Math.min(a.longitude,b.longitude)<=c.longitude&&c.longitude<=Math.max(a.longitude,b.longitude);
 const intersects=(a:Point,b:Point,c:Point,d:Point)=>{const x=orient(a,b,c),y=orient(a,b,d),z=orient(c,d,a),w=orient(c,d,b);return (x===0&&between(a,b,c))||(y===0&&between(a,b,d))||(z===0&&between(c,d,a))||(w===0&&between(c,d,b))||((x>0)!==(y>0)&&(z>0)!==(w>0));};
 let area=0;
 for(let i=0;i<p.length;i++){const a=p[i]!,b=p[(i+1)%p.length]!;area+=(a.longitude-p[0]!.longitude)*(b.latitude-p[0]!.latitude)-(b.longitude-p[0]!.longitude)*(a.latitude-p[0]!.latitude);
  for(let j=i+1;j<p.length;j++){if(j===i+1||(i===0&&j===p.length-1))continue;if(intersects(a,b,p[j]!,p[(j+1)%p.length]!))return false;}}
 return Math.abs(area)>1e-10&&Math.abs(area)<10;
}
