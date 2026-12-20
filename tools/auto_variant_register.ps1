<#
  auto_variant_register.ps1 — 작업 스케줄러에 GamestudioAutoVariant를 등록한다.

  ■ 왜 따로 있나
    "로그온 여부와 상관없이" 돌게 하려면 LogonType=S4U가 필요한데, S4U 등록에는
    관리자 권한이 필요하다. 비관리자로는 Interactive(로그온했을 때만)로만 등록된다.

  ■ 쓰는 법
    관리자 PowerShell에서 한 번만:
      powershell -NoProfile -ExecutionPolicy Bypass -File tools\auto_variant_register.ps1

    관리자 권한 없이 돌리면 Interactive로 등록하고 그 사실을 알려 준다.

  ■ 멈추는 법
    저장소 루트에 STOP 파일을 만든다.   New-Item -ItemType File STOP
    다시 켜려면 STOP을 지운다.
#>

$ErrorActionPreference = 'Stop'

$Repo = Split-Path -Parent $PSScriptRoot
$Ps1  = Join-Path $Repo 'tools\auto_variant.ps1'
$Name = 'GamestudioAutoVariant'

if (-not (Test-Path $Ps1)) { throw "스크립트를 찾을 수 없다: $Ps1" }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
          ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Ps1`"" `
  -WorkingDirectory $Repo

# 1시간마다. 놓친 실행은 전원이 들어오면 따라잡는다(StartWhenAvailable).
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) `
  -RepetitionInterval (New-TimeSpan -Hours 1)

# AllowStartIfOnBatteries:$false = 전원 연결 시에만 시작
# MultipleInstances IgnoreNew    = 이전 실행이 남아 있으면 새로 띄우지 않는다
# ExecutionTimeLimit 3시간        = 매달려 있으면 끊는다 (스크립트의 stale lock 기준과 같다)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -AllowStartIfOnBatteries:$false -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 3)

$desc = 'pinball-hero variant hourly (AGREEMENTS H). Stop: create STOP file in repo root.'

if ($isAdmin) {
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" `
    -LogonType S4U -RunLevel Limited
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Description $desc -Force | Out-Null
} else {
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger `
    -Settings $settings -Description $desc -Force | Out-Null
}

$t = Get-ScheduledTask -TaskName $Name
Write-Host ("등록됨: {0}  state={1}  LogonType={2}" -f $t.TaskName, $t.State, $t.Principal.LogonType)
Write-Host ("반복={0}  배터리일 때 시작 안 함={1}" -f $t.Triggers[0].Repetition.Interval, $t.Settings.DisallowStartIfOnBatteries)

if ($t.Principal.LogonType -ne 'S4U') {
  Write-Host ''
  Write-Host '주의: LogonType=Interactive 다. 로그온해 있을 때만 돈다.' -ForegroundColor Yellow
  Write-Host '      로그온 여부와 상관없이 돌리려면 관리자 PowerShell에서 이 스크립트를 다시 실행한다.' -ForegroundColor Yellow
}
