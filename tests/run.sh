#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Use an isolated PostgreSQL 17 instance}"
db="baresto_${RANDOM}_$$_test"
base="$DATABASE_URL"
createdb --maintenance-db="$DATABASE_URL" "$db"
trap 'dropdb --maintenance-db="$base" "$db"' EXIT
export DATABASE_URL="$(bun -e 'const u=new URL(process.env.DATABASE_URL);u.pathname="/"+process.argv[1];console.log(u.href)' "$db")"
psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f database/legacy.sql
bun run migrate
bun tests/seed.ts
bun test tests/*.test.ts
