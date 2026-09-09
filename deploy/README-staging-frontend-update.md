# Update the shared Staging frontend

For the Windows deployment in `C:\Rased` with `docker-compose.yml` and the
existing `rased-staging-frontend` container. This updater changes only that
frontend. Backend/database releases still require the full deployment procedure.

The script ships inside the frontend image at
`/app/public/operations/update-staging-frontend.ps1`. Extract it once from the
tested image with `docker cp` using a temporary, stopped container. No GitHub
access is required on the deployment device. Keep it as `C:\Rased\Update-Staging.ps1`.

Then run in PowerShell:

```powershell
cd C:\Rased
.\Update-Staging.ps1 -Commit <tested-12-character-sha>
```

The updater checks the running Compose project, pulls the immutable frontend
image, saves the previous image and deployment configuration, and writes the
image-only `staging-frontend-image.json` override. It updates only
`staging-frontend` with `--no-deps --pull never`. There is no forced recreation
when the image/configuration is already current, no database backup for these
frontend-only releases, and no edge restart. The updater checks the public
Staging build endpoint every two seconds until the exact commit responds (up to
120 seconds), instead of sleeping for a fixed period after each command.

Use this updater for subsequent frontend updates so the persisted image override
is included. Running plain Compose without the override may select the older
image from the original Compose configuration. Image download duration depends
on the network and cached Docker layers; the updater does not eliminate it.

Rollback: use `previous-image.txt` from the printed backup folder as the image
in `staging-frontend-image.json`, then run the same Compose project/file pair with
that override and `up -d --no-deps --pull never staging-frontend`. This does not
restore or modify database data.
