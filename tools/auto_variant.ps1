<#
  auto_variant.ps1 — 핀볼히어로 변형판을 사람 개입 없이 1시간마다 하나씩 쌓는다.
  AGREEMENTS H "무인 반복" 참조.

  멈추는 법: 저장소 루트에 STOP 파일을 만든다.   New-Item -ItemType File STOP
  다시 켜는 법: STOP 파일을 지운다.

  스케줄러 등록은 tools/auto_variant_register.ps1 이 한 번 해 둔다.
#>

$ErrorActionPreference = 'Continue'

$Repo    = Split-Path -Parent $PSScriptRoot
$Stop    = Join-Path $Repo 'STOP'
$LockDir = Join-Path $Repo '.auto_variant.lock'
$LogDir  = Join-Path $Repo 'logs\auto'
$Stamp   = Get-Date -Format 'yyyyMMdd-HHmmss'

# --- 1. STOP 파일이 있으면 아무것도 안 한다 -------------------------------
if (Test-Path $Stop) { exit 0 }

# --- 2. 로그 준비 ---------------------------------------------------------
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }
$Log = Join-Path $LogDir "$Stamp.log"
function Say($m) { "$(Get-Date -Format 'HH:mm:ss')  $m" | Tee-Object -FilePath $Log -Append }

Say "repo: $Repo"

# --- 3. 중복 실행 방지 ----------------------------------------------------
# 디렉터리 생성은 원자적이라 잠금으로 쓴다. 3시간 넘은 잠금은 죽은 것으로 본다.
if (Test-Path $LockDir) {
  $age = (Get-Date) - (Get-Item $LockDir).CreationTime
  if ($age.TotalHours -gt 3) {
    Say "stale lock ($([int]$age.TotalMinutes)분) -> 제거"
    try { [System.IO.Directory]::Delete($LockDir, $true) } catch { Say "lock 제거 실패: $_"; exit 0 }
  } else {
    Say "이미 실행 중 ($([int]$age.TotalMinutes)분) -> 종료"
    exit 0
  }
}
try { New-Item -ItemType Directory -Path $LockDir -ErrorAction Stop | Out-Null }
catch { Say "lock 획득 실패 -> 종료"; exit 0 }

try {
  Set-Location $Repo

  # --- 4. 최신 main 받기 --------------------------------------------------
  Say "git pull"
  $pull = & git pull --ff-only origin main 2>&1
  $pull | Tee-Object -FilePath $Log -Append | Out-Null
  if ($LASTEXITCODE -ne 0) { Say "git pull 실패 -> 종료 (다음 실행이 이어감)"; exit 0 }

  # --- 5. /variant 실행 ---------------------------------------------------
  # -p            : 화면 없는 비대화 모드
  # --permission-mode dontAsk : 묻지 않는다. settings의 허용 규칙에 없는 도구는 그냥 실패한다
  # --verbose     : 로그에 도구 호출이 남는다
  Say "claude -p /variant 시작"
  $env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
  & claude -p "/variant" --permission-mode dontAsk --verbose 2>&1 |
    Tee-Object -FilePath $Log -Append | Out-Null
  $code = $LASTEXITCODE
  Say "claude 종료 코드: $code"

  if ($code -ne 0) {
    # 사용량 한도·API 오류 등. 고치려 들지 않고 그냥 끝낸다. 다음 실행이 이어간다.
    Say "실패 또는 중단 -> 종료 (다음 실행이 이어감)"
    exit 0
  }

  Say "완료"
}
finally {
  if (Test-Path $LockDir) {
    try { [System.IO.Directory]::Delete($LockDir, $true) } catch { }
  }
}
