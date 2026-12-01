#!/usr/bin/env bash
# AWS move (docs/aws-move.md, step 7): remove Aweborn's leftovers from the old
# account (111551045759). Deletions are permanent. Each part lists what it will
# remove and waits for a typed confirmation. Alex's personal resources
# (vulineage*, streak*, ajmede*, the shared GitHub OIDC provider, the
# cf-templates bucket) are never touched: every target below is named exactly.
#
#   cleanup-old-account.sh backups   # copy the old backup history into the new bucket (safe, no deletes)
#   cleanup-old-account.sh game      # old VPS, website, assets, CI and backups stacks + their buckets
#   cleanup-old-account.sh domains   # move the aweborn.org / aweborn.com registrations to the new account
#   cleanup-old-account.sh mail      # LATER (a week after Dec 1): old mail stack, old DKIM records, old zone
#
# Profiles: "aweborn" = new account (SSO), "default" = old account.
set -euo pipefail
cd "$(dirname "$0")/../.."
NEW=aweborn; OLD=default; R=us-east-1; OLD_ACCT=111551045759; NEW_ACCT=285037497167
NEW_ZONE=Z08362011L7H2GNY83C20; OLD_ZONE=Z077908710IGH7R1XO587
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }
confirm() { local a; read -r -p "$1 Type '$2': " a; [[ $a == "$2" ]] || die "stopped; nothing further changed"; }
o() { aws --profile $OLD --region $R "$@"; }
n() { aws --profile $NEW --region $R "$@"; }
[[ $(n sts get-caller-identity --query Account --output text) == $NEW_ACCT ]] || die "profile $NEW isn't signed in (aws sso login --profile aweborn)"
[[ $(o sts get-caller-identity --query Account --output text) == $OLD_ACCT ]] || die "profile $OLD isn't signed in (aws login)"
mkdir -p .migration

count() { aws s3 ls "s3://$2" --profile "$1" --recursive --summarize 2>/dev/null | awk '/Total Objects/{print $3}'; }
empty_bucket() { # every version and delete marker, then the bucket itself
  local b=$1 f=.migration/del.json
  o s3api head-bucket --bucket "$b" >/dev/null 2>&1 || { echo "  $b: already gone"; return 0; }
  while :; do
    o s3api list-object-versions --bucket "$b" --max-items 500 --output json > $f.raw
    python3 - "$f.raw" "$f" <<'PY' || break
import json,sys
raw=open(sys.argv[1]).read().strip(); d=json.loads(raw) if raw else {}
objs=[{"Key":x["Key"],"VersionId":x["VersionId"]} for k in ("Versions","DeleteMarkers") for x in (d.get(k) or [])]
json.dump({"Objects":objs,"Quiet":True},open(sys.argv[2],"w")); sys.exit(0 if objs else 1)
PY
    o s3api delete-objects --bucket "$b" --delete file://$f >/dev/null
  done
  rm -f $f $f.raw; o s3api delete-bucket --bucket "$b" && echo "  $b: emptied and deleted"
}
del_stack() { o cloudformation describe-stacks --stack-name "$1" >/dev/null 2>&1 || { echo "  $1: already gone"; return 0; }
  o cloudformation update-termination-protection --no-enable-termination-protection --stack-name "$1" >/dev/null
  o cloudformation delete-stack --stack-name "$1"; echo "  $1: deleting"; }
wait_stack() { o cloudformation describe-stacks --stack-name "$1" >/dev/null 2>&1 || return 0
  o cloudformation wait stack-delete-complete --stack-name "$1" && echo "  $1: deleted" \
    || { echo "  $1: DELETE FAILED:"; o cloudformation describe-stack-events --stack-name "$1" \
         --query "StackEvents[?ResourceStatus=='DELETE_FAILED'].[LogicalResourceId,ResourceStatusReason]" --output text | head -5; return 1; }; }
