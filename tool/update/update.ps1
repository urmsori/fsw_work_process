# file 폴더에 든 것을 고른 폴더에 덮어쓴다. 거기에 없는 파일은 건드리지 않는다.
param(
  [string]$Target = '',   # 비우면 폴더를 고르는 창을 띄운다
  [switch]$Yes            # 묻지 않고 바꾼다
)
$ErrorActionPreference = 'Stop'
$title = 'Work Process Editor'
$source = Join-Path $PSScriptRoot 'file'
$memory = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'fsw_work_process\target.txt'
$quiet = [bool]$Yes
if (-not $quiet) { Add-Type -AssemblyName System.Windows.Forms }

function Say([string]$text, [string]$buttons = 'OK', [string]$icon = 'Information') {
  Write-Host $text
  if ($quiet) { return 'OK' }
  $top = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
  try { return [string][System.Windows.Forms.MessageBox]::Show($top, $text, $title, $buttons, $icon) } finally { $top.Dispose() }
}
function Short($list) {
  $list = @($list)
  $text = ($list | Select-Object -First 12 | ForEach-Object { "  $_" }) -join "`n"
  if ($list.Count -gt 12) { $text += "`n  그 밖에 $($list.Count - 12)개" }
  return $text
}
function Same([string]$a, [string]$b) { return (Get-FileHash -LiteralPath $a).Hash -eq (Get-FileHash -LiteralPath $b).Hash }

# 파일 탐색기와 같은 창으로 폴더를 고른다. 주소를 적거나 붙여 넣을 수 있다.
$picker = @'
using System;
using System.Runtime.InteropServices;
namespace FswWorkProcess {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr bind, ref Guid handler, ref Guid id, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  /* 메서드의 순서가 Windows의 정의와 같아야 한다. */
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void GetResult(out IShellItem item);
  }
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog { }
  public static class Picker {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr bind, ref Guid id, out IShellItem item);
    public static string Show(IntPtr owner, string title, string start) {
      var dialog = (IFileDialog)new FileOpenDialog();
      uint options; dialog.GetOptions(out options);
      dialog.SetOptions(options | 0x20 | 0x40 | 0x800); /* 폴더만, 디스크에 있는 것만, 있는 경로만 */
      dialog.SetTitle(title);
      if (!String.IsNullOrEmpty(start)) {
        try { var id = typeof(IShellItem).GUID; IShellItem from; SHCreateItemFromParsingName(start, IntPtr.Zero, ref id, out from); dialog.SetFolder(from); } catch (Exception) { }
      }
      int code = dialog.Show(owner);
      if (code == unchecked((int)0x800704C7)) return ""; /* 취소 */
      Marshal.ThrowExceptionForHR(code);
      IShellItem item; string path; dialog.GetResult(out item); item.GetDisplayName(0x80058000, out path);
      return path;
    }
  }
}
'@
function Pick([string]$start) {
  $say = '새 파일로 바꿀 폴더를 선택하세요. work_process 폴더가 들어 있는 폴더입니다.'
  $ready = $false
  # 배율이 큰 화면에서 창이 흐리지 않게 한다. 창을 만들기 전에 불러야 한다.
  try { Add-Type -TypeDefinition $picker; [void][FswWorkProcess.Picker]::SetProcessDPIAware(); $ready = $true } catch { Write-Host $_.Exception.Message }
  $top = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
  try {
    if ($ready) { return [FswWorkProcess.Picker]::Show($top.Handle, $say, $start) }
    # PC의 보안 설정이 위의 코드를 막으면 예전 창을 쓴다.
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog -Property @{ Description = $say; SelectedPath = $start }
    if ([string]$dialog.ShowDialog($top) -eq 'OK') { return $dialog.SelectedPath }
    return ''
  } finally { $top.Dispose() }
}

