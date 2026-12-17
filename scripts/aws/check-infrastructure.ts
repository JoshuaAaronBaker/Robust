import { CachePolicy } from 'aws-cdk-lib/aws-cloudfront';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { FoundationStack, ApplicationStack, readSettings } from '../../infra/aws/stacks';
const app=new App({outdir:'.aws-build/check.out',context:{
  ...JSON.parse(readFileSync('infra/aws/context.example.json','utf8')),
  'availability-zones:account=111111111111:region=us-east-1':['us-east-1a','us-east-1b'],
  '@aws-cdk/core:defaultCrossStackReferences':'strong',
}});
const settings=readSettings(app);const env={account:'111111111111',region:'us-east-1'};
const foundation=new FoundationStack(app,'check-foundation',{env},settings);
const application=new ApplicationStack(app,'check-application',{env},settings,foundation);
const data=Template.fromStack(foundation);const web=Template.fromStack(application);
data.resourceCountIs('AWS::EC2::NatGateway',0);
data.hasResourceProperties('AWS::RDS::DBCluster',{EnableHttpEndpoint:true,DeletionProtection:true,StorageEncrypted:true,BackupRetentionPeriod:35,ServerlessV2ScalingConfiguration:{MinCapacity:0,MaxCapacity:1,SecondsUntilAutoPause:300}});
data.hasResourceProperties('AWS::Cognito::UserPool',{AdminCreateUserConfig:{AllowAdminCreateUserOnly:true}});
data.hasResourceProperties('AWS::S3::Bucket',{VersioningConfiguration:{Status:'Enabled'},PublicAccessBlockConfiguration:{BlockPublicAcls:true,BlockPublicPolicy:true,IgnorePublicAcls:true,RestrictPublicBuckets:true}});
web.hasResourceProperties('AWS::Lambda::Function',{Handler:'bootstrap.handler',Runtime:'nodejs24.x',Architectures:['arm64'],Timeout:60,MemorySize:2048,ReservedConcurrentExecutions:5});
web.hasResourceProperties('AWS::CloudFront::Distribution',{DistributionConfig:{DefaultCacheBehavior:{CachePolicyId:CachePolicy.CACHING_DISABLED.cachePolicyId},Origins:Match.arrayWith([Match.objectLike({OriginCustomHeaders:Match.arrayWith([Match.objectLike({HeaderName:'x-robust-origin'})])})])}});
const templates=JSON.stringify([data.toJSON(),web.toJSON()]);
if(templates.includes('demo1234')||templates.includes('changeme'))throw new Error('Demo credentials in infrastructure');
function size(directory:string):number {
  return readdirSync(directory).reduce((total,name)=>{
    if(/^\.env(?:\.|$)/.test(name))throw new Error('Environment file in release artifact');
    const file=path.join(directory,name);const stat=statSync(file);
    return total+(stat.isDirectory()?size(file):stat.size);
  },0);
}
const bytes=size('.open-next/server-functions/default');
if(bytes>250*1024*1024)throw new Error('Lambda package exceeds the uncompressed size limit');
app.synth();
console.log(`AWS templates validated without account access; Lambda package ${(bytes/1024/1024).toFixed(1)} MB uncompressed.`);
