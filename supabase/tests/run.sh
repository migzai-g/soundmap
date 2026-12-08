#!/usr/bin/env bash
# Uso: supabase/tests/run.sh   (precisa de um Postgres local acessível por `psql`; use PGHOST/PGUSER se necessário)
set -euo pipefail
cd "$(dirname "$0")"
DB=soundmap_rls_test
dropdb --if-exists "$DB" && createdb "$DB"
P="psql -v ON_ERROR_STOP=1 -q -X -d $DB"
$P -f supabase_stub.sql
$P -f ../migrations/0001_user_library.sql
$P -f ../migrations/0002_profiles_friends.sql
$P -f ../migrations/0002_profiles_friends.sql      # idempotência: segunda execução não pode falhar
$P -f 0002_rls_test.sql 2>&1 | grep -E "NOTICE|FAIL|ERROR" | sed 's/^psql:[^ ]* //'
echo "TODOS OS TESTES PASSARAM"