try {
  if (-not (Test-Path -LiteralPath $source -PathType Container)) { throw '압축을 모두 푼 뒤에 다시 실행해야 합니다. file 폴더가 없습니다.' }

  if (-not $Target) {
    if ($quiet) { throw '-Yes를 쓰려면 -Target에 폴더를 적어야 합니다.' }
    $last = ''
    if (Test-Path -LiteralPath $memory) { $last = ([IO.File]::ReadAllText($memory)).Trim() }
    if ($last -and -not (Test-Path -LiteralPath $last -PathType Container)) { $last = '' }
    $Target = Pick $last
    if (-not $Target) { exit 0 }
  }
  if (-not (Test-Path -LiteralPath $Target -PathType Container)) { throw "폴더가 없습니다. $Target" }
  $Target = (Get-Item -LiteralPath $Target -Force).FullName
  $here = (Get-Item -LiteralPath $PSScriptRoot -Force).FullName
  if (($Target.TrimEnd('\', '/') + '\').StartsWith($here.TrimEnd('\', '/') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw '압축을 푼 폴더가 아니라 바꿀 폴더를 선택해야 합니다.' }

  # 무엇이 달라지는지 먼저 본다.
  $root = (Get-Item -LiteralPath $source -Force).FullName.TrimEnd('\', '/')
  $new = @(); $changed = @()
  foreach ($f in Get-ChildItem -LiteralPath $source -Recurse -File -Force) {
    $name = $f.FullName.Substring($root.Length + 1)
    $to = Join-Path $Target $name
    if (-not (Test-Path -LiteralPath $to)) { $new += $name }
    elseif (-not (Same $f.FullName $to)) { $changed += $name }
  }
  if (-not ($new.Count + $changed.Count)) { [void](Say "이미 모두 새 파일입니다.`n$Target"); exit 0 }

  $ask = "$Target`n"
  if ($changed.Count) { $ask += "`n바꿀 파일 $($changed.Count)개`n$(Short $changed)`n" }
  if ($new.Count) { $ask += "`n새로 넣을 파일 $($new.Count)개`n$(Short $new)`n" }
  $ask += "`n나머지 파일은 그대로 둡니다. 진행할까요?"
  if ((Say $ask 'OKCancel' 'Question') -ne 'OK') { exit 0 }

  # 바꾸기 전의 파일은 압축을 푼 폴더의 backup에 남긴다.
  $backup = Join-Path $PSScriptRoot ('backup\' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
  $failed = @()
  foreach ($name in $changed + $new) {
    try {
      $to = Join-Path $Target $name
      if ($changed -contains $name) {
        $old = Join-Path $backup $name
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $old))
        Copy-Item -LiteralPath $to -Destination $old -Force
      }
      [void][IO.Directory]::CreateDirectory((Split-Path -Parent $to))
      Copy-Item -LiteralPath (Join-Path $source $name) -Destination $to -Force
    } catch { $failed += "$name ($($_.Exception.Message))" }
  }
  if ($failed.Count) { throw "바꾸지 못한 파일이 $($failed.Count)개 있습니다. 열려 있으면 닫고 다시 실행하세요.`n$(Short $failed)" }

  if (-not $quiet) {
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $memory))
    [IO.File]::WriteAllText($memory, $Target)
  }
  $done = "파일 $($changed.Count + $new.Count)개를 바꿨습니다.`n$Target"
  if ($changed.Count) { $done += "`n`n바꾸기 전의 파일은 여기에 있습니다.`n$backup" }

  # VSCode 확장도 바뀌었으면 설치할지 묻는다.
  $vsix = 'work_process_editor.vsix'
  $code = Get-Command code.cmd -ErrorAction SilentlyContinue
  if (-not $quiet -and $code -and (($changed + $new) -contains $vsix)) {
    if ((Say "$done`n`nVSCode 확장도 새 버전으로 설치할까요?" 'YesNo' 'Question') -eq 'Yes') {
      & $code.Source --install-extension (Join-Path $Target $vsix) --force
      if ($LASTEXITCODE) { throw 'VSCode 확장을 설치하지 못했습니다. VSCode의 확장 패널에서 VSIX에서 설치를 선택하세요.' }
      [void](Say 'VSCode 확장을 설치했습니다. 열려 있는 VSCode는 다시 시작하세요.')
    }
  } else { [void](Say $done) }
  exit 0
} catch {
  [void](Say $_.Exception.Message 'OK' 'Error')
  exit 1
}
