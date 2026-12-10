#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$EvidenceDirectory,
    [System.Collections.IDictionary]$Result = [ordered]@{}
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$Result.passed = @()
$Result.nativePathGuardPassed = $false
$Result.nativeStatus = 'not-run'
$Result.probes = @()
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
    $Result.passed += $Name
}

function Assert-NativeResult {
    param([string]$Operation, [string]$Phase, [int[]]$Expected, [int]$Actual)
    $Result.probes += [ordered]@{ operation=$Operation; phase=$Phase; expectedWin32=$Expected; win32=$Actual }
    if ($Actual -notin $Expected) {
        if ($Operation -eq 'rename-directory' -and $Phase -eq 'pinned' -and $Actual -eq 0) {
            throw 'Pinned directory could be renamed. Win32 0, expected ERROR_SHARING_VIOLATION (32).'
        }
        throw "$Operation ($Phase) returned Win32 $Actual, expected $($Expected -join ' or ')."
    }
}

$scratch = Join-Path $EvidenceDirectory ('archive-tests-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($scratch)
try {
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

    if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) {
        $Result.nativeStatus = 'failed'
        if (-not ('ForgeD5PathGuard' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'forge-pg-d5-path-guard.cs') }
        if (-not ('ForgeD5PathProbe' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'forge-pg-d5-path-probe.cs') }
        $parent = Join-Path $scratch 'guard-parent'
        $movedParent = Join-Path $scratch 'guard-parent-renamed'
        $target = Join-Path $parent 'guard-target'
        $moved = Join-Path $parent 'guard-renamed'
        $candidate = Join-Path $parent 'guard-candidate'
        [void][IO.Directory]::CreateDirectory($target)
        [void][IO.Directory]::CreateDirectory($candidate)
        $guard = [ForgeD5PathGuard]::new($target, $true)
        try {
            Assert-NativeResult 'rename-directory' 'pinned' 32 ([ForgeD5PathProbe]::Rename($target, $moved))
            Assert-NativeResult 'remove-directory' 'pinned' 32 ([ForgeD5PathProbe]::RemoveDirectory($target))
            Assert-NativeResult 'rename-ancestor' 'pinned' 32 ([ForgeD5PathProbe]::Rename($parent, $movedParent))

            # Positive controls: real extraction creates children and reopens the source while guarded.
            $zip = Join-Path $scratch 'valid.zip'
            $renamedZip = Join-Path $scratch 'renamed.zip'
            $replacementZip = Join-Path $scratch 'replacement.zip'
            [IO.File]::Copy($zip, $replacementZip)
            $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
            $zipGuard = [ForgeD5PathGuard]::new($zip, $false)
            try {
                Assert-NativeResult 'rename-zip' 'pinned' 32 ([ForgeD5PathProbe]::Rename($zip, $renamedZip))
                Assert-NativeResult 'delete-zip' 'pinned' 32 ([ForgeD5PathProbe]::DeleteFile($zip))
                Assert-NativeResult 'open-zip-for-delete' 'pinned' 32 ([ForgeD5PathProbe]::OpenForDelete($zip))
                # Replacement can report ACCESS_DENIED against an open destination. The separate
                # DELETE-open probe must report a sharing violation, and the same replacement must
                # succeed once the guard is released.
                Assert-NativeResult 'replace-zip' 'pinned' @(32, 5) ([ForgeD5PathProbe]::ReplaceFile($replacementZip, $zip))
                Assert-NativeResult 'open-zip-for-write' 'pinned' 32 ([ForgeD5PathProbe]::OpenForWrite($zip))
                $actualHash = Expand-D5VerifiedZip $zip $target $hash
                $extracted = Join-Path $target 'pgsql/bin/test.exe'
                $inventoryGuard = [ForgeD5PathGuard]::new((Split-Path -Parent $extracted), $true)
                try {
                    if ($actualHash -ine $hash -or (Get-Content -LiteralPath $extracted -Raw) -ne 'fixture' -or
                        @(Get-ChildItem -LiteralPath (Split-Path -Parent $extracted)).Count -ne 1) {
                        throw 'Reading or enumerating the guarded extraction failed.'
                    }
                    $Result.guardedExtractionAndInventoryPassed = $true
                } finally { $inventoryGuard.Dispose() }
            } finally { $zipGuard.Dispose() }
            Assert-NativeResult 'open-zip-for-write' 'released' 0 ([ForgeD5PathProbe]::OpenForWrite($zip))
            Assert-NativeResult 'open-zip-for-delete' 'released' 0 ([ForgeD5PathProbe]::OpenForDelete($zip))
            Assert-NativeResult 'replace-zip' 'released' 0 ([ForgeD5PathProbe]::ReplaceFile($replacementZip, $zip))
            Assert-NativeResult 'rename-zip' 'released' 0 ([ForgeD5PathProbe]::Rename($zip, $renamedZip))
            Assert-NativeResult 'delete-zip' 'released' 0 ([ForgeD5PathProbe]::DeleteFile($renamedZip))
        } finally { $guard.Dispose() }

        # Directory replacement is a rename away followed by a rename into the vacant name.
        # Win32 does not support MoveFileExW replacement of an existing directory.
        Assert-NativeResult 'rename-directory' 'released' 0 ([ForgeD5PathProbe]::Rename($target, $moved))
        Assert-NativeResult 'substitute-directory' 'released' 0 ([ForgeD5PathProbe]::Rename($candidate, $target))
        Assert-NativeResult 'remove-directory' 'released' 0 ([ForgeD5PathProbe]::RemoveDirectory($target))
        Assert-NativeResult 'rename-ancestor' 'released' 0 ([ForgeD5PathProbe]::Rename($parent, $movedParent))
        $Result.nativePathGuardPassed = $true
        $Result.nativeStatus = 'passed'
    }
    $Result
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
