using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

// Use Win32 directly so the test can distinguish sharing violations from unrelated failures.
public static class ForgeD5PathProbe
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool MoveFileExW(string source, string target, uint flags);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool RemoveDirectoryW(string path);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool DeleteFileW(string path);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share,
        IntPtr security, uint disposition, uint flags, IntPtr template);

    public static int Rename(string source, string target) { return MoveFileExW(source, target, 0) ? 0 : Marshal.GetLastWin32Error(); }

    public static int ReplaceFile(string source, string target) { return MoveFileExW(source, target, 1) ? 0 : Marshal.GetLastWin32Error(); }

    public static int RemoveDirectory(string path) { return RemoveDirectoryW(path) ? 0 : Marshal.GetLastWin32Error(); }

    public static int DeleteFile(string path) { return DeleteFileW(path) ? 0 : Marshal.GetLastWin32Error(); }

    public static int OpenForWrite(string path) { return ProbeOpen(path, 2); } // FILE_WRITE_DATA

    public static int OpenForDelete(string path) { return ProbeOpen(path, 0x10000); } // DELETE

    private static int ProbeOpen(string path, uint access)
    {
        const uint shareAll = 7, openExisting = 3;
        using (SafeFileHandle handle = CreateFileW(path, access, shareAll, IntPtr.Zero, openExisting, 0, IntPtr.Zero))
        {
            return handle.IsInvalid ? Marshal.GetLastWin32Error() : 0;
        }
    }
}
