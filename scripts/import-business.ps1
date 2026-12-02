param(
    [Parameter(Mandatory = $true)][string]$DataFile,
    [Parameter(Mandatory = $true)][string]$CustomerMapping,
    [Parameter(Mandatory = $true)][string]$OutputMapping,
    [ValidateSet('DryRun', 'Apply')][string]$Mode = 'DryRun',
    [string]$BookingMapping,
    [string]$QuoteMapping
)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $DataFile).Path
$customers = (Resolve-Path -LiteralPath $CustomerMapping).Path
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputMapping)
$role = 'ADMIN'
$paymentArgs = @()
if ($BookingMapping -or $QuoteMapping) {
    if (!$BookingMapping -or !$QuoteMapping) { throw 'Both payment source mappings are required.' }
    $role = 'ACCOUNTING'
    $paymentArgs = @((Resolve-Path -LiteralPath $BookingMapping).Path, (Resolve-Path -LiteralPath $QuoteMapping).Path)
}
$credential = Get-Credential -Message "ArtTravel internal import - enter the $role email and password"
if (!$credential) { throw "$role sign-in canceled." }
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($credential.Password)
$previousEncoding = $OutputEncoding
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $login = @{
        email = $credential.UserName.Trim()
        password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    }
    $payload = $login | ConvertTo-Json -Compress -Depth 4
    $envFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.local'
    $runner = Join-Path $PSScriptRoot 'import-business.mjs'
    $payload | node "--env-file=$envFile" $runner $source $customers $output $Mode @paymentArgs
    if ($LASTEXITCODE -ne 0) { throw 'Import stopped. Use the mapping to resume.' }
}
finally {
    $payload = $null
    $login = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $credential.Password.Dispose()
    $OutputEncoding = $previousEncoding
}
