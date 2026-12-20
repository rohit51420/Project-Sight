param(
    [Parameter(Mandatory=$true)][string]$InputFile,
    [string]$Container = "projectsight-dev-mysql"
)
if (-not (Test-Path $InputFile)) { throw "Backup file $InputFile not found." }
$info = docker inspect $Container | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $info) { throw "Container $Container not found." }
$dbName = ($info.Config.Env | Where-Object { $_ -like "MYSQL_DATABASE=*" }).Substring("MYSQL_DATABASE=".Length)
$rootPass = ($info.Config.Env | Where-Object { $_ -like "MYSQL_ROOT_PASSWORD=*" }).Substring("MYSQL_ROOT_PASSWORD=".Length)
Get-Content $InputFile -Raw | docker exec -i $Container mysql -u root "-p$rootPass" $dbName
if ($LASTEXITCODE -ne 0) { throw "Restore failed." }
Write-Output "Restored $InputFile into $dbName"
