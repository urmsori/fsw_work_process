# update.ps1의 검사. Windows의 powershell.exe로 실행한다.
$ErrorActionPreference = 'Stop'
$box = Join-Path ([IO.Path]::GetTempPath()) ('update test [1] ' + [guid]::NewGuid())
$pack = Join-Path $box 'pack'; $target = Join-Path $box '대상 폴더'
function Put($path, $text) { [void][IO.Directory]::CreateDirectory((Split-Path -Parent $path)); [IO.File]::WriteAllText($path, $text) }
function Text($path) { return [IO.File]::ReadAllText($path) }
function Check($name, $ok) { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name"; $script:bad = $true } }
function Run([string]$to) {
  $info = New-Object Diagnostics.ProcessStartInfo -Property @{ FileName = 'cmd.exe'; UseShellExecute = $false; RedirectStandardOutput = $true; RedirectStandardInput = $true; StandardOutputEncoding = [Text.Encoding]::UTF8 }
  $info.Arguments = "/d /s /c `"chcp 65001 > nul & call `"$pack\update.cmd`" -Yes -Target `"$to`"`""
  $p = [Diagnostics.Process]::Start($info); $p.StandardInput.Close()
  $script:out = $p.StandardOutput.ReadToEnd(); $p.WaitForExit(); Write-Host $script:out
  return $p.ExitCode
}
$bad = $false
Put "$pack\file\README.md" 'new'; Put "$pack\file\same.txt" 'same'; Put "$pack\file\.agents\skills\a\SKILL.md" 'skill'
foreach ($f in 'update.cmd', 'update.ps1') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $pack }
Put "$target\README.md" 'old'; Put "$target\same.txt" 'same'; Put "$target\work_process\mine.md" 'mine'

$code = Run "$target"
Check 'exit 0' ($code -eq 0)
Check 'korean text' ($out -match '파일 2개를 바꿨습니다')
Check 'replaced' ((Text "$target\README.md") -eq 'new')
Check 'hidden folder added' ((Text "$target\.agents\skills\a\SKILL.md") -eq 'skill')
Check 'mine kept' ((Text "$target\work_process\mine.md") -eq 'mine')
$old = @(Get-ChildItem -LiteralPath "$pack\backup" -Recurse -File)
Check 'only the replaced one is backed up' ($old.Count -eq 1 -and (Text $old[0].FullName) -eq 'old')
$code = Run "$target"
Check 'nothing to do' ($code -eq 0 -and $out -match '이미 모두')
Check 'missing folder fails' ((Run "$box\none") -ne 0)
Check 'own folder refused' ((Run "$pack") -ne 0)
Put "$pack\file\README.md" 'newer'
$lock = [IO.File]::Open("$target\README.md", 'Open', 'Read', 'Read')
try { $code = Run "$target" } finally { $lock.Close() }
Check 'open file is reported' ($code -ne 0 -and $out -match 'README.md' -and (Text "$target\README.md") -eq 'new')

# 창을 띄우는 부품이 이 PowerShell에 있는지 본다.
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.SelectedPath = $target
$f = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
Check 'dialog parts' ($d.SelectedPath -eq $target -and $f.TopMost)
Remove-Item -LiteralPath $box -Recurse -Force
if ($bad) { exit 1 }
