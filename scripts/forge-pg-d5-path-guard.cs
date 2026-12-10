using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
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
        // FILE_READ_ATTRIBUTES alone does not enter the read/write/delete share accounting.
        // Bit 1 is FILE_LIST_DIRECTORY on a directory and FILE_READ_DATA on a file.
        const uint readDataOrListDirectory = 0x1, readAttributes = 0x80;
        const uint shareRead = 1, openExisting = 3;
        const uint backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
        const uint directoryAttribute = 0x10, reparseAttribute = 0x400;
        SafeFileHandle handle = CreateFileW(path, readDataOrListDirectory | readAttributes, shareRead, IntPtr.Zero,
            openExisting, backupSemantics | openReparsePoint, IntPtr.Zero);
        if (handle.IsInvalid)
        {
            int error = Marshal.GetLastWin32Error();
            handle.Dispose();
            throw new Win32Exception(error, "CreateFileW could not pin path (Win32 " + error + "): " + path);
        }
        handles.Add(handle);
        AttributeTag info;
        if (!GetFileInformationByHandleEx(handle, 9, out info, 8))
        {
            int error = Marshal.GetLastWin32Error();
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
    }
}
