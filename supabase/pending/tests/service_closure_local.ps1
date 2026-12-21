# Run from the repository root on Windows against a disposable PostgreSQL 18 cluster only.
$ErrorActionPreference="Stop"
if (!(Test-Path -LiteralPath 'supabase/pending/20261223_service_closure.sql')) { throw "Run from repo root" }
foreach ($key in @('PGSERVICE','PGHOSTADDR','PGSERVICEFILE')) {
  Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue
}
$bin='C:/Program Files/PostgreSQL/18/bin'
$root=Join-Path $env:TEMP ("ssm-service-"+[guid]::NewGuid().ToString('N'))
$port=Get-Random -Minimum 51000 -Maximum 59000
$env:PGPASSWORD=[guid]::NewGuid().ToString("N")
$env:PGUSER='service_test'
$env:PGHOST='127.0.0.1'
$env:PGPORT="$port"
$env:PGDATABASE='postgres'
$env:PGCONNECT_TIMEOUT='5'
$env:PGOPTIONS="-c statement_timeout=10000"
$pwfile=New-TemporaryFile
try {
Set-Content -LiteralPath $pwfile.FullName -Value $env:PGPASSWORD -Encoding ascii
& "$bin/initdb.exe" -D $root -U service_test --pwfile=$($pwfile.FullName) -A scram-sha-256 -E UTF8 --locale=C --no-sync
if ($LASTEXITCODE) {throw "init failed"}
} finally {Remove-Item -LiteralPath $pwfile.FullName}
& "$bin/pg_ctl.exe" start -D $root -w -l "$root/log" -o "-p $port -h 127.0.0.1"
if ($LASTEXITCODE) {throw "start failed"}
try {
if ((& "$bin/psql.exe" -X -Atc "show data_directory").Replace("/","\") -ne $root) {throw "Unexpected cluster"}
function Invoke-ServiceSql([string]$sql) {
 & "$bin/psql.exe" -X -q -v ON_ERROR_STOP=1 -c $sql
 if ($LASTEXITCODE) {throw "query failed"}
}
Invoke-ServiceSql "create table customer_complaints(id uuid primary key,status text,updated_at timestamptz); create table customer_warranty_claims(id uuid primary key,complaint_id uuid references customer_complaints,eligibility_status text default 'REVIEW_REQUIRED'); create table customer_returns(id uuid default gen_random_uuid(), complaint_id uuid references customer_complaints, warranty_claim_id uuid references customer_warranty_claims, status text default 'EXPECTED'); insert into customer_complaints select md5(i::text)::uuid,'INVESTIGATING',now() from generate_series(1,6) i;"
& "$bin/psql.exe" -X -q -v ON_ERROR_STOP=1 -f supabase/pending/20261223_service_closure.sql
if ($LASTEXITCODE) {throw "migration failed"}
function Test-ServiceRace($first,$second,$expected) {
 $worker=Start-Process -FilePath "$bin/psql.exe" -WindowStyle Hidden -ArgumentList "-X -q -v ON_ERROR_STOP=1 -c `"BEGIN; $first; select pg_sleep(2); COMMIT;`"" -PassThru -RedirectStandardError "$root/worker.err"
 $ready=$false
 for($i=0;$i -lt 18;$i++){
 $ready=(& "$bin/psql.exe" -X -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'") -eq "1"
 if($ready){break}
 Start-Sleep -Milliseconds 40
 }
 if(!$ready){ Get-Content "$root/worker.err"; throw "Worker not waiting" }
 $message=& "$bin/psql.exe" -X -v ON_ERROR_STOP=1 -c $second 2>&1 | Out-String
 $failed=$LASTEXITCODE
 $worker.WaitForExit()
 if(!$failed -or $worker.ExitCode -ne 0 -or $message -notmatch $expected){throw "Unexpected race result $message"}
 Write-Output "PASS $expected"
}
Test-ServiceRace "insert into customer_returns(complaint_id) values(md5('1')::uuid)" "update customer_complaints set status='CLOSED' where id=md5('1')::uuid" 'Complete linked returns'
Test-ServiceRace "update customer_complaints set status='CLOSED' where id=md5('2')::uuid" "insert into customer_returns(complaint_id) values(md5('2')::uuid)" 'active complaint'
Test-ServiceRace "insert into customer_warranty_claims(id,complaint_id) values(md5('3')::uuid,md5('3')::uuid)" "update customer_complaints set status='CLOSED' where id=md5('3')::uuid" 'Complete linked returns'
Invoke-ServiceSql "update customer_warranty_claims set eligibility_status='IN_WARRANTY';"
Test-ServiceRace "insert into customer_returns(warranty_claim_id) values(md5('3')::uuid)" "update customer_complaints set status='CLOSED' where id=md5('3')::uuid" 'Complete linked returns'
Invoke-ServiceSql "update customer_returns set status='CLOSED'; update customer_complaints set status='CLOSED'; select status,count(*) from customer_complaints group by status;"
} finally { & "$bin/pg_ctl.exe" stop -D $root -w -m fast }