del_keys() { for k in $(o iam list-access-keys --user-name "$1" --query 'AccessKeyMetadata[].AccessKeyId' --output text 2>/dev/null); do
  o iam delete-access-key --user-name "$1" --access-key-id "$k"; echo "  $1: key ${k:0:8}… deleted"; done; }
del_logs() { for g in "$@"; do o logs delete-log-group --log-group-name "$g" 2>/dev/null && echo "  log group $g deleted" || true; done; }

OB=aweborn-backups-$OLD_ACCT; NB=aweborn-backups-$NEW_ACCT
copy_backups() {
  say "Copying the old backup history into $NB (skips what is already there)"
  aws s3 sync "s3://$OB" .migration/old-backups --profile $OLD --only-show-errors
  aws s3 sync .migration/old-backups "s3://$NB" --profile $NEW --only-show-errors
  local missing; missing=$(aws s3 sync .migration/old-backups "s3://$NB" --profile $NEW --dryrun | wc -l | tr -d ' ')
  echo "  old bucket: $(count $OLD $OB) objects; new bucket: $(count $NEW $NB) objects; still missing in new: $missing"
  [[ $missing == 0 ]] || die "the new bucket doesn't have every old backup yet"
}

case "${1:-}" in
backups) copy_backups; echo "Local copy left in .migration/old-backups (delete it whenever you like)." ;;

game)
  cat <<TXT
This permanently deletes from the OLD account ($OLD_ACCT):
  - the old server aweborn-vps-3 and its static IP 44.197.69.35 (stack aweborn-vps)
  - the old website: CloudFront E3Q49I3A6Q6RH, bucket aweborn-website-content, the old payment API + Lambdas (stack aweborn-website)
  - the old asset library: CloudFront E2PSYBOOM9Q3FR, bucket aweborn-assets-$OLD_ACCT (655 files; all copied Nov 22), user aweborn-genai-writer
  - the old CI roles (stack aweborn-ci)
  - the old backups bucket $OB, after its history is copied to the new account (stack aweborn-backups)
Not touched: mail (see 'mail'), DNS zones, domains, and anything of vulineage / streak / ajmede.
TXT
  confirm "Delete all of the above?" "delete old aweborn"
  copy_backups
  say "Keys and bucket contents"
  del_keys aweborn-genai-writer
  if o s3api head-bucket --bucket aweborn-website-content >/dev/null 2>&1; then aws s3 rm s3://aweborn-website-content --profile $OLD --recursive --only-show-errors; echo "  aweborn-website-content emptied"; fi
  say "Stacks (CloudFront takes 10-20 min to delete)"
  for s in aweborn-vps aweborn-website aweborn-assets aweborn-ci aweborn-backups; do del_stack $s; done
  rc=0; for s in aweborn-vps aweborn-ci aweborn-backups aweborn-assets aweborn-website; do wait_stack $s || rc=1; done
  say "Buckets the stacks keep on purpose"
  empty_bucket aweborn-assets-$OLD_ACCT; empty_bucket $OB; empty_bucket aweborn-website-content
  del_logs /aws/lambda/aweborn-stripe-checkout /aws/lambda/aweborn-stripe-webhook /aws/lambda/aweborn-vps-imds-hardener
  say "What is left with 'aweborn' in its name in the old account"
  o cloudformation list-stacks --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE DELETE_FAILED --query "StackSummaries[?contains(StackName,'aweborn')].[StackName,StackStatus]" --output text
  o lightsail get-instances --query 'instances[].name' --output text
  o s3api list-buckets --query "Buckets[?contains(Name,'aweborn')].Name" --output text
  [[ $rc == 0 ]] && echo "Done. Expect only aweborn-mail and its inbound bucket above." || die "a stack failed to delete: paste the lines above to Claude"
  ;;

