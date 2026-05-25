param(
  [string]$ImageTar = ".\rased-images-latest.tar"
)

$ErrorActionPreference = "Stop"

docker load -i $ImageTar
docker compose -f .\docker-compose.images.yml up -d

Write-Host "Rasid is running:"
Write-Host "  Dashboard: http://localhost:8080/rased"
Write-Host "  Admin:     http://localhost:8080/admin"
Write-Host "  API:       http://localhost:3001/api/health"
