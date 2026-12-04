Option Explicit

Dim fso, shell, env, root, dataDir, urlFile, pidFile
Dim frontendUrl, urlPattern, file, command, processId, wmi, processes, proc, isRunning

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
dataDir = fso.BuildPath(root, "data")
If Not fso.FolderExists(dataDir) Then fso.CreateFolder(dataDir)

urlFile = fso.BuildPath(dataDir, "vercel-url.txt")
pidFile = fso.BuildPath(dataDir, "agent.pid")
shell.CurrentDirectory = root

If fso.FileExists(pidFile) Then
  Set file = fso.OpenTextFile(pidFile, 1)
  processId = Trim(file.ReadAll)
  file.Close
  isRunning = False
  If IsNumeric(processId) Then
    Set wmi = GetObject("winmgmts:\\.\root\cimv2")
    Set processes = wmi.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE ProcessId=" & CLng(processId))
    For Each proc In processes
      If InStr(1, LCase(proc.CommandLine), "npm run dev", vbTextCompare) > 0 Then isRunning = True
    Next
  End If
  If isRunning Then
    MsgBox "Scan Indexing agent sudah berjalan. Buka website Vercel atau gunakan Stop-Scan-Indexing.vbs untuk menghentikannya.", vbInformation, "Scan Indexing"
    WScript.Quit 0
  End If
  fso.DeleteFile pidFile, True
End If

frontendUrl = ""
If fso.FileExists(urlFile) Then
  Set file = fso.OpenTextFile(urlFile, 1)
  frontendUrl = Trim(file.ReadAll)
  file.Close
End If

frontendUrl = InputBox("Masukkan alamat production website Vercel (contoh https://nama-project.vercel.app).", "Scan Indexing", frontendUrl)
If Len(Trim(frontendUrl)) = 0 Then WScript.Quit 0

Set urlPattern = New RegExp
urlPattern.Pattern = "^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$"
urlPattern.IgnoreCase = True
If Not urlPattern.Test(frontendUrl) Then
  MsgBox "Alamat harus berupa origin HTTPS, tanpa path. Contoh: https://nama-project.vercel.app", vbExclamation, "Scan Indexing"
  WScript.Quit 1
End If
If Right(frontendUrl, 1) = "/" Then frontendUrl = Left(frontendUrl, Len(frontendUrl) - 1)

Set file = fso.CreateTextFile(urlFile, True)
file.Write frontendUrl
file.Close

If shell.Run("cmd.exe /d /c node --version >nul 2>&1", 0, True) <> 0 Then
  MsgBox "Node.js 20.9 atau lebih baru perlu dipasang terlebih dahulu.", vbCritical, "Scan Indexing"
  WScript.Quit 1
End If

If Not fso.FolderExists(fso.BuildPath(root, "node_modules")) Then
  command = "cmd.exe /d /c npm install >> data\agent.log 2>&1"
  If shell.Run(command, 0, True) <> 0 Then
    MsgBox "Pemasangan dependency gagal. Lihat data\agent.log.", vbCritical, "Scan Indexing"
    WScript.Quit 1
  End If
End If

Set env = shell.Environment("PROCESS")
env("SCAN_KEY") = ""
env("SCAN_FRONTEND_URL") = frontendUrl
env("SCAN_ALLOWED_ORIGINS") = frontendUrl
command = "cmd.exe /d /c npm run dev >> data\agent.log 2>&1"
processId = shell.Run(command, 0, False)

Set file = fso.CreateTextFile(pidFile, True)
file.Write CStr(processId)
file.Close

MsgBox "Agent dimulai di latar belakang. Website Vercel akan terbuka otomatis setelah agent siap." & vbCrLf & vbCrLf & "Excel desktop harus terbuka, dan PC/HP harus berada di Wi-Fi yang sama." & vbCrLf & "Log agent: data\agent.log", vbInformation, "Scan Indexing"
