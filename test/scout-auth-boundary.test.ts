import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Scout sessions use a separate audience and web remains default',()=>{
 const source=read('src/modules/auth/auth.service.ts');
 assert.match(source,/audience: 'web' \| 'scout' \| 'admin_mobile' \| 'employee' = 'web'/);
 assert.match(source,/s\.audience = \$2/);
 assert.match(source,/\[tokenHash, audience\]/);
 assert.match(read('migrations/067_scout_session_audience.sql'),/DEFAULT 'web'/);
});
test('Scout routes require bearer authentication and active employment; field API explicitly authorized',()=>{
 const source=read('src/modules/scout/scout.routes.ts');
 assert.match(source,/authenticateSessionToken\(match\[1\]!,'scout'\)/);
 assert.match(source,/e\.status='active' AND b\.status='active' AND u\.status='active'/);
 assert.match(source,/scoutRouter\.post\('\/field\/:unitId\/mutations'/); const field=read('src/modules/scout/field.service.ts');assert.match(field,/SCOUT_FIELD_ENABLED/);assert.match(field,/JOIN scout_field_grants/);assert.match(field,/FOR UPDATE/);
});
