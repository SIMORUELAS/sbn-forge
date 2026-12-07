#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$BinDirectory
)
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne "Desktop" -or -not [Environment]::Is64BitProcess) {
    throw "Windows PowerShell 64-bit required."
}
$root = "C:\SBN_FORGE_TEST"
function Assert-SafeDirectory([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -ne $Path -or $full -notmatch '^[A-Za-z]:\\') {
        throw "Noncanonical directory."
    }
    $current = $full
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unsafe directory: $current"
        }
        $next = Split-Path -Parent $current
        if (-not $next -or $next -eq $current) { break }
        $current = $next
    }
}
Assert-SafeDirectory $BinDirectory
if ($BinDirectory.Equals($root, [StringComparison]::OrdinalIgnoreCase) -or
    $BinDirectory.StartsWith($root + "\", [StringComparison]::OrdinalIgnoreCase) -or
    $root.StartsWith($BinDirectory.TrimEnd('\') + "\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Binary directory overlaps target."
}
$inventory = (& (Join-Path $PSScriptRoot "forge-pg-administrative-inventory.ps1")) | ConvertFrom-Json
$aclEvidence = @(
    foreach ($entry in $inventory.directories) {
        if (-not $entry.exists) { continue }
        $target = if ($entry.name -eq "") { $root } else { Join-Path $root $entry.name }
        Assert-SafeDirectory $target
        $acl = Get-Acl -LiteralPath $target -ErrorAction Stop
        [ordered]@{
            name = $entry.name
            owner = $acl.Owner
            sddl = $acl.Sddl
            inheritanceProtected = [bool]$acl.AreAccessRulesProtected
        }
    }
)
$binaries = @(
    foreach ($name in @("postgres.exe", "initdb.exe", "pg_ctl.exe", "pg_controldata.exe", "psql.exe", "pg_isready.exe")) {
        $file = Join-Path $BinDirectory $name
        $item = Get-Item -LiteralPath $file -Force -ErrorAction Stop
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unsafe executable: $name"
        }
        $hash = Get-FileHash -LiteralPath $file -Algorithm SHA256
        $signature = Get-AuthenticodeSignature -LiteralPath $file
        [ordered]@{
            name = $name
            bytes = $item.Length
            sha256 = $hash.Hash.ToLowerInvariant()
            signatureStatus = [string]$signature.Status
            signerThumbprint = if ($null -ne $signature.SignerCertificate) { $signature.SignerCertificate.Thumbprint } else { $null }
        }
    }
)
$connections = @(Get-NetTCPConnection -ErrorAction Stop | Where-Object LocalPort -eq 55439)
$report = [ordered]@{
    kind = "studio.composite.pg.c5.physical-inventory"
    version = 1
    observedAtUtc = [DateTime]::UtcNow.ToString("o")
    administrativeInventory = $inventory
    aclEvidence = $aclEvidence
    inventory = [ordered]@{ binDirectory = $BinDirectory; binaries = $binaries }
    portObservation = [ordered]@{ address = "127.0.0.1"; port = 55439; inUse = $connections.Count -gt 0 }
    effectiveAccessVerified = $false
    independentTrustAnchorVerified = $false
    binaryAuthenticityVerified = $false
    portReserved = $false
    clusterInitializationAuthorized = $false
    startupAuthorized = $false
    provisioningAuthorized = $false
    fixtureExecutionAuthorized = $false
    installationAuthorized = $false
    publicationAuthorized = $false
    certified = $false
}
$report | ConvertTo-Json -Depth 10 -Compress
