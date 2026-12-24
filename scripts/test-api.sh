#!/usr/bin/env bash
# Runs the API tests split over parallel processes, each with its own MySQL container.
#   scripts/test-api.sh                  everything except the Docker sandbox tests, in 3 shards
#   SHARDS=1 scripts/test-api.sh         one process (low memory)
#   scripts/test-api.sh GradingTests     only the named test classes, in one process
set -uo pipefail
cd "$(dirname "$0")/../server"
dotnet build Secucode.Api.Tests -v q -nologo -clp:ErrorsOnly || exit 1
run() { dotnet test Secucode.Api.Tests --no-build --nologo --filter "$1" 2>&1 | grep -vE "MSB3277|^\s*$|VSTest|Starting test|A total of"; return "${PIPESTATUS[0]}"; }

if [ $# -gt 0 ]; then
  filter=""; for c in "$@"; do filter+="|FullyQualifiedName~.$c."; done
  run "${filter#|}"; exit $?
fi

shards=${SHARDS:-3}
classes=(); for f in Secucode.Api.Tests/*Tests.cs; do classes+=("$(basename "$f" .cs)"); done
out=$(mktemp -d); pids=(); others=""
for ((s = 1; s < shards; s++)); do
  filter=""
  for ((i = s; i < ${#classes[@]}; i += shards)); do
    filter+="|FullyQualifiedName~.${classes[i]}."; others+="&FullyQualifiedName!~.${classes[i]}."
  done
  run "(${filter#|})&Category!=Docker" > "$out/$s" & pids+=($!)
done
# The first shard takes whatever the others didn't, so a new or oddly named class is never skipped.
run "Category!=Docker$others" > "$out/0" & pids+=($!)
code=0; for p in "${pids[@]}"; do wait "$p" || code=1; done
cat "$out"/*; rm -r "$out"; exit $code