domains)
  for d in aweborn.org aweborn.com; do
    if n route53domains get-domain-detail --domain-name $d >/dev/null 2>&1; then echo "$d is already in the new account"; continue; fi
    say "Moving the registration of $d (no downtime: nameservers and renewal date don't change)"
    pw=$(o route53domains transfer-domain-to-another-aws-account --domain-name $d --account-id $NEW_ACCT --query Password --output text)
    n route53domains accept-domain-transfer-from-another-aws-account --domain-name $d --password "$pw" --query OperationId --output text
    unset pw
  done
  sleep 20; n route53domains list-domains --query 'Domains[].[DomainName,AutoRenew,Expiry]' --output text
  echo "Renewals now bill to Aweborn's card. If a domain isn't listed yet, the transfer is still finishing: run this again in a few minutes."
  ;;

mail)
  toks=$(o sesv2 get-email-identity --email-identity aweborn.org --query 'DkimAttributes.Tokens' --output text 2>/dev/null || true)
  cat <<TXT
This permanently deletes:
  - OLD account: the mail stack (SES domain identity, forwarder, inbound bucket), the aweborn-mail-sender key
  - NEW zone: the old account's three DKIM records ($toks)
  - OLD account: the old aweborn.org DNS zone $OLD_ZONE (nobody has read it since Nov 21)
  - this Mac: ~/keys/*.old-account.* (the old account's sender and SSH keys)
After this there is no way back to sending mail from the old account.
TXT
  confirm "Delete all of the above?" "delete old mail"
  [[ $(n ses describe-active-receipt-rule-set --query Metadata.Name --output text) == aweborn-inbound ]] || die "the new account isn't receiving mail: not deleting the old setup"
  del_keys aweborn-mail-sender
  ib=$(o cloudformation describe-stack-resource --stack-name aweborn-mail --logical-resource-id InboundBucket --query StackResourceDetail.PhysicalResourceId --output text 2>/dev/null || true)
  [[ -n $ib && $ib != None ]] && aws s3 rm "s3://$ib" --profile $OLD --recursive --only-show-errors
  del_stack aweborn-mail; wait_stack aweborn-mail
  del_logs "$(o logs describe-log-groups --log-group-name-prefix /aws/lambda/aweborn-mail-Forwarder --query 'logGroups[0].logGroupName' --output text)"
  say "Old DKIM records out of the live zone"
  for t in $toks; do
    rr=$(n route53 list-resource-record-sets --hosted-zone-id $NEW_ZONE --query "ResourceRecordSets[?Name=='$t._domainkey.aweborn.org.'] | [0]" --output json)
    [[ $rr == null ]] && continue
    n route53 change-resource-record-sets --hosted-zone-id $NEW_ZONE --change-batch "{\"Changes\":[{\"Action\":\"DELETE\",\"ResourceRecordSet\":$rr}]}" --query ChangeInfo.Status --output text
  done
  say "Old zone"
  o route53 list-resource-record-sets --hosted-zone-id $OLD_ZONE --output json > .migration/old-zone-final.json
  python3 - <<'PY' > .migration/old-zone-del.json
import json
d=json.load(open(".migration/old-zone-final.json"))["ResourceRecordSets"]
ch=[{"Action":"DELETE","ResourceRecordSet":r} for r in d if not (r["Name"]=="aweborn.org." and r["Type"] in ("NS","SOA"))]
print(json.dumps({"Changes":ch}) if ch else "")
PY
  [[ -s .migration/old-zone-del.json && $(cat .migration/old-zone-del.json) != "" ]] && o route53 change-resource-record-sets --hosted-zone-id $OLD_ZONE --change-batch file://.migration/old-zone-del.json --query ChangeInfo.Status --output text
  o route53 delete-hosted-zone --id $OLD_ZONE --query ChangeInfo.Status --output text
  rm -f "$HOME"/keys/*.old-account.*; echo "  old-account key files removed from ~/keys"
  echo "Done. The old account now holds nothing of Aweborn's."
  ;;

*) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
