#!/usr/bin/env bash
set -euo pipefail

verify="$(cd "$(dirname "$0")" && pwd)/verify.sh"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
expect_status() {
    local expected="$1" status=0
    shift
    "$@" || status=$?
    if [[ "$status" != "$expected" ]]; then
        printf 'Expected exit %s, got %s\n' "$expected" "$status" >&2
        exit 1
    fi
}

cd "$scratch"
expect_status 128 bash "$verify" true 2>/dev/null
git init -q
mkdir nested
cd nested

bash "$verify" bash -c '[[ "$PWD" -ef "$1" && "$2" == "one argument" ]]' _ "$scratch" 'one argument'
expect_status 23 bash "$verify" bash -c 'exit 23'
expect_status 2 bash "$verify" 2>/dev/null

printf 'clean\n' > ../example.txt
git add ../example.txt
printf 'trailing space \n' > ../example.txt
expect_status 2 bash "$verify" bash -c 'exit 23' >/dev/null
git add ../example.txt
expect_status 2 bash "$verify" bash -c 'exit 23' >/dev/null

printf 'Verification script tests passed.\n'
