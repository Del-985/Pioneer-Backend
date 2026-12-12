import {spawnSync} from 'node:child_process';
// Render currently invokes yarn build. Reinstall from the audited npm lock
// before compiling, even when an external build command used Yarn first.
function run(command,args){const result=spawnSync(command,args,{stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);}
if(process.env.RENDER==='true'||process.env.RENDER_SERVICE_ID){
 run('npm',['ci','--include=dev','--ignore-scripts']);
 run('npm',['audit','--omit=dev','--audit-level=moderate']);
 console.log('Render runtime dependencies installed from package-lock.json and audited.');
}
run(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.json']);
