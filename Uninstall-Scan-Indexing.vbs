Option Explicit

Dim shell, fso, root, command, exitCode
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = root
command = "cmd.exe /d /c node scripts\uninstall-agent.mjs"
exitCode = shell.Run(command, 1, True)
If exitCode <> 0 Then
  MsgBox "Gagal menghapus agent otomatis.", vbCritical, "Scan Indexing"
End If
