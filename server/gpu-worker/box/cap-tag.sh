#!/usr/bin/env bash
# Marks this instance as over the month's cap, or clears the mark.
#
#   cap-tag.sh set     aweborn:capped=yes  -> the keeper's key can no longer start the box
#   cap-tag.sh clear   removes the tag
#
# The worker calls this (src/main.ts). The box's role may add and remove this one
# tag on GPU-worker instances and nothing else (infra/cloudformation-gpu.yml).
set -euo pipefail
MD=http://169.254.169.254/latest
T="$(curl -fsS --max-time 5 -X PUT "$MD/api/token" -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')"
ID="$(curl -fsS --max-time 5 -H "X-aws-ec2-metadata-token: $T" "$MD/meta-data/instance-id")"
REGION="$(curl -fsS --max-time 5 -H "X-aws-ec2-metadata-token: $T" "$MD/meta-data/placement/region")"
case "${1:-}" in
  set)   aws ec2 create-tags --region "$REGION" --resources "$ID" --tags Key=aweborn:capped,Value=yes ;;
  clear) aws ec2 delete-tags --region "$REGION" --resources "$ID" --tags Key=aweborn:capped ;;
  *) echo "usage: cap-tag.sh set|clear" >&2; exit 2 ;;
esac
