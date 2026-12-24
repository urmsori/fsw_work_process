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

# 창을 실제로 띄워 폴더를 고른다. 이 PC에 기억된 폴더를 바꾸므로 GitHub에서만 한다.
if ($env:CI) {
  Add-Type -Namespace Test -Name Win -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
'@
  function Wait-Window([string]$title) {
    for ($i = 0; $i -lt 150; $i++) { $w = [Test.Win]::FindWindow('#32770', $title); if ($w -ne [IntPtr]::Zero) { Start-Sleep -Milliseconds 700; return $w }; Start-Sleep -Milliseconds 200 }
    return [IntPtr]::Zero
  }
  function Press($window, [int]$id) { [void][Test.Win]::PostMessage($window, 0x111, [IntPtr]$id, [IntPtr]::Zero) }
  function Open { return Start-Process powershell.exe -ArgumentList "-NoProfile -STA -ExecutionPolicy Bypass -File `"$pack\update.ps1`"" -PassThru }
  function End($p) { if ($p.WaitForExit(30000)) { return $true }; $p.Kill(); return $false }
  $title = '새 파일로 바꿀 폴더를 선택하세요. work_process 폴더가 들어 있는 폴더입니다.'
  Put (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'fsw_work_process\target.txt') $target

  $p = Open; $w = Wait-Window $title
  Check 'explorer style window' ($w -ne [IntPtr]::Zero -and [Test.Win]::FindWindowEx($w, [IntPtr]::Zero, 'DUIViewWndClassName', $null) -ne [IntPtr]::Zero)
  Press $w 2
  Check 'cancel changes nothing' ((End $p) -and (Text "$target\README.md") -eq 'new')

  $p = Open; $w = Wait-Window $title; Press $w 1
  $w = Wait-Window 'Work Process Editor'
  Check 'asks before replacing' ($w -ne [IntPtr]::Zero -and (Text "$target\README.md") -eq 'new')
  Press $w 1
  for ($i = 0; $i -lt 50 -and (Text "$target\README.md") -ne 'newer'; $i++) { Start-Sleep -Milliseconds 200 }
  Start-Sleep -Seconds 1; [void][Test.Win]::PostMessage((Wait-Window 'Work Process Editor'), 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
  Check 'picked folder is replaced' ((End $p) -and (Text "$target\README.md") -eq 'newer')
}
Remove-Item -LiteralPath $box -Recurse -Force
if ($bad) { exit 1 }
