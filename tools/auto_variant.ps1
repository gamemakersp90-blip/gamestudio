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
# Tee-Object / Out-File 기본값은 UTF-16이라 로그가 깨진다. UTF-8로 고정한다.
function Say($m) {
  $line = "$(Get-Date -Format 'HH:mm:ss')  $m"
  Write-Host $line
  Out-File -FilePath $Log -Append -Encoding utf8 -InputObject $line
}
function Dump($lines) {
  if ($null -ne $lines) { Out-File -FilePath $Log -Append -Encoding utf8 -InputObject ($lines | Out-String) }
}

Say "repo: $Repo"

# --- 3. 중복 실행 방지 ----------------------------------------------------
# 디렉터리 생성은 원자적이라 잠금으로 쓴다. 안에 pid 파일을 남긴다.
# stale 판정: (a) pid 파일이 없거나 (b) 그 프로세스가 죽었거나 (c) 3시간이 넘었다.
$PidFile = Join-Path $LockDir 'pid'

function Unlock {
  if (Test-Path $LockDir) {
    for ($i = 0; $i -lt 3; $i++) {
      try { Remove-Item -LiteralPath $LockDir -Recurse -Force -ErrorAction Stop; return }
      catch { Start-Sleep -Milliseconds 300 }
    }
    Say "경고: lock 제거 실패 — 다음 실행이 stale로 보고 지운다"
  }
}

if (Test-Path $LockDir) {
  $age   = (Get-Date) - (Get-Item $LockDir).CreationTime
  $alive = $false
  if (Test-Path $PidFile) {
    $p = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($p -match '^\d+$') { $alive = $null -ne (Get-Process -Id ([int]$p) -ErrorAction SilentlyContinue) }
  }
  if ($alive -and $age.TotalHours -le 3) {
    Say "이미 실행 중 (pid $p, $([int]$age.TotalMinutes)분) -> 종료"
    exit 0
  }
  Say "stale lock ($([int]$age.TotalMinutes)분, alive=$alive) -> 제거"
  Unlock
}
try { New-Item -ItemType Directory -Path $LockDir -ErrorAction Stop | Out-Null }
catch { Say "lock 획득 실패 -> 종료"; exit 0 }
Set-Content -LiteralPath $PidFile -Value $PID -Encoding ascii

try {
  Set-Location $Repo

  # --- 4. 최신 main 받기 --------------------------------------------------
  # native exe에 2>&1을 붙이면 PowerShell 5.1이 stderr 각 줄을 ErrorRecord로 감싸
  # 종료코드 0인데도 $?가 false가 된다. 리다이렉트하지 않고 종료코드만 본다.
  Say "git pull"
  $pull = & git pull --ff-only origin main
  Dump $pull
  if ($LASTEXITCODE -ne 0) { Say "git pull 실패 (exit $LASTEXITCODE) -> 종료 (다음 실행이 이어감)"; Unlock; exit 0 }

  # --- 5. /variant 실행 ---------------------------------------------------
  # -p            : 화면 없는 비대화 모드
  # --permission-mode dontAsk : 묻지 않는다. settings의 허용 규칙에 없는 도구는 그냥 실패한다
  # --verbose     : 로그에 도구 호출이 남는다
  Say "claude -p /variant 시작"
  $env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
  $out = & claude -p "/variant" --permission-mode dontAsk --verbose
  Dump $out
  $code = $LASTEXITCODE
  Say "claude 종료 코드: $code"

  if ($code -ne 0) {
    # 사용량 한도·API 오류 등. 고치려 들지 않고 그냥 끝낸다. 다음 실행이 이어간다.
    Say "실패 또는 중단 -> 종료 (다음 실행이 이어감)"
    Unlock
    exit 0
  }

  Say "완료"
}
finally {
  # try 안의 exit가 finally를 건너뛸 수 있어 위에서도 Unlock을 부른다. 여기는 보험이다.
  Unlock
}
