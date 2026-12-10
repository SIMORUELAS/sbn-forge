Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-D5ZipDirectory {
    param([IO.Stream]$Stream)
    # Bound allocation by checking the non-ZIP64 directory before ZipArchive materializes entries.
    $reader = New-Object IO.BinaryReader($Stream, [Text.Encoding]::UTF8, $true)
    try {
        $tailLength = [int][Math]::Min($Stream.Length, 65557L)
        $tailStart = $Stream.Length - $tailLength
        $Stream.Position = $tailStart
        $tail = $reader.ReadBytes($tailLength)
        for ($end = $tail.Length - 22; $end -ge 0; $end--) {
            if ([BitConverter]::ToUInt32($tail,$end) -eq 0x06054b50 -and
                $end + 22 + [BitConverter]::ToUInt16($tail,$end + 20) -eq $tail.Length) { break }
        }
        if ($end -lt 0) { throw 'ZIP directory end not found.' }
        $count = [BitConverter]::ToUInt16($tail,$end + 10)
        $size = [BitConverter]::ToUInt32($tail,$end + 12)
        $start = [BitConverter]::ToUInt32($tail,$end + 16)
        if ([BitConverter]::ToUInt32($tail,$end + 4) -ne 0 -or
            [BitConverter]::ToUInt16($tail,$end + 8) -ne $count -or $count -lt 1 -or $count -gt 20000 -or
            $size -gt 16MB -or ([long]$start + $size) -ne ($tailStart + $end)) {
            throw 'Unsupported ZIP directory layout or limits exceeded.'
        }
        $limit = [long]$start + $size
        $Stream.Position = $start
        for ($i = 0; $i -lt $count; $i++) {
            if ($limit - $Stream.Position -lt 46 -or $reader.ReadUInt32() -ne 0x02014b50) {
                throw 'Invalid ZIP directory entry.'
            }
            $Stream.Position += 24
            $nameLength = $reader.ReadUInt16()
            $extraLength = $reader.ReadUInt16()
            $commentLength = $reader.ReadUInt16()
            $disk = $reader.ReadUInt16()
            $Stream.Position += 10 + $nameLength + $extraLength + $commentLength
            if ($disk -ne 0 -or $Stream.Position -gt $limit) { throw 'Invalid ZIP directory entry bounds.' }
        }
        if ($Stream.Position -ne $limit) { throw 'ZIP directory entry count mismatch.' }
    } finally { $reader.Dispose() }
}

function Get-D5ZipPlan {
    param($Archive, [string]$Destination)
    if ($Archive.Entries.Count -lt 1 -or $Archive.Entries.Count -gt 20000) { throw 'Unsafe entry count.' }
    $paths = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
    $prefix = $Destination + [IO.Path]::DirectorySeparatorChar
    $total = 0L
    foreach ($entry in $Archive.Entries) {
        $name = $entry.FullName.Replace('\','/')
        $directory = $name.EndsWith('/')
        $relative = if ($directory) { $name.Substring(0, $name.Length - 1) } else { $name }
        $mode = ($entry.ExternalAttributes -shr 16) -band 0xF000
        if (($mode -ne 0 -and $mode -ne $(if ($directory) { 0x4000 } else { 0x8000 })) -or
            ($entry.ExternalAttributes -band 0x400)) { throw 'Special ZIP entry refused.' }
        $parts = $relative.Split('/')
        $target = $Destination
        for ($i = 0; $i -lt $parts.Length; $i++) {
            $part = $parts[$i]
            if ($part -notmatch '^[a-zA-Z0-9_.+ -]+$' -or $part.EndsWith('.') -or $part.EndsWith(' ') -or $part.StartsWith(' ') -or
                $part -match '^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]) *(\.|$)') {
                throw 'Unsafe ZIP path segment.'
            }
            $target = [IO.Path]::Combine($target, $part)
            $last = $i -eq ($parts.Length - 1)
            $isDirectory = -not $last -or $directory
            if ($paths.ContainsKey($target)) {
                $previous = $paths[$target]
                if ($previous.Path -cne $target) { throw 'ZIP path case collision.' }
                if ($previous.Directory -ne $isDirectory) { throw 'ZIP file/directory collision.' }
                if ($last -and $previous.Explicit) { throw 'Duplicate ZIP entry.' }
                if ($last) { $previous.Explicit = $true }
            } else {
                if ($paths.Count -ge 40000) { throw 'ZIP exceeds path limit.' }
                $paths.Add($target, [pscustomobject]@{ Path=$target; Directory=$isDirectory; Explicit=$last })
            }
        }
        if ([IO.Path]::GetFullPath($target) -cne $target -or
            -not $target.StartsWith($prefix, [StringComparison]::Ordinal) -or $target.Length -gt 240) {
            throw 'ZIP destination outside review bounds.'
        }
        $total += $entry.Length
        if ($entry.Length -gt 512MB -or $total -gt 2GB -or ($directory -and $entry.Length -ne 0)) {
            throw 'ZIP exceeds extraction limits or invalid directory length.'
        }
        [pscustomobject]@{ Destination=$target; Directory=$directory; Entry=$entry }
    }
}

# The Windows caller holds path guards on the source and staging root throughout
# this function. The staging ACL protects newly created descendants.
function Expand-D5VerifiedZip {
    param([string]$Path, [string]$Destination, [string]$ExpectedHash)

    if (-not [IO.Directory]::Exists($Destination) -or
        ([IO.File]::GetAttributes($Destination) -band [IO.FileAttributes]::ReparsePoint) -or
        @([IO.Directory]::EnumerateFileSystemEntries($Destination)).Count -ne 0) {
        throw 'Expected an empty, protected staging directory.'
    }
    Add-Type -AssemblyName System.IO.Compression
    $archiveStream = [IO.File]::Open($Path, 'Open', 'Read', 'Read')
    try {
        if ($archiveStream.Length -gt 1GB) { throw 'Package exceeds the review size limit.' }
        $actual = (Get-FileHash -InputStream $archiveStream -Algorithm SHA256).Hash
        if ($actual -ine $ExpectedHash) { throw 'Provider SHA-256 mismatch.' }
        Assert-D5ZipDirectory $archiveStream
        $archiveStream.Position = 0
        $archive = New-Object IO.Compression.ZipArchive($archiveStream, [IO.Compression.ZipArchiveMode]::Read, $true)
        try {
            # Finish validation of every name and size before writing any entry.
            $plan = @(Get-D5ZipPlan $archive $Destination)
            $buffer = New-Object byte[] 65536
            foreach ($item in $plan) {
                $entry = $item.Entry
                if ($item.Directory) {
                    [void][IO.Directory]::CreateDirectory($item.Destination)
                    continue
                }
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($item.Destination))
                $source = $entry.Open()
                try {
                    $output = [IO.File]::Open($item.Destination, 'CreateNew', 'Write', 'None')
                    try {
                        $written = 0L
                        while (($count = $source.Read($buffer, 0, $buffer.Length)) -gt 0) {
                            $written += $count
                            if ($written -gt $entry.Length) { throw 'ZIP entry exceeds declared length.' }
                            $output.Write($buffer, 0, $count)
                        }
                        if ($written -ne $entry.Length) { throw 'Truncated ZIP entry.' }
                    } finally { $output.Dispose() }
                } finally { $source.Dispose() }
            }
        } finally { $archive.Dispose() }
        $actual.ToLowerInvariant()
    } finally { $archiveStream.Dispose() }
}

Export-ModuleMember -Function Expand-D5VerifiedZip
