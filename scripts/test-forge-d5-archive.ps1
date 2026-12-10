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

function Test-ObservedIdentity {
    param($Held, $Reopened)
    return [ForgeD5PathGuard]::SameObject($Held, $Reopened) -and
        $Held.FinalPathWin32 -eq 0 -and $Reopened.FinalPathWin32 -eq 0 -and
        $Held.AttributesWin32 -eq 0 -and $Reopened.AttributesWin32 -eq 0 -and
        $Held.FinalVolumePath -ceq $Reopened.FinalVolumePath
}

function Measure-NativeSharing {
    $configurations = @(
        @{ name='attributes-read-share'; access=[uint32]0x80; share=[uint32]1 },
        @{ name='guard-read-share'; access=[ForgeD5PathGuard]::GuardAccess; share=[ForgeD5PathGuard]::GuardShare },
        @{ name='generic-read-share'; access=[uint32]2147483648; share=[uint32]1 },
        @{ name='guard-share-all-control'; access=[ForgeD5PathGuard]::GuardAccess; share=[uint32]7 }
    )
    $Result.matrix = @()
    foreach ($kind in @('directory', 'file')) {
        foreach ($config in $configurations) {
            $row = [ordered]@{ kind=$kind; configuration=$config.name; trial=$null; error=$null; checksPassed=$null }
            $Result.matrix += $row
            try {
                $original = Join-Path $scratch "$kind-$($config.name)"
                $candidate = "$original-candidate"
                if ($kind -eq 'directory') {
                    [void][IO.Directory]::CreateDirectory($original)
                    [void][IO.Directory]::CreateDirectory($candidate)
                } else {
                    [IO.File]::WriteAllText($original, 'original')
                    [IO.File]::WriteAllText($candidate, 'candidate')
                }
                $trial = [ForgeD5PathProbe]::Compare($original, "$original-moved", $candidate, "$original-released",
                    $config.access, $config.share)
                $row.trial = $trial
                $row.sameAtOpen = Test-ObservedIdentity $trial.HeldBefore $trial.OriginalBefore
                $row.heldIdentitySurvived = [ForgeD5PathGuard]::SameObject($trial.HeldBefore, $trial.HeldAfter)
                $row.renamePreservedIdentity = [ForgeD5PathGuard]::SameObject($trial.HeldAfter, $trial.DestinationAfter)
                $row.substitutionDetected = $trial.SubstituteWhileOpenWin32 -eq 0 -and
                    $null -ne $trial.OriginalAfterSubstitution.FileId -and
                    -not [ForgeD5PathGuard]::SameObject($trial.HeldAfter, $trial.OriginalAfterSubstitution)
                if ($config.name -eq 'guard-read-share') {
                    $row.checksPassed = $row.sameAtOpen -and $row.heldIdentitySurvived -and
                        $trial.DeleteOpenWin32 -eq 32 -and $trial.WriteOpenWin32 -eq 32 -and
                        $trial.RenameWhileOpenWin32 -eq 32 -and $trial.RenameAfterCloseWin32 -eq 0 -and
                        (Test-ObservedIdentity $trial.HeldAfter $trial.OriginalAfter) -and
                        $trial.DestinationAfter.OpenWin32 -eq 2
                } elseif ($config.name -eq 'guard-share-all-control') {
                    $row.checksPassed = $row.sameAtOpen -and $row.heldIdentitySurvived -and
                        $trial.DeleteOpenWin32 -eq 0 -and $trial.WriteOpenWin32 -eq 0 -and
                        $trial.RenameWhileOpenWin32 -eq 0 -and $trial.RenameAfterCloseWin32 -eq 0 -and
                        $row.renamePreservedIdentity -and $row.substitutionDetected
                }
            } catch {
                $row.error = $_.Exception.Message
                $row.checksPassed = $false
            }
        }
    }
    $Result.matrixPassed = @($Result.matrix | Where-Object { $_.checksPassed -eq $false }).Count -eq 0
}

function New-ZipMoveFixture {
    param([string]$Name, [switch]$ExistingDestination)
    $source = Join-Path $scratch "$Name-source.zip"
    $destination = Join-Path $scratch "$Name-destination.zip"
    $fixture = Join-Path $scratch 'valid.zip'
    [IO.File]::Copy($fixture, $source)
    if ($ExistingDestination) { [IO.File]::Copy($fixture, $destination) }
    [ordered]@{ source=$source; destination=$destination }
}

