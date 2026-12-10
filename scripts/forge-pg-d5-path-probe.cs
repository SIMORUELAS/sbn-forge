using System;
using System.Runtime.InteropServices;

// Use Win32 directly so the test can distinguish sharing violations from unrelated failures.
public static class ForgeD5PathProbe
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool MoveFileExW(string source, string target, uint flags);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool RemoveDirectoryW(string path);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool DeleteFileW(string path);

    public static int Rename(string source, string target) { return MoveFileExW(source, target, 0) ? 0 : Marshal.GetLastWin32Error(); }

    public static int ReplaceFile(string source, string target) { return MoveFileExW(source, target, 1) ? 0 : Marshal.GetLastWin32Error(); }

    public static int RemoveDirectory(string path) { return RemoveDirectoryW(path) ? 0 : Marshal.GetLastWin32Error(); }

    public static int DeleteFile(string path) { return DeleteFileW(path) ? 0 : Marshal.GetLastWin32Error(); }

    public static int OpenForWrite(string path) { return ProbeOpen(path, 2); } // FILE_WRITE_DATA

    public static int OpenForDelete(string path) { return ProbeOpen(path, 0x10000); } // DELETE

    private static int ProbeOpen(string path, uint access)
    {
        int error;
        using (ForgeD5PathGuard.Open(path, access, 7, out error))
            return error;
    }

    public sealed class Trial
    {
        public uint Access { get; internal set; }
        public uint Share { get; internal set; }
        public ForgeD5PathGuard.Observation HeldBefore { get; internal set; }
        public ForgeD5PathGuard.Observation OriginalBefore { get; internal set; }
        public ForgeD5PathGuard.Observation HeldAfter { get; internal set; }
        public ForgeD5PathGuard.Observation OriginalAfter { get; internal set; }
        public ForgeD5PathGuard.Observation DestinationAfter { get; internal set; }
        public ForgeD5PathGuard.Observation OriginalAfterSubstitution { get; internal set; }
        public int? DeleteOpenWin32 { get; internal set; }
        public int? WriteOpenWin32 { get; internal set; }
        public int? RenameWhileOpenWin32 { get; internal set; }
        public int? SubstituteWhileOpenWin32 { get; internal set; }
        public int RenameAfterCloseWin32 { get; internal set; }
    }

    public static Trial Compare(string original, string moved, string candidate, string released, uint access, uint share)
    {
        var result = new Trial { Access = access, Share = share };
        int error;
        using (var held = ForgeD5PathGuard.Open(original, access, share, out error))
        {
            result.HeldBefore = ForgeD5PathGuard.ObserveHandle(original, held, error);
            result.OriginalBefore = ForgeD5PathGuard.ObservePath(original);
            if (error == 0)
            {
                result.DeleteOpenWin32 = OpenForDelete(original);
                result.WriteOpenWin32 = OpenForWrite(original);
                result.RenameWhileOpenWin32 = Rename(original, moved);
                result.HeldAfter = ForgeD5PathGuard.ObserveHandle(original, held, 0);
                result.OriginalAfter = ForgeD5PathGuard.ObservePath(original);
                result.DestinationAfter = ForgeD5PathGuard.ObservePath(moved);
                if (result.RenameWhileOpenWin32 == 0)
                {
                    result.SubstituteWhileOpenWin32 = Rename(candidate, original);
                    result.OriginalAfterSubstitution = ForgeD5PathGuard.ObservePath(original);
                }
            }
        }
        result.RenameAfterCloseWin32 = Rename(result.RenameWhileOpenWin32 == 0 ? moved : original, released);
        return result;
    }
}
