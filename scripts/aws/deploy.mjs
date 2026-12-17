import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { invoke, aws } from './invoke.mjs';
const settings = JSON.parse(readFileSync('cdk.context.json','utf8')).robust;
const account = aws(['sts','get-caller-identity']).Account;
console.log(`Deploying ${settings.name} to AWS account ${account}, us-east-1`);
function deploy(stack) {
  const result = spawnSync('node_modules/.bin/cdk', ['deploy',stack,'--exclusively','--require-approval','never'], { stdio:'inherit', env:{ ...process.env, CDK_DEFAULT_REGION:'us-east-1', CDK_DEFAULT_ACCOUNT:account } });
  if (result.status !== 0) throw new Error('Deployment failed; subsequent steps were not run');
}
// Caller reviews cdk diff first. GitHub releases require the protected environment approval.
deploy(`${settings.name}-foundation`);
console.log('Applying migrations before application deployment…');
console.log(JSON.stringify(invoke({operation:'migrate'})));
deploy(`${settings.name}-application`);
const response = await fetch(`https://${settings.domain}/api/health`, { signal: AbortSignal.timeout(60000) });
if (!response.ok || (await response.json()).status !== 'ok') throw new Error('Application deployment completed but database readiness failed. Keep pilot access paused and inspect logs.');
console.log(`Pilot ready for sign-in checks: https://${settings.domain}`);
