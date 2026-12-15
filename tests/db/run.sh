#!/usr/bin/env bash
# Applies the stub + all migrations to a fresh database and runs the SQL tests.
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres tests/db/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=cafe_stock_test
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB -f tests/db/supabase_stub.sql
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -o /dev/null -d $DB -f tests/db/tests.sql
echo "DB tests passed"
