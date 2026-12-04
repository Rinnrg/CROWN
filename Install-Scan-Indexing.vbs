Option Explicit

Dim fso, shell, env, root, dataDir, urlFile, defaultUrl, frontendUrl, url, command, exitCode, file
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
dataDir = fso.BuildPath(root, "data")
If Not fso.FolderExists(dataDir) Then fso.CreateFolder(dataDir)
urlFile = fso.BuildPath(dataDir, "vercel-url.txt")
defaultUrl = ""
If fso.FileExists(urlFile) Then
  Set file = fso.OpenTextFile(urlFile, 1)
  defaultUrl = Trim(file.ReadAll)
  file.Close
End If

frontendUrl = InputBox("Masukkan alamat production website Vercel (contoh https://nama-project.vercel.app).", "Install Scan Indexing otomatis", defaultUrl)
If Len(Trim(frontendUrl)) = 0 Then WScript.Quit 0

Set url = New RegExp
url.Pattern = "^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$"
url.IgnoreCase = True
If Not url.Test(frontendUrl) Then
  MsgBox "Alamat harus berupa origin HTTPS saja.", vbExclamation, "Scan Indexing"
  WScript.Quit 1
End If

If shell.Run("cmd.exe /d /c node --version >nul 2>&1", 0, True) <> 0 Then
  MsgBox "Node.js 20.9 atau lebih baru perlu dipasang terlebih dahulu.", vbCritical, "Scan Indexing"
  WScript.Quit 1
End If

Set env = shell.Environment("PROCESS")
env("SCAN_FRONTEND_URL") = frontendUrl
shell.CurrentDirectory = root
command = "cmd.exe /d /c node scripts\install-agent.mjs"
exitCode = shell.Run(command, 1, True)
If exitCode <> 0 Then
  MsgBox "Pemasangan agent otomatis gagal. Periksa pesan di jendela setup atau data\agent.log.", vbCritical, "Scan Indexing"
  WScript.Quit exitCode
End If
MsgBox "Selesai. Agent akan berjalan otomatis setiap kali Anda login ke Windows." & vbCrLf & "Vercel akan terbuka setelah agent siap.", vbInformation, "Scan Indexing"
