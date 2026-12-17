import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function aws(args) {
  const result = spawnSync('aws', [...args, '--region', 'us-east-1', '--output', 'json', '--no-cli-pager'], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || 'AWS CLI failed');
  return JSON.parse(result.stdout);
}
export function invoke(operation) {
  const settings = JSON.parse(readFileSync('cdk.context.json','utf8')).robust;
  const description = aws(['cloudformation','describe-stacks','--stack-name',`${settings.name}-foundation`]);
  const functionName = description.Stacks[0].Outputs.find(output => output.OutputKey === 'OperatorFunction')?.OutputValue;
  if (!functionName) throw new Error('Deploy the foundation stack first');
  const directory = mkdtempSync(path.join(tmpdir(), 'robust-operator-'));
  const output = path.join(directory,'result.json');
  try {
    const metadata = aws(['lambda','invoke','--function-name',functionName,'--cli-binary-format','raw-in-base64-out','--payload',JSON.stringify(operation),'--cli-read-timeout','1000',output]);
    const result = JSON.parse(readFileSync(output,'utf8'));
    if (metadata.FunctionError) throw new Error(result.errorMessage ?? 'Pilot operation failed');
    return result;
  } finally { rmSync(directory,{recursive:true,force:true}); }
}
if (process.argv[1]?.endsWith('/invoke.mjs')) {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: npm run aws:operator -- /path/to/private-operation.json');
  console.log(JSON.stringify(invoke(JSON.parse(readFileSync(file,'utf8')))));
}
