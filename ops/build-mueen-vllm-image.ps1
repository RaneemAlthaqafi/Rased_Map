[CmdletBinding()]
param(
    [string]$Image = "raneemalan/rased-vllm-qwen:staging",

    [string]$VllmImage = "vllm/vllm-openai@sha256:d623253f2ba246378421c9642e20885e65257f38418ff26d48c81aea1702521b",

    [string]$Model = "Qwen/Qwen3-32B-AWQ",

    [string]$Revision = "",

    [string]$ModelDir = "Qwen3-32B-AWQ",

    [switch]$Push,

    [switch]$NoCache
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$dockerfile = Join-Path $repoRoot "ops\Dockerfile.vllm-qwen"

function Resolve-HuggingFaceRevision([string]$ModelId) {
    $apiUrl = "https://huggingface.co/api/models/$ModelId"
    Write-Host "Resolving Hugging Face snapshot revision for $ModelId"
    $modelInfo = Invoke-RestMethod -Uri $apiUrl -Method Get -TimeoutSec 30
    if (-not $modelInfo.sha) {
        throw "Could not resolve a Hugging Face SHA for $ModelId"
    }
    return [string]$modelInfo.sha
}

if (-not (Test-Path -LiteralPath $dockerfile)) {
    throw "Dockerfile not found: $dockerfile"
}

if ([string]::IsNullOrWhiteSpace($Revision)) {
    $Revision = Resolve-HuggingFaceRevision $Model
}

Write-Host "Building Mu'een v2 vLLM image"
Write-Host "  image:        $Image"
Write-Host "  base:         $VllmImage"
Write-Host "  model:        $Model"
Write-Host "  revision:     $Revision"
Write-Host "  model dir:    $ModelDir"

$buildArgs = @(
    "build",
    "-f", $dockerfile,
    "--build-arg", "VLLM_IMAGE=$VllmImage",
    "--build-arg", "QWEN_MODEL=$Model",
    "--build-arg", "QWEN_REVISION=$Revision",
    "--build-arg", "QWEN_MODEL_DIR=$ModelDir",
    "-t", $Image
)

if ($NoCache) {
    $buildArgs += "--no-cache"
}

$buildArgs += $repoRoot

docker @buildArgs
if ($LASTEXITCODE -ne 0) {
    throw "docker build failed with exit code $LASTEXITCODE"
}

if ($Push) {
    docker push $Image
    if ($LASTEXITCODE -ne 0) {
        throw "docker push failed with exit code $LASTEXITCODE"
    }
}

Write-Host ""
Write-Host "Use these staging env values on C:\Rased:"
Write-Host "QMO_VLLM_IMAGE=$Image"
Write-Host "QMO_LLM_MODEL=$Model"
Write-Host "QMO_LLM_MODEL_REVISION=$Revision"
Write-Host "QMO_VLLM_MODEL_PATH=/models/$ModelDir"
Write-Host "QMO_VLLM_SERVED_MODEL_NAME=$Model"
Write-Host "QMO_LLM_BASE_URL=http://staging-vllm:8000/v1"
Write-Host "QMO_LLM_ENABLED=true"
