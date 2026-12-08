#requires -Version 5.1
#requires -RunAsAdministrator
[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='High')]
param([switch]$Apply, [Security.SecureString]$AccountPassword)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}
$root = 'C:\SBN_FORGE_TEST'
$drive = Get-Item -LiteralPath 'C:\' -Force
if ($drive.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe drive root.' }
$inventory = & (Join-Path $PSScriptRoot 'forge-pg-administrative-inventory.ps1') | ConvertFrom-Json
if ($inventory.accountExists -or $inventory.dataExists -or $inventory.evidenceExists -or
    @($inventory.directories | Where-Object { $_.exists }).Count -gt 0) {
    throw 'Existing resources require independent reconciliation.'
}
if (-not $Apply) {
    Write-Output 'PLAN ONLY: create disabled account and protected directories; no changes.'
    return
}
if ($null -eq $AccountPassword) { throw 'Secure account password required.' }
if (-not $PSCmdlet.ShouldProcess($root, 'Create disabled dedicated account and protected directories')) { return }
# Recheck after interactive confirmation.
$inventory = & (Join-Path $PSScriptRoot 'forge-pg-administrative-inventory.ps1') | ConvertFrom-Json
if ($inventory.accountExists -or $inventory.dataExists -or $inventory.evidenceExists -or
    @($inventory.directories | Where-Object { $_.exists }).Count -gt 0) {
    throw 'Inventory changed; stop.'
}
# Create root with protected ACL in the creation call, not after creation.
$admin = New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$system = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetOwner($admin)
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($admin, $system)) {
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
# CreateDirectory can adopt an existing directory: use native exclusive creation.
if (-not ('ForgeC5.AdminDirectory' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace ForgeC5 {
    public static class AdminDirectory {
        [StructLayout(LayoutKind.Sequential)]
        struct SA { public int Length; public IntPtr Descriptor; public int Inherit; }
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern bool CreateDirectory(string path, ref SA attributes);
        public static void Create(string path, byte[] descriptor) {
            var pin = GCHandle.Alloc(descriptor, GCHandleType.Pinned);
            try {
                var sa = new SA { Length = Marshal.SizeOf(typeof(SA)), Descriptor = pin.AddrOfPinnedObject() };
                if (!CreateDirectory(path, ref sa))
                    throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            } finally { pin.Free(); }
        }
    }
}
'@
}
foreach ($entry in $inventory.directories) {
    $path = if ($entry.name -eq '') { $root } else { Join-Path $root $entry.name }
    [ForgeC5.AdminDirectory]::Create($path, $acl.GetSecurityDescriptorBinaryForm())
}
New-LocalUser -Name 'SBNForgePgTest' -Password $AccountPassword -Disabled -Description 'Dedicated SBN FORGE PostgreSQL test identity' | Out-Null
$account = Get-LocalUser -Name 'SBNForgePgTest'
if ($account.Enabled) { throw 'Unexpected enabled account; reconcile manually.' }
# No runner access is granted in this initial quarantine stage.
# No evidence claiming effective ACL verification is produced.
Write-Output 'QUARANTINE CREATED: independent ACL review and runner access provisioning pending.'
