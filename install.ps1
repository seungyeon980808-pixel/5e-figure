# 5e-figure 한 번에 설치 (윈도우 PowerShell)
# 실행: irm https://raw.githubusercontent.com/seungyeon980808-pixel/5e-figure/main/install.ps1 | iex
#   또는 저장소를 받은 뒤: pwsh -File install.ps1 [-SkipLogin]   (이 파일은 BOM 없는 UTF-8이라 irm|iex·PowerShell 7에 맞춤)
# 하는 일: Node·Git 설치(없을 때만) → Codex·Claude 명령줄 → 5e-figure 플러그인 → codex login → 설치 확인
# 이미 있는 것은 건너뛰므로 여러 번 실행해도 된다.
param([switch]$SkipLogin)

$ErrorActionPreference = 'Continue'
if ($env:EXAM_MAKER_SKIP_LOGIN) { $SkipLogin = $true }
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$env:PYTHONUTF8 = '1'
$fail = @()

function Step($t) { Write-Host ""; Write-Host "▶ $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "  ✔ $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  ! $t" -ForegroundColor Yellow }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $npmBin = Join-Path $env:APPDATA 'npm'
  if ((Test-Path $npmBin) -and ($env:Path -notlike "*$npmBin*")) { $env:Path += ";$npmBin" }
}
function Works($cmd, $arg) {
  # 윈도우 스토어의 가짜 python(설치 안내 창만 띄움)을 걸러 내려고 실제로 실행해 본다.
  try { $null = & $cmd $arg 2>$null; return ($LASTEXITCODE -eq 0) } catch { return $false }
}
function Winget-Install($id, $name) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Warn "winget이 없어 $name 을(를) 설치하지 못했습니다. 직접 설치해 주세요."; $script:fail += $name; return }
  Write-Host "  $name 설치 중… (관리자 확인 창이 뜨면 「예」)"
  winget install --id $id -e --silent --accept-source-agreements --accept-package-agreements | Out-Host
  Refresh-Path
}

Refresh-Path
Step "1/5 프로그램 (Node.js · Git)"
if (Works 'node' '--version') { Ok "Node.js $(node --version)" } else { Winget-Install 'OpenJS.NodeJS.LTS' 'Node.js' }
if (Works 'git' '--version') { Ok "$(git --version)" } else { Winget-Install 'Git.Git' 'Git' }
Refresh-Path
foreach ($c in @('node', 'git')) { if (-not (Works $c '--version')) { Warn "$c 를 아직 찾지 못했습니다(설치 직후면 PowerShell을 다시 열고 이 스크립트를 한 번 더 실행)."; $fail += $c } }

Step "2/5 Codex(GPT) · Claude 명령줄"
if (-not (Works 'codex' '--version')) { npm install -g @openai/codex 2>&1 | Out-Host; Refresh-Path }
if (Works 'codex' '--version') { Ok "codex $(codex --version)" } else { Warn "codex 설치 실패"; $fail += 'codex' }
if (-not (Works 'claude' '--version')) { npm install -g @anthropic-ai/claude-code 2>&1 | Out-Host; Refresh-Path }
if (Works 'claude' '--version') { Ok "claude $(claude --version)" } else { Warn "claude 명령줄 설치 실패"; $fail += 'claude' }

Step "3/5 5e-figure 플러그인"
$list = (claude plugin marketplace list 2>&1) -join "`n"
if ($list -match '5e-figure') { claude plugin marketplace update 5e-figure 2>&1 | Out-Host }
else { claude plugin marketplace add seungyeon980808-pixel/5e-figure 2>&1 | Out-Host }
$plugins = (claude plugin list 2>&1) -join "`n"
if ($plugins -match '5e-figure@5e-figure') { claude plugin update 5e-figure@5e-figure 2>&1 | Out-Host }
else { claude plugin install 5e-figure@5e-figure 2>&1 | Out-Host }
$plugins = (claude plugin list 2>&1) -join "`n"
if ($plugins -match '5e-figure@5e-figure') { Ok "5e-figure 설치됨" } else { Warn "플러그인 설치 실패"; $fail += 'plugin' }

Step "4/5 ChatGPT(Codex) 로그인"
$auth = Join-Path $HOME '.codex\auth.json'
if (Test-Path $auth) { Ok "이미 로그인됨" }
elseif ($SkipLogin) { Warn "로그인 건너뜀(-SkipLogin). 나중에 PowerShell에서 codex login" }
else { Write-Host "  브라우저가 열리면 ChatGPT 계정으로 로그인하세요."; codex login | Out-Host }

Step "5/5 설치 확인"
$root = Join-Path $HOME '.claude\plugins\marketplaces\5e-figure'
$fig = Join-Path $root 'figure.mjs'
if (Test-Path $fig) { node $fig doctor | Out-Host; $global:LASTEXITCODE = 0 } else { Warn "플러그인 폴더를 찾지 못했습니다: $root"; $fail += 'plugin-folder' }

Write-Host ""
if ($fail.Count -eq 0) {
  Write-Host "끝났습니다. Claude 앱을 완전히 껐다 켠 뒤 Code 탭에서 「5e-figure로 ○○ 그림 만들어 줘」라고 말하세요." -ForegroundColor Green
} else {
  Write-Host ("다 되지 않은 것: " + ($fail -join ', ') + " — PowerShell을 다시 열고 이 설치를 한 번 더 실행해 보세요.") -ForegroundColor Yellow
}
$global:LASTEXITCODE = 0   # 설치 확인의 「로그인 안 됨」 같은 안내가 설치 실패로 읽히지 않게
