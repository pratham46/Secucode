#!/usr/bin/env bash
# Runs the browser tests in parallel shards, each with its own MySQL, API and dev server (slots 1 to 4).
#   scripts/test-e2e.sh                    everything, 4 shards (about 1 GB of memory each; SHARDS=2 for a smaller computer)
#   E2E_SLOT=3 npx playwright test staff   (in clients/web) one file, in its own slot
set -uo pipefail
cd "$(dirname "$0")/../clients/web"
dotnet build ../../server/Secucode.Api -v q -nologo -clp:ErrorsOnly || exit 1   # once, so the shards don't build over each other
shards=${SHARDS:-4}; out=$(mktemp -d); pids=()
for ((n = 1; n <= shards; n++)); do
  E2E_SLOT=$n E2E_NO_BUILD=1 npx playwright test --shard=$n/$shards --output="test-results/shard-$n" "$@" > "$out/$n" 2>&1 & pids+=($!)
done
code=0; for p in "${pids[@]}"; do wait "$p" || code=1; done
grep -hE "^\s+(ok|x|-|[0-9]+ (passed|failed|flaky|skipped))|Error:|›" "$out"/* ; rm -r "$out"; exit $code
