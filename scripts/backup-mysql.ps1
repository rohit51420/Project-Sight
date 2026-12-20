param(
    [string]$Container = "projectsight-dev-mysql",
    [string]$OutputFile = "projectsight-backup-$(Get-Date -Format 'yyyyMMdd-HHmmss').sql"
)
$info = docker inspect $Container | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $info) { throw "Container $Container not found." }
$dbName = ($info.Config.Env | Where-Object { $_ -like "MYSQL_DATABASE=*" }).Substring("MYSQL_DATABASE=".Length)
$rootPass = ($info.Config.Env | Where-Object { $_ -like "MYSQL_ROOT_PASSWORD=*" }).Substring("MYSQL_ROOT_PASSWORD=".Length)
docker exec $Container mysqldump -u root "-p$rootPass" --single-transaction --routines --triggers $dbName > $OutputFile
if ($LASTEXITCODE -ne 0) { throw "Backup failed." }
Write-Output "Backup saved to $OutputFile"
