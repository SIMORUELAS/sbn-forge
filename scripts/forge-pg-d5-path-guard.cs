using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public sealed class ForgeD5PathGuard : IDisposable
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share,
        IntPtr security, uint disposition, uint flags, IntPtr template);

    [StructLayout(LayoutKind.Sequential)]
    private struct AttributeTag
    {
        internal uint Attributes;
        internal uint ReparseTag;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle handle,
        int infoClass, out AttributeTag info, uint size);

    // FILE_ID_INFO stores the volume serial and the 16-byte file ID in this order.
    [StructLayout(LayoutKind.Sequential)]
    private struct FileIdentity
    {
        internal ulong VolumeSerial;
        internal ulong IdLow;
        internal ulong IdHigh;
    }

    [DllImport("kernel32.dll", EntryPoint = "GetFileInformationByHandleEx", ExactSpelling = true, SetLastError = true)]
    private static extern bool GetFileIdentity(SafeFileHandle handle, int infoClass, out FileIdentity info, uint size);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle, StringBuilder path, uint size, uint flags);

    public sealed class Observation
    {
        public string RequestedPath { get; internal set; }
        public string FinalVolumePath { get; internal set; }
        public string VolumeSerial { get; internal set; }
        public string FileId { get; internal set; }
        public uint? Attributes { get; internal set; }
        public uint? ReparseTag { get; internal set; }
        public int OpenWin32 { get; internal set; }
        public int IdentityWin32 { get; internal set; }
        public int FinalPathWin32 { get; internal set; }
        public int AttributesWin32 { get; internal set; }
    }

    public const uint GuardAccess = 0x81; // FILE_LIST_DIRECTORY or FILE_READ_DATA, plus FILE_READ_ATTRIBUTES
    public const uint GuardShare = 1; // FILE_SHARE_READ
    private const uint PathFlags = 0x02200000; // BACKUP_SEMANTICS | OPEN_REPARSE_POINT

    internal static SafeFileHandle Open(string path, uint access, uint share, out int error)
    {
        SafeFileHandle handle = CreateFileW(path, access, share, IntPtr.Zero, 3, PathFlags, IntPtr.Zero);
        error = handle.IsInvalid ? Marshal.GetLastWin32Error() : 0;
        return handle;
    }

    internal static Observation ObserveHandle(string path, SafeFileHandle handle, int openError)
    {
        var result = new Observation { RequestedPath = path, OpenWin32 = openError };
        if (openError != 0)
            return result;

        FileIdentity identity;
        if (GetFileIdentity(handle, 18, out identity, 24)) // FileIdInfo
        {
            result.VolumeSerial = identity.VolumeSerial.ToString("X16");
            result.FileId = identity.IdLow.ToString("X16") + ":" + identity.IdHigh.ToString("X16");
        }
        else
            result.IdentityWin32 = Marshal.GetLastWin32Error();

        AttributeTag tags;
        if (GetFileInformationByHandleEx(handle, 9, out tags, 8)) // FileAttributeTagInfo
        {
            result.Attributes = tags.Attributes;
            result.ReparseTag = tags.ReparseTag;
        }
        else
            result.AttributesWin32 = Marshal.GetLastWin32Error();

        var finalPath = new StringBuilder(32768);
        uint length = GetFinalPathNameByHandleW(handle, finalPath, (uint)finalPath.Capacity, 1); // VOLUME_NAME_GUID
        if (length == 0)
            result.FinalPathWin32 = Marshal.GetLastWin32Error();
        else if (length >= finalPath.Capacity)
            result.FinalPathWin32 = 122; // ERROR_INSUFFICIENT_BUFFER
        else
            result.FinalVolumePath = finalPath.ToString();
        return result;
    }

    public static Observation ObservePath(string path)
    {
        int error;
        using (SafeFileHandle handle = Open(path, 0x80, 7, out error))
            return ObserveHandle(path, handle, error);
    }

    public Observation[] ObserveChain()
    {
        var observations = new Observation[handles.Count];
        for (int i = 0; i < handles.Count; i++)
            observations[i] = ObserveHandle(paths[i], handles[i], 0);
        return observations;
    }

    public static bool SameObject(Observation first, Observation second)
    {
        return first != null && second != null &&
            first.OpenWin32 == 0 && second.OpenWin32 == 0 &&
            first.IdentityWin32 == 0 && second.IdentityWin32 == 0 &&
            !String.IsNullOrEmpty(first.FileId) && !String.IsNullOrEmpty(first.VolumeSerial) &&
            first.FileId == second.FileId && first.VolumeSerial == second.VolumeSerial;
    }

    private readonly List<string> paths = new List<string>();
    private readonly List<SafeFileHandle> handles = new List<SafeFileHandle>();

    public ForgeD5PathGuard(string path, bool directory)
    {
        string root = Path.GetPathRoot(path);
        string[] parts = path.Substring(root.Length).Split(new[] { '\\' }, StringSplitOptions.RemoveEmptyEntries);
        try
        {
            Pin(root, true);
            string current = root;
            for (int i = 0; i < parts.Length; i++)
            {
                current = Path.Combine(current, parts[i]);
                Pin(current, directory || i < parts.Length - 1);
            }
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    private void Pin(string path, bool directory)
    {
        const uint directoryAttribute = 0x10, reparseAttribute = 0x400;
        int error;
        SafeFileHandle handle = Open(path, GuardAccess, GuardShare, out error);
        if (error != 0)
        {
            handle.Dispose();
            throw new Win32Exception(error, "CreateFileW could not pin path (Win32 " + error + "): " + path);
        }
        handles.Add(handle);
        paths.Add(path);
        AttributeTag info;
        if (!GetFileInformationByHandleEx(handle, 9, out info, 8))
        {
            error = Marshal.GetLastWin32Error();
            throw new Win32Exception(error, "GetFileInformationByHandleEx failed (Win32 " + error + "): " + path);
        }
        if ((info.Attributes & reparseAttribute) != 0 ||
            ((info.Attributes & directoryAttribute) != 0) != directory)
            throw new IOException("Unexpected path type or reparse point: " + path);
    }

    public void Dispose()
    {
        for (int i = handles.Count - 1; i >= 0; i--)
            handles[i].Dispose();
        handles.Clear();
        paths.Clear();
    }
}
