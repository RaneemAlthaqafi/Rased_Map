# Rased staging v0.2 frontend

The v0.2 frontend is isolated from the existing production and staging
frontends. It uses its own image, container name, port, and Docker Compose
service.

```powershell
cd C:\Rased
docker compose -f .\docker-compose.yml pull staging-v02-frontend
docker compose -f .\docker-compose.yml up -d --no-deps --force-recreate staging-v02-frontend
```

Service details:

- Service: `staging-v02-frontend`
- Container: `rased-staging-v02-frontend`
- Image: `raneemalan/rased-frontend:stagingv0.2`
- Port: `18090:3000`
- Test URL: `http://<host>:18090/`
- Backend: existing `staging-backend` on the external `staging-internal` network

Verify:

```powershell
docker ps --filter "name=rased-staging-v02-frontend"
```

Do not run `docker compose down`, do not pass `-v`, and do not recreate the
existing production or older staging containers for this update.
