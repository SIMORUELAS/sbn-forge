#requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$EvidenceDirectory)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'forge-pg-d5-archive.psm1') -Force
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Test-Fixture {
    param([string]$Name, [string[]]$Entries, [string]$ErrorPattern, [int]$FileMode = 0)
    $zipPath = Join-Path $scratch "$Name.zip"
    $dest = Join-Path $scratch $Name
    [void][IO.Directory]::CreateDirectory($dest)
    $archive = [IO.Compression.ZipFile]::Open($zipPath, 'Create')
    try {
        foreach ($nameInZip in $Entries) {
            $item = $archive.CreateEntry($nameInZip)
            if ($FileMode) { $item.ExternalAttributes = $FileMode }
            if (-not $nameInZip.EndsWith('/')) {
                $writer = New-Object IO.StreamWriter($item.Open())
                try { $writer.Write('fixture') } finally { $writer.Dispose() }
            }
        }
    } finally { $archive.Dispose() }
    if ($Name -eq 'limit' -or $Name -eq 'centralCount') {
        # Patch only the central directory's uncompressed size in this tiny test fixture.
        $bytes = [IO.File]::ReadAllBytes($zipPath)
        $central = [BitConverter]::ToInt32($bytes, $bytes.Length - 6)
        if ([BitConverter]::ToUInt32($bytes, $central) -ne 0x02014b50) { throw 'Invalid test ZIP layout.' }
        if ($Name -eq 'limit') {
            [BitConverter]::GetBytes([uint32](512MB + 1)).CopyTo($bytes, $central + 24)
        } else {
            [BitConverter]::GetBytes([uint16]1).CopyTo($bytes, $bytes.Length - 14)
            [BitConverter]::GetBytes([uint16]1).CopyTo($bytes, $bytes.Length - 12)
        }
        [IO.File]::WriteAllBytes($zipPath, $bytes)
    }
    $hash = (Get-FileHash -LiteralPath $zipPath).Hash
    if ($Name -eq 'checksum') { $hash = '0' * 64 }
    $failure = $null
    try { $actual = Expand-D5VerifiedZip $zipPath $dest $hash } catch { $failure = $_ }
    if ($ErrorPattern) {
        if (-not $failure -or $failure.Exception.Message -notmatch $ErrorPattern) {
            throw "Unexpected result for ${Name}: $failure"
        }
        if (@(Get-ChildItem -LiteralPath $dest -Force).Count) { throw "Rejected ZIP left output: $Name" }
    } else {
        if ($failure) { throw $failure }
        if ($actual -ine $hash -or (Get-Content -LiteralPath (Join-Path $dest 'pgsql/bin/test.exe') -Raw) -ne 'fixture') {
            throw 'Valid ZIP contents mismatch.'
        }
    }
    $Name
}

$scratch = Join-Path $EvidenceDirectory ('archive-tests-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($scratch)
try {
    $passed = @(
        Test-Fixture valid @('pgsql/bin/test.exe','pgsql/bin/') ''
        Test-Fixture checksum @('file.txt') 'SHA-256 mismatch'
        Test-Fixture traversal @('first.txt','../outside.txt') 'Unsafe ZIP path'
        Test-Fixture collision @('bin/example.dll','BIN/other.dll') 'ZIP path case collision'
        Test-Fixture duplicate @('bin/file','bin/file') 'Duplicate ZIP entry'
        Test-Fixture fileDirectory @('bin','bin/file') 'ZIP file/directory collision'
        Test-Fixture stream @('bin/a.txt:secret') 'Unsafe ZIP path'
        Test-Fixture device @('bin/CON.dll') 'Unsafe ZIP path'
        Test-Fixture symlink @('link') 'Special ZIP entry' -1610612736
        Test-Fixture limit @('large') 'exceeds extraction limits'
        Test-Fixture centralCount @('first','second') 'entry count mismatch'
    )
    $nativePathGuard = $false
    if ($env:OS -eq 'Windows_NT') {
        if (-not ('ForgeD5PathGuard' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'forge-pg-d5-path-guard.cs') }
        $target = Join-Path $scratch 'guard-target'
        $moved = Join-Path $scratch 'guard-renamed'
        [void][IO.Directory]::CreateDirectory($target)
        $guard = [ForgeD5PathGuard]::new($target, $true)
        try {
            $blocked = $false
            try { [IO.Directory]::Move($target, $moved) } catch [IO.IOException], [UnauthorizedAccessException] { $blocked = $true }
            if (-not $blocked) { throw 'Pinned directory could be renamed.' }
            $nativePathGuard = $true
        } finally { $guard.Dispose() }
        [IO.Directory]::Move($target, $moved)
    }
    [ordered]@{passed=$passed; nativePathGuardPassed=$nativePathGuard}
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
