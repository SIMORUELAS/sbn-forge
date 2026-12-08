#requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}
if ($PackagePath -notmatch '^[A-Za-z]:\\' -or $PackagePath -match '(^|\\)\.{1,2}(\\|$)' -or
    $PackagePath.Substring(2).Contains(':')) { throw 'Absolute local package path required.' }
$item = Get-Item -LiteralPath $PackagePath -Force
if ($item.PSIsContainer -or $item.Extension -ne '.exe') { throw 'Installer executable required.' }
$cursor = $item
while ($null -ne $cursor) {
    if ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point rejected.' }
    if ($cursor -is [IO.FileInfo]) { $cursor = $cursor.Directory }
    else { $cursor = $cursor.Parent }
}
# Hold a read handle denying concurrent writes and deletion during observation.
$stream = [IO.File]::Open($item.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
try {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
    $signature = Get-AuthenticodeSignature -LiteralPath $item.FullName
    $signer = $signature.SignerCertificate
    $timestamp = $signature.TimeStamperCertificate
    [ordered]@{
        kind = 'studio.composite.pg.c5.package-observation'
        version = 1
        observedAtUtc = [DateTime]::UtcNow.ToString('o')
        packageEvidence = [ordered]@{ sha256 = $digest; bytes = $stream.Length }
        signatureStatus = [string]$signature.Status
        signerThumbprint = if ($null -ne $signer) { $signer.Thumbprint } else { $null }
        signerSubject = if ($null -ne $signer) { $signer.Subject } else { $null }
        timestampThumbprint = if ($null -ne $timestamp) { $timestamp.Thumbprint } else { $null }
        independentTrustAnchorVerified = $false
        packageAuthenticityVerified = $false
        patchLevelVerified = $false
        clusterInitializationAuthorized = $false
        startupAuthorized = $false
        certified = $false
    } | ConvertTo-Json -Depth 5 -Compress
}
finally { $stream.Dispose() }
