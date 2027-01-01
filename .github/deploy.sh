#!/usr/bin/env bash
# Builds complete/ and releases it. Usage: .github/deploy.sh qa-demo|qa-live
set -euo pipefail

app=${1:-}
case "$app" in qa-demo | qa-live) ;; *) echo "Usage: $0 qa-demo|qa-live" >&2; exit 1 ;; esac

cd "$(dirname "$0")/.."
export AWS_REGION=ap-southeast-1 AWS_PAGER=""

repo=$(aws ecr describe-repositories --repository-names workshop \
  --query 'repositories[0].repositoryUri' --output text)
image="$repo:$(git rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M%S)"
aws ecr get-login-password | docker login --username AWS --password-stdin "${repo%%/*}"
docker build --platform linux/arm64 -t "$image" complete
docker push "$image"

# Same settings as the latest revision, new image.
definition=$(aws ecs describe-task-definition --task-definition "$app" --query taskDefinition |
  jq --arg image "$image" '.containerDefinitions[0].image = $image
    | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities,
          .registeredAt, .registeredBy, .deregisteredAt)')
revision=$(aws ecs register-task-definition --cli-input-json "$definition" \
  --query taskDefinition.taskDefinitionArn --output text)

aws ecs update-service --cluster workshop --service "$app" \
  --task-definition "$revision" --desired-count 1 --query service.status --output text
aws ecs wait services-stable --cluster workshop --services "$app"

# ECS also reports "stable" after it rolls a failed release back.
running=$(aws ecs describe-services --cluster workshop --services "$app" \
  --query 'services[0].taskDefinition' --output text)
if [ "$running" != "$revision" ]; then
  echo "Release failed; ECS went back to ${running##*/}" >&2
  exit 1
fi
echo "Released ${revision##*/}"
