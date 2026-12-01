#!/usr/bin/env bash
# AWS move (docs/aws-move.md, step 7): READ-ONLY list of what is still in the old
# account (111551045759), so cleanup deletes only Aweborn's things and leaves
# Alex's personal resources alone. Changes nothing. Output also goes to
# .migration/old-account-inventory.txt (not committed).
set -uo pipefail
cd "$(dirname "$0")/../.."
P=default; R=us-east-1
[[ $(aws sts get-caller-identity --profile $P --query Account --output text 2>/dev/null) == 111551045759 ]] || { echo "profile $P isn't the old account (run: aws login)"; exit 1; }
mkdir -p .migration
{
h() { printf '\n== %s\n' "$*"; }
a() { aws --profile $P --region $R "$@" 2>&1; }
h "CloudFormation stacks";      a cloudformation list-stacks --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE UPDATE_ROLLBACK_COMPLETE ROLLBACK_COMPLETE --query 'StackSummaries[].[StackName,StackStatus,CreationTime]' --output text
h "Lightsail instances";        a lightsail get-instances --query 'instances[].[name,bundleId,state.name,createdAt]' --output text
h "Lightsail static IPs";       a lightsail get-static-ips --query 'staticIps[].[name,ipAddress,attachedTo]' --output text
h "Lightsail snapshots";        a lightsail get-instance-snapshots --query 'instanceSnapshots[].[name,fromInstanceName,sizeInGb,createdAt]' --output text
h "Lightsail disks / other";    a lightsail get-disks --query 'disks[].[name,sizeInGb,attachedTo]' --output text; a lightsail get-buckets --query 'buckets[].name' --output text; a lightsail get-distributions --query 'distributions[].name' --output text
h "S3 buckets (objects, bytes)"
for b in $(a s3api list-buckets --query 'Buckets[].Name' --output text); do
  printf '%s\t%s\n' "$b" "$(aws s3 ls "s3://$b" --profile $P --recursive --summarize 2>/dev/null | tail -2 | tr -s ' \n' ' ')"
done
h "CloudFront distributions";   a cloudfront list-distributions --query 'DistributionList.Items[].[Id,DomainName,Enabled,Comment,join(`,`,Aliases.Items||`[]`)]' --output text
h "ACM certificates";           a acm list-certificates --query 'CertificateSummaryList[].[DomainName,Status,InUse]' --output text
h "Route53 zones";              a route53 list-hosted-zones --query 'HostedZones[].[Id,Name,ResourceRecordSetCount]' --output text
h "Route53 domains";            a route53domains list-domains --query 'Domains[].[DomainName,AutoRenew,Expiry]' --output text
h "SES identities";             a sesv2 list-email-identities --query 'EmailIdentities[].[IdentityName,IdentityType,SendingEnabled]' --output text
h "SES receipt rule sets";      a ses list-receipt-rule-sets --query 'RuleSets[].Name' --output text; a ses describe-active-receipt-rule-set --query Metadata.Name --output text
h "Lambda functions";           a lambda list-functions --query 'Functions[].[FunctionName,Runtime,LastModified]' --output text
h "API Gateway (HTTP)";         a apigatewayv2 get-apis --query 'Items[].[Name,ApiEndpoint]' --output text
h "IAM users and their keys"
for u in $(a iam list-users --query 'Users[].UserName' --output text); do
  printf '%s\tkeys: %s\n' "$u" "$(a iam list-access-keys --user-name "$u" --query 'AccessKeyMetadata[].[AccessKeyId,Status,CreateDate]' --output text | tr '\n\t' '; ' | sed -E 's/(AKIA.{4})[A-Z0-9]+/\1…/g')"
done
h "IAM roles (not AWS's own)";  a iam list-roles --query 'Roles[?!starts_with(Path,`/aws-service-role/`) && !starts_with(Path,`/aws-reserved/`)].[RoleName,CreateDate]' --output text
h "IAM OIDC providers";         a iam list-open-id-connect-providers --query 'OpenIDConnectProviderList[].Arn' --output text
h "SNS topics / CloudWatch alarms / log groups"
a sns list-topics --query 'Topics[].TopicArn' --output text; a cloudwatch describe-alarms --query 'MetricAlarms[].AlarmName' --output text; a logs describe-log-groups --query 'logGroups[].[logGroupName,storedBytes]' --output text
h "EC2 (any region use would show here for us-east-1)"; a ec2 describe-instances --query 'Reservations[].Instances[].[InstanceId,State.Name,Tags[?Key==`Name`]|[0].Value]' --output text
h "Month-to-date cost by service"
a ce get-cost-and-usage --time-period "Start=$(date +%Y-%m-01),End=$(date -v+1d +%Y-%m-%d 2>/dev/null || date -d tomorrow +%Y-%m-%d)" --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE --query 'ResultsByTime[0].Groups[?Metrics.UnblendedCost.Amount>`0.005`].[Keys[0],Metrics.UnblendedCost.Amount]' --output text
} 2>&1 | tee .migration/old-account-inventory.txt
echo; echo "Saved to .migration/old-account-inventory.txt"
