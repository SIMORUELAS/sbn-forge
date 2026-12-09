#requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BinDirectory)
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne "Desktop" -or -not [Environment]::Is64BitProcess) { throw "Windows PowerShell 5.1 x64 required." }
$full = [IO.Path]::GetFullPath($BinDirectory)
if ($full -ne $BinDirectory -or $full -notmatch '^[A-Za-z]:\\' -or $full -match '^[A-Za-z]:\\$') { throw "Noncanonical directory." }
$current = $full
while ($current) {
    $item = Get-Item -LiteralPath $current -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unsafe directory." }
    $next = Split-Path -Parent $current
    if (-not $next -or $next -eq $current) { break }
    $current = $next
}
$names = @("postgres.exe","initdb.exe","pg_ctl.exe","pg_controldata.exe","psql.exe","pg_isready.exe")
$files = @(Get-ChildItem -LiteralPath $full -Force | Where-Object { $_.Extension -ieq ".dll" -or $names -contains $_.Name } | Sort-Object Name)
foreach ($name in $names) { if (@($files | Where-Object Name -eq $name).Count -ne 1) { throw "Missing executable: $name" } }
$observedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$rows = @(foreach ($file in $files) {
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unsafe file: $($file.Name)" }
    $stream = [IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        $reader = New-Object IO.BinaryReader($stream)
        if ($stream.Length -lt 64 -or $reader.ReadUInt16() -ne 0x5A4D) { throw "Invalid DOS header." }
        $stream.Position = 60
        $offset = $reader.ReadInt32()
        if ($offset -lt 64 -or $offset -gt ($stream.Length - 6)) { throw "Invalid PE offset." }
        $stream.Position = $offset
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) { throw "Invalid AMD64 PE header." }
        $stream.Position = 0
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace("-","").ToLowerInvariant() } finally { $sha.Dispose() }
        $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
        $pin = $null
        if ($null -ne $signature.SignerCertificate) {
            $sha = [Security.Cryptography.SHA256]::Create()
            try { $pin = [BitConverter]::ToString($sha.ComputeHash($signature.SignerCertificate.RawData)).Replace("-","").ToLowerInvariant() } finally { $sha.Dispose() }
        }
        [ordered]@{name=$file.Name;bytes=$stream.Length;sha256=$hash;machine="AMD64";regularFile=$true;reparsePoint=$false;signatureStatus=[string]$signature.Status;signerCertificateSha256=$pin}
    } finally { $stream.Dispose() }
})
[ordered]@{kind="studio.composite.pg.d2.native-library-inventory";version=1;binDirectory=$full;observedAt=$observedAt;files=$rows;dependencyClosureVerified=$false;certified=$false} | ConvertTo-Json -Depth 6 -Compress
