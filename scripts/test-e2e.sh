#!/usr/bin/env bash
# Runs the browser tests in parallel shards, each with its own MySQL, API and dev server (slots 8 and 9).
#   scripts/test-e2e.sh                    everything, 2 shards
#   E2E_SLOT=3 npx playwright test staff   (in clients/web) one file, in its own slot
set -uo pipefail
cd "$(dirname "$0")/../clients/web"
dotnet build ../../server/Secucode.Api -v q -nologo -clp:ErrorsOnly || exit 1   # once, so the shards don't build over each other
out=$(mktemp -d); pids=()
for n in 1 2; do
  E2E_SLOT=$((7 + n)) E2E_NO_BUILD=1 npx playwright test --shard=$n/2 --output="test-results/shard-$n" "$@" > "$out/$n" 2>&1 & pids+=($!)
done
code=0; for p in "${pids[@]}"; do wait "$p" || code=1; done
grep -hE "^\s+(ok|x|-|[0-9]+ (passed|failed|flaky|skipped))|Error:|›" "$out"/* ; rm -r "$out"; exit $code
