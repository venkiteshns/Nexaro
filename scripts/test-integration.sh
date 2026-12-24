#!/bin/sh
set -eu

case "${1:-}" in
    '') expected_status=0 ;;
    --verify-failure-cleanup) expected_status=42 ;;
    *) printf '%s\n' 'Usage: test-integration.sh [--verify-failure-cleanup]' >&2; exit 2 ;;
esac

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
run_dir=$(mktemp -d "${TMPDIR:-/tmp}/nexaro-test.XXXXXXXX")
run_id=$(basename "$run_dir" | tr '[:upper:].' '[:lower:]-')
override="$run_dir/compose.failure.yml"

compose() {
    if [ -f "$override" ]; then
        set -- -f "$override" "$@"
    fi
    docker compose --env-file /dev/null -f "$repo_root/compose.test.yml" -p "$run_id" "$@"
}
verify_cleanup() {
    label="label=com.docker.compose.project=$run_id"
    containers=$(docker ps -aq --filter "$label") || return 1
    networks=$(docker network ls -q --filter "$label") || return 1
    volumes=$(docker volume ls -q --filter "$label") || return 1
    if [ -n "$containers$networks$volumes" ]; then
        printf 'Compose resources remain for %s\n' "$run_id" >&2
        return 1
    fi
    printf 'Cleanup verified for %s after runner exit %s\n' "$run_id" "$run_status"
}
cleanup() {
    status=$?
    if [ "$started" -eq 1 ]; then
        if ! compose down --volumes || ! verify_cleanup; then
            status=1
        fi
    fi
    rm -f "$override" || status=1
    rmdir "$run_dir" || status=1
    exit "$status"
}

started=0
run_status=not-finished
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker info --format '{{.ServerVersion}}' >/dev/null

if [ "$expected_status" -eq 42 ]; then
    cat > "$override" <<'EOF'
services:
  backend-test:
    command: ["node", "-e", "console.error('Intentional cleanup verification failure'); process.exit(42)"]
EOF
fi

printf 'Starting Compose project %s\n' "$run_id"
started=1
run_status=0
compose up --build --abort-on-container-exit --exit-code-from backend-test || run_status=$?
if [ "$run_status" -ne "$expected_status" ]; then
    printf 'Expected runner exit %s, received %s\n' "$expected_status" "$run_status" >&2
    if [ "$run_status" -ne 0 ]; then
        exit "$run_status"
    fi
    exit 1
fi
