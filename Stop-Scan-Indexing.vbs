Option Explicit

Dim fso, shell, root, pidFile, file, processId, wmi, processes, proc, isAgent

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
pidFile = fso.BuildPath(fso.BuildPath(root, "data"), "agent.pid")

If Not fso.FileExists(pidFile) Then
  MsgBox "Tidak ada agent yang tercatat sedang berjalan.", vbInformation, "Scan Indexing"
  WScript.Quit 0
End If

Set file = fso.OpenTextFile(pidFile, 1)
processId = Trim(file.ReadAll)
file.Close
If Not IsNumeric(processId) Then
  fso.DeleteFile pidFile, True
  MsgBox "File PID agent tidak valid.", vbExclamation, "Scan Indexing"
  WScript.Quit 1
End If

Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set processes = wmi.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE ProcessId=" & CLng(processId))
isAgent = False
For Each proc In processes
  If InStr(1, LCase(proc.CommandLine), "npm run dev", vbTextCompare) > 0 Then isAgent = True
Next

If isAgent Then
  shell.Run "taskkill.exe /PID " & CLng(processId) & " /T /F", 0, True
End If
fso.DeleteFile pidFile, True
MsgBox "Agent Scan Indexing dihentikan.", vbInformation, "Scan Indexing"
