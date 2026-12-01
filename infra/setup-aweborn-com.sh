#!/usr/bin/env bash
# aweborn.com -> aweborn.org (Alex, 2026-12-01). Safe to re-run.
#   1. a hosted zone for aweborn.com in the Aweborn account (if missing)
#   2. the registration's nameservers -> that zone
#   3. stack aweborn-redirect (infra/cloudformation-redirect.yml): certificate,
#      CloudFront redirect, DNS records. The certificate validates once the new
#      nameservers are live, usually within a few minutes.
#   4. removes the old personal account's empty aweborn.com zone, if the
#      "default" profile is signed in to it and the zone holds only NS + SOA
# Profile "aweborn" = the Aweborn account (aws sso login --profile aweborn).
set -euo pipefail
cd "$(dirname "$0")/.."
P=aweborn; D=aweborn.com
n() { aws --profile $P --region us-east-1 "$@"; }
[[ $(n sts get-caller-identity --query Account --output text) == 285037497167 ]] || { echo "profile $P isn't signed in (aws sso login --profile aweborn)"; exit 1; }
n route53domains get-domain-detail --domain-name $D --query DomainName --output text >/dev/null || { echo "$D isn't registered in this account yet"; exit 1; }

echo "== 1. Hosted zone"
ZONE=$(n route53 list-hosted-zones-by-name --dns-name $D. --max-items 1 --query "HostedZones[?Name=='$D.'].Id | [0]" --output text)
if [[ $ZONE == None || -z $ZONE ]]; then
  ZONE=$(n route53 create-hosted-zone --name $D --caller-reference "aweborn-com-$(date +%s)" \
    --hosted-zone-config Comment="aweborn.com redirects to aweborn.org" --query HostedZone.Id --output text)
fi
ZONE=${ZONE#/hostedzone/}
NS=$(n route53 get-hosted-zone --id "$ZONE" --query 'DelegationSet.NameServers' --output text)
echo "  zone $ZONE: $NS"

echo "== 2. Registration nameservers"
cur=$(n route53domains get-domain-detail --domain-name $D --query 'Nameservers[].Name' --output text | tr '\t' '\n' | sort | tr '\n' ' ')
want=$(tr '\t' '\n' <<<"$NS" | sort | tr '\n' ' ')
if [[ $cur != "$want" ]]; then
  args=(); for s in $NS; do args+=("Name=$s"); done
  n route53domains update-domain-nameservers --domain-name $D --nameservers "${args[@]}" --query OperationId --output text
else echo "  already set"; fi

echo "== 3. Redirect stack (waits for the certificate, then CloudFront: 5-20 min)"
n cloudformation deploy --stack-name aweborn-redirect --template-file infra/cloudformation-redirect.yml \
  --parameter-overrides HostedZoneId="$ZONE" --no-fail-on-empty-changeset

echo "== 4. Old account's empty zone"
if [[ $(aws sts get-caller-identity --profile default --query Account --output text 2>/dev/null) == 111551045759 ]]; then
  oz=$(aws route53 list-hosted-zones-by-name --profile default --dns-name $D. --max-items 1 --query "HostedZones[?Name=='$D.'].[Id,ResourceRecordSetCount] | [0]" --output text)
  if [[ $oz == None || -z $oz ]]; then echo "  none";
  elif [[ $(awk '{print $2}' <<<"$oz") == 2 ]]; then aws route53 delete-hosted-zone --profile default --id "$(awk '{print $1}' <<<"$oz")" --query ChangeInfo.Status --output text; echo "  deleted";
  else echo "  it has records of its own: left alone ($oz)"; fi
else echo "  skipped (old account not signed in)"; fi

echo "== Check"
for u in https://$D/ https://www.$D/giving.html?x=1; do
  echo "  $u -> $(curl -s -o /dev/null -m 15 -w '%{http_code} %{redirect_url}' "$u" || echo 'not answering yet (DNS can take a few minutes)')"
done
