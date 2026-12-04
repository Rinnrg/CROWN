Option Explicit

Dim fso, shell, root, nodeFile, nodePath, serviceScript, command, exitCode, file
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
nodeFile = fso.BuildPath(fso.BuildPath(root, "data"), "node-path.txt")
If Not fso.FileExists(nodeFile) Then WScript.Quit 1

Set file = fso.OpenTextFile(nodeFile, 1)
nodePath = Trim(file.ReadAll)
file.Close
If Len(nodePath) = 0 Then WScript.Quit 1

serviceScript = fso.BuildPath(fso.BuildPath(root, "scripts"), "agent-service.mjs")
command = """" & nodePath & """ """ & serviceScript & """"
exitCode = shell.Run(command, 0, True)
WScript.Quit exitCode
