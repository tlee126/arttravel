param(
    [Parameter(Mandatory = $true)]
    [string]$DataFile,
    [ValidateSet('TourDoan01', 'SuKien')]
    [string]$Batch = 'TourDoan01',
    [ValidateSet('DryRun', 'Apply')]
    [string]$Mode = 'DryRun'
)

$ErrorActionPreference = 'Stop'
$inputFile = (Resolve-Path -LiteralPath $DataFile).Path
$runner = Join-Path $PSScriptRoot 'import-service-catalog.mjs'
$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.local'
$modeArg = if ($Mode -eq 'Apply') { '--apply' } else { '--dry-run' }

& node $runner $inputFile --check-file $Batch
if ($LASTEXITCODE -ne 0) { throw 'Input validation failed.' }

$email = Read-Host 'ArtTravel admin email'
$password = Read-Host 'ArtTravel admin password (input is hidden)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
$previousEncoding = $OutputEncoding
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $payload = @{
        email = $email.Trim()
        password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } | ConvertTo-Json -Compress
    $payload | & node "--env-file=$envFile" $runner $inputFile $modeArg $Batch
    if ($LASTEXITCODE -ne 0) { throw 'Import stopped. Review the report above.' }
}
finally {
    $payload = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $password.Dispose()
    $OutputEncoding = $previousEncoding
}
