export type Coordinate={latitude:number;longitude:number};
export type Viewport=Coordinate & {latitudeDelta:number;longitudeDelta:number};
export type MapProperty={id:string;coordinate:Coordinate;address:string;demo?:boolean};
export const defaultRegion:Viewport={latitude:41.6528,longitude:-83.5379,latitudeDelta:0.018,longitudeDelta:0.018};
export function validCoordinate(v:unknown):v is Coordinate {if(!v||typeof v!=='object')return false;const c=v as Coordinate;return Number.isFinite(c.latitude)&&Math.abs(c.latitude)<=90&&Number.isFinite(c.longitude)&&Math.abs(c.longitude)<=180;}
export function validViewport(v:unknown):v is Viewport {if(!validCoordinate(v))return false;const r=v as Viewport;return Number.isFinite(r.latitudeDelta)&&r.latitudeDelta>0&&r.latitudeDelta<=180&&Number.isFinite(r.longitudeDelta)&&r.longitudeDelta>0&&r.longitudeDelta<=360;}
export function centered(c:Coordinate):Viewport{return {...c,latitudeDelta:0.008,longitudeDelta:0.008};}
export function coordinateId(c:Coordinate):string{return `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`;}
export function formatAddress(a:{streetNumber?:string|null;street?:string|null;city?:string|null;region?:string|null;postalCode?:string|null}):string{return [[a.streetNumber,a.street].filter(Boolean).join(' '),a.city,[a.region,a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');}
export const demoPins:MapProperty[]=[{id:'demo-1',coordinate:{latitude:41.654,longitude:-83.54},address:'Demo property A (fictional)',demo:true},{id:'demo-2',coordinate:{latitude:41.6548,longitude:-83.538},address:'Demo property B (fictional)',demo:true}];
export const demoTerritory:Coordinate[]=[{latitude:41.656,longitude:-83.542},{latitude:41.656,longitude:-83.535},{latitude:41.650,longitude:-83.535},{latitude:41.650,longitude:-83.542}];
export function viewportKey(userId:string,unitId:string,demo:boolean):string{return `scout.viewport.v1:${demo?'demo':encodeURIComponent(userId)+':'+encodeURIComponent(unitId)}`;}
