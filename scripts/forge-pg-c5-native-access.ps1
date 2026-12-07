#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 64-bit required.'
}
$account = Get-LocalUser -Name 'SBNForgePgTest' -ErrorAction Stop
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if ($identity.User.Value -ne $account.SID.Value -or -not $account.Enabled) {
    throw 'Dedicated enabled account token required; no account changes performed.'
}
# Open existing directories only, with individual mutation rights.
# No write, delete, ACL change or creation is performed.
if (-not ('ForgeC5.NativeAccess' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace ForgeC5 {
    public static class NativeAccess {
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        private static extern SafeFileHandle CreateFile(string path, uint access,
            uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
        public static int Probe(string path, uint access) {
            using (var handle = CreateFile(path, access, 7, IntPtr.Zero, 3,
                0x02200000, IntPtr.Zero)) {
                return handle.IsInvalid ? Marshal.GetLastWin32Error() : 0;
            }
        }
    }
}
'@
}
$root = 'C:\SBN_FORGE_TEST'
$observations = @(
    foreach ($name in @('', 'security', 'security\trust', 'security\ledger')) {
        $path = if ($name -eq '') { $root } else { Join-Path $root $name }
        $current = $path
        while ($current) {
            $item = Get-Item -LiteralPath $current -Force
            if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Unsafe path: $current"
            }
            $next = Split-Path -Parent $current
            if (-not $next -or $next -eq $current) { break }
            $current = $next
        }
        $acl = Get-Acl -LiteralPath $path
        $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
        $mask = [uint32]0
        foreach ($right in @(2,4,16,64,256,65536,262144,524288)) {
            $result = [ForgeC5.NativeAccess]::Probe($path, [uint32]$right)
            if ($result -eq 0) { $mask = $mask -bor [uint32]$right }
            elseif ($result -ne 5) { throw "Indeterminate access probe: $result" }
        }
        [ordered]@{ name = $name; accountSid = $identity.User.Value; ownerSid = $owner; grantedMask = $mask }
    }
)
[ordered]@{
    kind = 'studio.composite.pg.c5.native-access-observation'
    version = 1
    accountSid = $identity.User.Value
    observations = $observations
    observedAtUtc = [DateTime]::UtcNow.ToString('o')
    effectiveAccessVerified = $false
    startupAuthorized = $false
    clusterInitializationAuthorized = $false
    certified = $false
} | ConvertTo-Json -Depth 6 -Compress