function Measure-ZipMove {
    param([string]$Phase, [string]$Operation, $Fixture)

    $trial = [ordered]@{ phase=$Phase; operation=$Operation; fixture=$Fixture.source; steps=@(); outcome=$null; error=$null; passed=$false }
    $Result.zipMoves += $trial
    $source = $Fixture.source
    $destination = $Fixture.destination
    try {
        foreach ($operationName in @('source-delete', 'source-write', 'destination-delete', 'destination-write', 'move')) {
            $step = [ordered]@{
                operation=$operationName; win32=$null
                sourceBefore=[ForgeD5PathGuard]::ObservePath($source)
                destinationBefore=[ForgeD5PathGuard]::ObservePath($destination)
                sourceAfter=$null; destinationAfter=$null
            }
            $trial.steps += $step
            $step.win32 = switch ($operationName) {
                'source-delete' { [ForgeD5PathProbe]::OpenForDelete($source) }
                'source-write' { [ForgeD5PathProbe]::OpenForWrite($source) }
                'destination-delete' { [ForgeD5PathProbe]::OpenForDelete($destination) }
                'destination-write' { [ForgeD5PathProbe]::OpenForWrite($destination) }
                'move' {
                    if ($Operation -eq 'replace') { [ForgeD5PathProbe]::ReplaceFile($source, $destination) }
                    else { [ForgeD5PathProbe]::Rename($source, $destination) }
                }
            }
            $step.sourceAfter = [ForgeD5PathGuard]::ObservePath($source)
            $step.destinationAfter = [ForgeD5PathGuard]::ObservePath($destination)
        }

        $destinationOpenExpected = if ($Operation -eq 'rename') { 2 } elseif ($Phase -eq 'zip-pinned') { 32 } else { 0 }
        $move = $trial.steps[-1]
        $sameAtSource = Test-ObservedIdentity $move.sourceBefore $move.sourceAfter
        $sameAtDestination = Test-ObservedIdentity $move.destinationBefore $move.destinationAfter
        $destinationReady = if ($Operation -eq 'rename') { $move.destinationBefore.OpenWin32 -eq 2 } else {
            (Test-ObservedIdentity $move.destinationBefore $move.destinationBefore) -and
                -not [ForgeD5PathGuard]::SameObject($move.sourceBefore, $move.destinationBefore)
        }
        $identitiesReady = (Test-ObservedIdentity $move.sourceBefore $move.sourceBefore) -and $destinationReady
        $openSequencePassed = $trial.steps[0].win32 -eq 0 -and $trial.steps[1].win32 -eq 0 -and
            $trial.steps[2].win32 -eq $destinationOpenExpected -and $trial.steps[3].win32 -eq $destinationOpenExpected
        $moved = $move.win32 -eq 0 -and $move.sourceAfter.OpenWin32 -eq 2 -and
            [ForgeD5PathGuard]::SameObject($move.sourceBefore, $move.destinationAfter)
        $blocked = $move.win32 -in @(32, 5) -and $sameAtSource -and $sameAtDestination
        $outerRenameBlocked = $Phase -eq 'outer-only' -and $Operation -eq 'rename' -and
            $identitiesReady -and $openSequencePassed -and $move.win32 -eq 32 -and $sameAtSource -and
            $move.destinationBefore.OpenWin32 -eq 2 -and $move.destinationAfter.OpenWin32 -eq 2
        $trial.passed = $identitiesReady -and $openSequencePassed -and $(switch ($Phase) {
            'zip-pinned' { $blocked }
            'outer-only' { $moved -or $outerRenameBlocked -or ($Operation -eq 'replace' -and $move.win32 -eq 32 -and $blocked) }
            'all-released' { $moved }
        })
        $trial.outcome = if ($moved) { 'moved' } elseif ($blocked -or $outerRenameBlocked) { 'blocked-with-identities-preserved' } else { 'unexpected' }
        if (-not $trial.passed) { $trial.error = "$Operation ($Phase) did not meet Win32 or identity expectations. Move Win32: $($move.win32)." }
    } catch {
        $trial.error = $_.Exception.Message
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
        if (('ForgeD5PathGuard' -as [type]) -or ('ForgeD5PathProbe' -as [type])) {
            throw 'D5 native types are already loaded. Start a fresh Windows PowerShell process.'
        }
        $nativeSource = @(
            (Join-Path $PSScriptRoot 'forge-pg-d5-path-guard.cs'),
            (Join-Path $PSScriptRoot 'forge-pg-d5-path-probe.cs')
        )
        $versionKey = Get-Item -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
        $drive = New-Object IO.DriveInfo([IO.Path]::GetPathRoot($scratch))
        $Result.nativeEnvironment = [ordered]@{
            os=[Environment]::OSVersion.VersionString; windowsBuild=$versionKey.GetValue('CurrentBuildNumber')
            buildRevision=$versionKey.GetValue('UBR'); fileSystem=$drive.DriveFormat
            powerShell=[string]$PSVersionTable.PSVersion; process64Bit=[Environment]::Is64BitProcess
            flags='0x02200000'; sources=@(Get-FileHash -LiteralPath $nativeSource -Algorithm SHA256)
        }
        Add-Type -Path $nativeSource
        Measure-NativeSharing
        $parent = Join-Path $scratch 'guard-parent'
        $movedParent = Join-Path $scratch 'guard-parent-renamed'
        $target = Join-Path $parent 'guard-target'
        $moved = Join-Path $parent 'guard-renamed'
        $candidate = Join-Path $parent 'guard-candidate'
        [void][IO.Directory]::CreateDirectory($target)
        [void][IO.Directory]::CreateDirectory($candidate)
        $Result.zipMoves = @()
        $guard = [ForgeD5PathGuard]::new($target, $true)
        try {
            $Result.originalRename = [ordered]@{
                heldBefore=$guard.ObserveChain()
                originalBefore=[ForgeD5PathGuard]::ObservePath($target)
                renameWin32=$null; heldAfter=$null; originalAfter=$null; destinationAfter=$null
            }
            $Result.originalRename.renameWin32 = [ForgeD5PathProbe]::Rename($target, $moved)
            $Result.originalRename.heldAfter = $guard.ObserveChain()
            $Result.originalRename.originalAfter = [ForgeD5PathGuard]::ObservePath($target)
            $Result.originalRename.destinationAfter = [ForgeD5PathGuard]::ObservePath($moved)
            Assert-NativeResult 'rename-directory' 'pinned' 32 $Result.originalRename.renameWin32
            if (-not (Test-ObservedIdentity $Result.originalRename.heldBefore[-1] $Result.originalRename.originalBefore) -or
                -not (Test-ObservedIdentity $Result.originalRename.heldAfter[-1] $Result.originalRename.originalAfter) -or
                -not [ForgeD5PathGuard]::SameObject($Result.originalRename.heldBefore[-1], $Result.originalRename.heldAfter[-1])) {
                throw 'The guarded directory identity could not be verified.'
            }
            Assert-NativeResult 'remove-directory' 'pinned' 32 ([ForgeD5PathProbe]::RemoveDirectory($target))
            Assert-NativeResult 'rename-ancestor' 'pinned' 32 ([ForgeD5PathProbe]::Rename($parent, $movedParent))

            # Positive controls: real extraction creates children and reopens the source while guarded.
            $zip = Join-Path $scratch 'valid.zip'
            $renamedZip = Join-Path $scratch 'renamed.zip'
            $replacementZip = Join-Path $scratch 'replacement.zip'
            [IO.File]::Copy($zip, $replacementZip)
            $pinnedReplacement = New-ZipMoveFixture 'pinned-replacement' -ExistingDestination
            $replacementGuard = [ForgeD5PathGuard]::new($pinnedReplacement.destination, $false)
            try { Measure-ZipMove 'zip-pinned' 'replace' $pinnedReplacement }
            finally { $replacementGuard.Dispose() }
            $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
            $zipGuard = [ForgeD5PathGuard]::new($zip, $false)
            try {
                Assert-NativeResult 'rename-zip' 'pinned' 32 ([ForgeD5PathProbe]::Rename($zip, $renamedZip))
                Assert-NativeResult 'delete-zip' 'pinned' 32 ([ForgeD5PathProbe]::DeleteFile($zip))
                Assert-NativeResult 'open-zip-for-delete' 'pinned' 32 ([ForgeD5PathProbe]::OpenForDelete($zip))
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
            Measure-ZipMove 'outer-only' 'rename' (New-ZipMoveFixture 'outer-rename')
            Measure-ZipMove 'outer-only' 'replace' (New-ZipMoveFixture 'outer-replace' -ExistingDestination)
        } finally { $guard.Dispose() }

        # A separate fixture per operation. The extracted source is also checked after both
        # guards and the archive streams have been disposed.
        Measure-ZipMove 'all-released' 'rename' (New-ZipMoveFixture 'released-rename')
        Measure-ZipMove 'all-released' 'replace' (New-ZipMoveFixture 'released-replace' -ExistingDestination)
        Measure-ZipMove 'all-released' 'replace' ([ordered]@{source=$replacementZip; destination=$zip})
        Assert-NativeResult 'rename-zip' 'released' 0 ([ForgeD5PathProbe]::Rename($zip, $renamedZip))
        Assert-NativeResult 'delete-zip' 'released' 0 ([ForgeD5PathProbe]::DeleteFile($renamedZip))

        # Directory replacement is a rename away followed by a rename into the vacant name.
        # Win32 does not support MoveFileExW replacement of an existing directory.
        Assert-NativeResult 'rename-directory' 'released' 0 ([ForgeD5PathProbe]::Rename($target, $moved))
        Assert-NativeResult 'substitute-directory' 'released' 0 ([ForgeD5PathProbe]::Rename($candidate, $target))
        Assert-NativeResult 'remove-directory' 'released' 0 ([ForgeD5PathProbe]::RemoveDirectory($target))
        Assert-NativeResult 'rename-ancestor' 'released' 0 ([ForgeD5PathProbe]::Rename($parent, $movedParent))
        $moveFailures = @($Result.zipMoves | Where-Object { -not $_.passed })
        if ($moveFailures.Count) { throw ($moveFailures.error -join ' ') }
        if (-not $Result.matrixPassed) { throw 'Native sharing matrix did not meet the guard and positive-control criteria.' }
        $Result.nativePathGuardPassed = $true
        $Result.nativeStatus = 'passed'
    }
    $Result
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
