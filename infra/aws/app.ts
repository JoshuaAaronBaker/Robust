#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { FoundationStack, ApplicationStack, readSettings } from './stacks';
const app = new App();
const settings = readSettings(app);
Tags.of(app).add('Application', settings.name);
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1' };
const foundation = new FoundationStack(app, `${settings.name}-foundation`, { env }, settings);
new ApplicationStack(app, `${settings.name}-application`, { env }, settings, foundation);
