#!/usr/bin/env bash
# Run only on the trusted CI runner; every resource here is disposable.
set -euo pipefail
: "${AZURE_REGISTRY:?}" "${CI_COMMIT_SHA:?}" "${CI_JOB_ID:?}"
name="robust-test-${CI_JOB_ID}"
cleanup() {
  docker rm -f "$name-app" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
mkdir -p test-results
docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" --network-alias postgres -p 127.0.0.1::5432 -e POSTGRES_USER=robust_test -e POSTGRES_PASSWORD=test-only -e POSTGRES_DB=robust_test postgres:16 >/dev/null
for attempt in $(seq 1 30); do
  if docker exec "$name-db" pg_isready -U robust_test -d robust_test >/dev/null; then break; fi
  sleep 1
done
docker exec "$name-db" pg_isready -U robust_test -d robust_test
inside_url='postgresql://robust_test:test-only@postgres:5432/robust_test'
docker run --rm --network "$name" -e DATABASE_URL="$inside_url" "$AZURE_REGISTRY.azurecr.io/robust-migrate:$CI_COMMIT_SHA"
docker run -d --name "$name-app" --network "$name" -p 127.0.0.1:3100:3000 -e DATABASE_URL="$inside_url" -e DEPLOYMENT_ENV=test -e AUTH_MODE=password -e AUTH_URL=http://127.0.0.1:3100 -e AUTH_SECRET=isolated-container-test-secret-at-least-32-characters -e DOCUMENT_ROOT=/tmp/robust-test-documents "$AZURE_REGISTRY.azurecr.io/robust:$CI_COMMIT_SHA" >/dev/null
port=$(docker port "$name-db" 5432/tcp | cut -d: -f2)
export TEST_DATABASE_URL="postgresql://robust_test:test-only@127.0.0.1:$port/robust_test"
export TEST_BASE_URL=http://127.0.0.1:3100
export TEST_EXTERNAL_SERVER=1
node scripts/check-release.mjs "$TEST_BASE_URL"
npm run test:e2e || { docker logs "$name-app" > test-results/container.log 2>&1; exit 1; }
# Real PostgreSQL 16 dump/restore, isolated from pilot data.
docker exec "$name-db" pg_dump -U robust_test -Fc -f /tmp/robust.dump robust_test
docker exec "$name-db" createdb -U robust_test robust_test_restored
docker exec "$name-db" pg_restore -U robust_test --exit-on-error -d robust_test_restored /tmp/robust.dump
for table in users clients jobs documents billing_invoices billing_payments; do
  source_count=$(docker exec "$name-db" psql -U robust_test -d robust_test -Atc "SELECT count(*) FROM $table")
  restored_count=$(docker exec "$name-db" psql -U robust_test -d robust_test_restored -Atc "SELECT count(*) FROM $table")
  test "$source_count" = "$restored_count"
  printf '%s: %s rows restored\n' "$table" "$restored_count" >> test-results/restore.txt
done
docker logs "$name-app" > test-results/container.log 2>&1
