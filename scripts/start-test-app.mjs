import { cp, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
await mkdir('.next-test/standalone/.next-test', { recursive:true });
await cp('.next-test/static','.next-test/standalone/.next-test/static',{recursive:true});
await cp('public/branding','.next-test/standalone/public/branding',{recursive:true});
const child=spawn(process.execPath,['.next-test/standalone/server.js'],{stdio:'inherit',env:{...process.env,PORT:'3100',HOSTNAME:'127.0.0.1'}});
process.on('SIGTERM',()=>child.kill('SIGTERM'));process.on('SIGINT',()=>child.kill('SIGINT'));
child.on('exit',code=>process.exit(code??1));
