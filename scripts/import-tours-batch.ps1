param(
    [Parameter(Mandatory = $true)]
    [string]$DataFile,

    [ValidateSet('DryRun', 'Apply')]
    [string]$Mode = 'DryRun'
)

$ErrorActionPreference = 'Stop'
$inputFile = (Resolve-Path -LiteralPath $DataFile).Path
$webRoot = Split-Path -Parent $PSScriptRoot
$runner = Join-Path $PSScriptRoot 'import-tours-batch.mjs'
$modeArg = if ($Mode -eq 'Apply') { '--apply' } else { '--dry-run' }

# Validate local data before asking for credentials.
& node $runner $inputFile --check-file
if ($LASTEXITCODE -ne 0) { throw 'Input validation failed.' }

$email = Read-Host 'ArtTravel admin email'
$securePassword = Read-Host 'ArtTravel admin password' -AsSecureString
$passwordPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
$oldOutputEncoding = $OutputEncoding
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $payload = @{
        email = $email.Trim()
        password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPtr)
    } | ConvertTo-Json -Compress
    $envFile = Join-Path $webRoot '.env.local'
    $payload | & node "--env-file=$envFile" $runner $inputFile $modeArg
    if ($LASTEXITCODE -ne 0) { throw 'Import command failed. Review the output before retrying.' }
}
finally {
    $payload = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPtr)
    $securePassword.Dispose()
    $OutputEncoding = $oldOutputEncoding
}
