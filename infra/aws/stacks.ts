import { App, Stack, Duration, RemovalPolicy, CfnOutput, type StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as deployment from 'aws-cdk-lib/aws-s3-deployment';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as budgets from 'aws-cdk-lib/aws-budgets';

export type Settings = {
  name: string; domain: string; hostedZoneId: string; hostedZoneName: string;
  sender: string; alertEmail: string; githubRepository: string;
  maxAcu: number; monthlyBudget: number; postgresVersion: string; oidcProviderArn?: string;
};
export function readSettings(app: App): Settings {
  const settings = app.node.tryGetContext('robust') as Settings | undefined;
  if (!settings || !settings.domain || !settings.hostedZoneId || !settings.hostedZoneName || !settings.sender || !settings.alertEmail) throw new Error('Set the robust context in cdk.context.json using infra/aws/context.example.json');
  if (!/^[a-z][a-z0-9-]{2,25}$/.test(settings.name) || !/^[a-z0-9.-]+$/.test(settings.domain)) throw new Error('Invalid deployment name/domain');
  if (settings.domain !== settings.hostedZoneName && !settings.domain.endsWith('.'+settings.hostedZoneName)) throw new Error('Domain must belong to the supplied hosted zone');
  if (!settings.sender.endsWith('@'+settings.hostedZoneName)) throw new Error('SES sender must belong to the supplied hosted zone');
  if (!/^[\w.-]+\/[\w.-]+$/.test(settings.githubRepository)) throw new Error('Set githubRepository to the approved owner/repository');
  if (settings.maxAcu < 1 || settings.maxAcu > 8 || !Number.isInteger(settings.maxAcu * 2)) throw new Error('Pilot maxAcu must be 1–8 in half-unit increments');
  return settings;
}

export class FoundationStack extends Stack {
  readonly cluster: rds.DatabaseCluster;
  readonly documents: s3.Bucket;
  readonly pool: cognito.UserPool;
  readonly client: cognito.UserPoolClient;
  readonly authSecret: secrets.Secret;
  readonly originSecret: secrets.Secret;
  readonly operator: lambda.Function;
  readonly zone: route53.IHostedZone;
  readonly mailIdentity: ses.EmailIdentity;
  readonly alerts: sns.Topic;
  constructor(scope: Construct, id: string, props: StackProps, settings: Settings) {
    super(scope, id, props);
    this.zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', { hostedZoneId: settings.hostedZoneId, zoneName: settings.hostedZoneName });
    const vpc = new ec2.Vpc(this, 'DatabaseNetwork', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'database', subnetType: ec2.SubnetType.PRIVATE_ISOLATED }] });
    this.cluster = new rds.DatabaseCluster(this, 'Database', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({ version: rds.AuroraPostgresEngineVersion.of(settings.postgresVersion, '16') }),
      writer: rds.ClusterInstance.serverlessV2('writer', { publiclyAccessible: false }),
      credentials: rds.Credentials.fromGeneratedSecret('robustadmin'), defaultDatabaseName: 'robust',
      vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED }, enableDataApi: true,
      serverlessV2MinCapacity: 0, serverlessV2MaxCapacity: settings.maxAcu, serverlessV2AutoPauseDuration: Duration.minutes(5),
      storageEncrypted: true, deletionProtection: true, backup: { retention: Duration.days(35) }, removalPolicy: RemovalPolicy.RETAIN,
    });
    this.documents = new s3.Bucket(this, 'Documents', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED, versioned: true, removalPolicy: RemovalPolicy.RETAIN,
      cors: [{ allowedOrigins: [`https://${settings.domain}`], allowedMethods: [s3.HttpMethods.POST, s3.HttpMethods.GET, s3.HttpMethods.HEAD], allowedHeaders: ['*'], maxAge: 300 }],
      lifecycleRules: [{ id: 'abandoned-uploads', prefix: 'staging/', expiration: Duration.days(1), noncurrentVersionExpiration: Duration.days(1), abortIncompleteMultipartUploadAfter: Duration.days(1) }],
    });
    this.pool = new cognito.UserPool(this, 'Staff', {
      selfSignUpEnabled: false, signInAliases: { email: true }, signInCaseSensitive: false,
      standardAttributes: { email: { required: true, mutable: true } }, autoVerify: { email: true },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY, mfa: cognito.Mfa.OPTIONAL, mfaSecondFactor: { otp: true, sms: false },
      deletionProtection: true, removalPolicy: RemovalPolicy.RETAIN,
    });
    this.pool.addDomain('SignInDomain', { cognitoDomain: { domainPrefix: `${settings.name}-${this.account}` } });
    this.client = this.pool.addClient('Web', {
      generateSecret: false, preventUserExistenceErrors: true,
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      oAuth: { flows: { authorizationCodeGrant: true }, scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE], callbackUrls: [`https://${settings.domain}/api/auth/callback/cognito`], logoutUrls: [`https://${settings.domain}/login`] },
      accessTokenValidity: Duration.hours(1), idTokenValidity: Duration.hours(1), refreshTokenValidity: Duration.hours(8),
    });
    this.authSecret = new secrets.Secret(this, 'SessionSecret', { generateSecretString: { passwordLength: 64, excludePunctuation: true }, removalPolicy: RemovalPolicy.RETAIN });
    this.originSecret = new secrets.Secret(this, 'OriginSecret', { generateSecretString: { passwordLength: 64, excludePunctuation: true }, removalPolicy: RemovalPolicy.RETAIN });
    this.mailIdentity = new ses.EmailIdentity(this, 'EmailIdentity', { identity: ses.Identity.publicHostedZone(this.zone) });
    this.alerts = new sns.Topic(this, 'OperationsAlerts');
    this.alerts.addSubscription(new subscriptions.EmailSubscription(settings.alertEmail));
    new budgets.CfnBudget(this, 'Budget', {
      budget: { budgetName: settings.name, budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: settings.monthlyBudget, unit: 'USD' }, costFilters: { TagKeyValue: [`user:Application$${settings.name}`] } },
      notificationsWithSubscribers: [80,100].map(threshold => ({ notification: { comparisonOperator: 'GREATER_THAN', notificationType: 'ACTUAL', threshold, thresholdType: 'PERCENTAGE' }, subscribers: [{ subscriptionType: 'EMAIL', address: settings.alertEmail }] })),
    });
    const common = { DB_DRIVER: 'data-api', AWS_DATABASE_ARN: this.cluster.clusterArn, AWS_DATABASE_SECRET_ARN: this.cluster.secret!.secretArn, AWS_DATABASE_NAME: 'robust', AUTH_COGNITO_ISSUER: `https://cognito-idp.${this.region}.amazonaws.com/${this.pool.userPoolId}`, COGNITO_USER_POOL_ID: this.pool.userPoolId };
    this.operator = new lambda.Function(this, 'Operator', {
      runtime: lambda.Runtime.NODEJS_24_X, architecture: lambda.Architecture.ARM_64,
      code: lambda.Code.fromAsset('.aws-build/operator'), handler: 'index.handler',
      timeout: Duration.minutes(15), memorySize: 1024, reservedConcurrentExecutions: 1,
      environment: common, logGroup: new logs.LogGroup(this, 'OperatorLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.RETAIN }),
    });
    this.cluster.grantDataApiAccess(this.operator);
    this.operator.addToRolePolicy(new iam.PolicyStatement({ actions: ['cognito-idp:AdminCreateUser','cognito-idp:AdminGetUser'], resources: [this.pool.userPoolArn] }));
    const provider = settings.oidcProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(this, 'GitHubProvider', settings.oidcProviderArn)
      : new iam.OpenIdConnectProvider(this, 'GitHubProvider', { url: 'https://token.actions.githubusercontent.com', clientIds: ['sts.amazonaws.com'] });
    const releaseRole = new iam.Role(this, 'GitHubReleaseRole', {
      assumedBy: new iam.FederatedPrincipal(provider.openIdConnectProviderArn, { StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com', 'token.actions.githubusercontent.com:sub': `repo:${settings.githubRepository}:environment:aws-pilot` } }, 'sts:AssumeRoleWithWebIdentity'),
    });
    releaseRole.addToPolicy(new iam.PolicyStatement({ actions: ['sts:AssumeRole'], resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*-role-${this.account}-${this.region}`] }));
    releaseRole.addToPolicy(new iam.PolicyStatement({ actions: ['cloudformation:DescribeStacks'], resources: [`arn:${this.partition}:cloudformation:${this.region}:${this.account}:stack/${settings.name}-*/*`] }));
    this.operator.grantInvoke(releaseRole);
    new ssm.StringParameter(this, 'PilotConfiguration', { parameterName: `/${settings.name}/configuration`, stringValue: JSON.stringify({ domain: settings.domain, database: 'robust', documentBucket: this.documents.bucketName, userPoolId: this.pool.userPoolId }) });
    new CfnOutput(this, 'OperatorFunction', { value: this.operator.functionName });
    new CfnOutput(this, 'GitHubRoleArn', { value: releaseRole.roleArn });
    new CfnOutput(this, 'DatabaseArn', { value: this.cluster.clusterArn });
    new CfnOutput(this, 'DocumentBucket', { value: this.documents.bucketName });
    new CfnOutput(this, 'UserPoolId', { value: this.pool.userPoolId });
  }
}

export class ApplicationStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps, settings: Settings, foundation: FoundationStack) {
    super(scope, id, props);
    // CloudFront certificates must be in us-east-1; the pilot is deliberately single-region.
    if (this.region !== 'us-east-1') throw new Error('This pilot deploys in us-east-1. Review regional/certificate requirements before selecting another region.');
    const assets = new s3.Bucket(this, 'Assets', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true, removalPolicy: RemovalPolicy.RETAIN });
    const tagCache = new dynamodb.Table(this, 'NextTagCache', { partitionKey: { name: 'tag', type: dynamodb.AttributeType.STRING }, sortKey: { name: 'path', type: dynamodb.AttributeType.STRING }, billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, removalPolicy: RemovalPolicy.DESTROY });
    tagCache.addGlobalSecondaryIndex({ indexName: 'revalidate', partitionKey: { name: 'path', type: dynamodb.AttributeType.STRING }, sortKey: { name: 'tag', type: dynamodb.AttributeType.STRING } });
    const certificate = new acm.Certificate(this, 'Certificate', { domainName: settings.domain, validation: acm.CertificateValidation.fromDns(foundation.zone) });
    const fn = new lambda.Function(this, 'Application', {
      runtime: lambda.Runtime.NODEJS_24_X, architecture: lambda.Architecture.ARM_64,
      code: lambda.Code.fromAsset('.open-next/server-functions/default'), handler: 'bootstrap.handler',
      timeout: Duration.seconds(60), memorySize: 2048, reservedConcurrentExecutions: 5,
      logGroup: new logs.LogGroup(this, 'ApplicationLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.RETAIN }),
      environment: {
        CACHE_DYNAMO_TABLE: tagCache.tableName, CACHE_BUCKET_REGION: this.region,
        HOSTING_PROVIDER: 'aws', DEPLOYMENT_ENV: 'pilot', AUTH_MODE: 'cognito', AUTH_URL: `https://${settings.domain}`, AUTH_TRUST_HOST: 'true',
        AUTH_COGNITO_ID: foundation.client.userPoolClientId, AUTH_COGNITO_ISSUER: `https://cognito-idp.${this.region}.amazonaws.com/${foundation.pool.userPoolId}`,
        AUTH_SECRET_ARN: foundation.authSecret.secretArn, ORIGIN_SECRET_ARN: foundation.originSecret.secretArn,
        DB_DRIVER: 'data-api', AWS_DATABASE_ARN: foundation.cluster.clusterArn, AWS_DATABASE_SECRET_ARN: foundation.cluster.secret!.secretArn, AWS_DATABASE_NAME: 'robust',
        DOCUMENT_STORAGE: 's3', AWS_DOCUMENT_BUCKET: foundation.documents.bucketName,
        EMAIL_PROVIDER: 'ses', SES_FROM: settings.sender,
      },
    });
    tagCache.grantReadWriteData(fn);
    foundation.cluster.grantDataApiAccess(fn);
    foundation.documents.grantReadWrite(fn); foundation.authSecret.grantRead(fn); foundation.originSecret.grantRead(fn);
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['ses:SendEmail'], resources: [foundation.mailIdentity.emailIdentityArn], conditions: { StringEquals: { 'ses:FromAddress': settings.sender } } }));
    const url = fn.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE, invokeMode: lambda.InvokeMode.RESPONSE_STREAM });
    // CloudFront supplies a secret header verified before requests reach Next.js/database.
    // This supports browser Server Action POST bodies without requiring SigV4 body hashes.
    const distribution = new cloudfront.Distribution(this, 'CloudFront', {
      domainNames: [settings.domain], certificate,
      defaultBehavior: {
        origin: new origins.FunctionUrlOrigin(url, { readTimeout: Duration.seconds(60), customHeaders: { 'x-robust-origin': foundation.originSecret.secretValue.unsafeUnwrap() } }),
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL, cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER, viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        '_next/static/*': { origin: origins.S3BucketOrigin.withOriginAccessControl(assets), viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED },
        'branding/*': { origin: origins.S3BucketOrigin.withOriginAccessControl(assets), viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED },
        'favicon.ico': { origin: origins.S3BucketOrigin.withOriginAccessControl(assets), viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED },
      },
      errorResponses: [403,404,500,502,503,504].map(httpStatus => ({ httpStatus, ttl: Duration.seconds(0) })),
    });
    new deployment.BucketDeployment(this, 'StaticAssets', { sources: [deployment.Source.asset('.open-next/assets')], destinationBucket: assets, prune: false });
    new route53.ARecord(this, 'Domain', { zone: foundation.zone, recordName: settings.domain, target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)) });
    const errors = new cloudwatch.Alarm(this, 'ApplicationErrors', { metric: fn.metricErrors({ period: Duration.minutes(5) }), threshold: 3, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING });
    errors.addAlarmAction(new cloudwatchActions.SnsAction(foundation.alerts));
    const throttles = new cloudwatch.Alarm(this, 'ApplicationThrottles', { metric: fn.metricThrottles({ period: Duration.minutes(5) }), threshold: 1, evaluationPeriods: 1, treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING });
    throttles.addAlarmAction(new cloudwatchActions.SnsAction(foundation.alerts));
    new CfnOutput(this, 'ApplicationUrl', { value: `https://${settings.domain}` });
    new CfnOutput(this, 'ApplicationFunction', { value: fn.functionName });
  }
}
