# First administrator bootstrap

Each Snowy database has its own organization and first administrator. Run this one-off process once for every empty database. It starts the dedicated `BootstrapAdminApplication` with `WebApplicationType.NONE`; it does not start the regular application or expose HTTP endpoints.

## Required configuration

Use the usual backend database settings (`DB_URL`, `DB_USER`, `DB_PASSWORD`) from the local root `.env`. The regular backend also needs `JWT_SECRET`; bootstrap itself does not load the JWT/web security configuration, but keep the same local key configured for the following backend start. Also provide these process environment variables:

- `APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME` — organization name, up to 255 characters.
- `APP_BOOTSTRAP_ADMIN_EMAIL` — administrator email, up to 255 characters.
- `APP_BOOTSTRAP_ADMIN_PASSWORD` — password for the first ADMIN, at least 8 Unicode code points and at most 72 UTF-8 bytes. Whitespace-only passwords are rejected.
- `APP_BOOTSTRAP_ADMIN_FIRST_NAME` — first name, up to 100 characters.
- `APP_BOOTSTRAP_ADMIN_LAST_NAME` — last name, up to 100 characters.

Do not put the password in a command argument or committed file. Use a protected secret manager or enter it in a hidden terminal prompt. The password is neither trimmed nor normalized. leading/trailing spaces are part of the password. Bootstrap encodes it with the application's BCrypt `PasswordEncoder`.

Before running bootstrap, check that the ignored root `.env` contains a non-empty `JWT_SECRET`. If it already does, keep it unchanged. If it is missing or empty, run `openssl rand -base64 32` once and save the generated value as `JWT_SECRET=<generated-value>` in `.env`. Do not commit or share the generated value. The Git Bash command below loads this saved value and does not replace it; the regular backend must use the same value after bootstrap.

## Git Bash / IntelliJ terminal

Start PostgreSQL first (for example `docker compose up -d database` from the repository root). In Git Bash, from `backend/`, load the local settings and enter the bootstrap values into the current shell:

```bash
set -a
source ../.env
set +a
export APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME='Example municipality'
export APP_BOOTSTRAP_ADMIN_EMAIL='admin@example.invalid'
export APP_BOOTSTRAP_ADMIN_FIRST_NAME='Alex'
export APP_BOOTSTRAP_ADMIN_LAST_NAME='Lind'
read -rsp 'First ADMIN password: ' APP_BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export APP_BOOTSTRAP_ADMIN_PASSWORD
./mvnw -Dspring-boot.run.main-class=se.lernia.snowy.bootstrap.BootstrapAdminApplication \
  -Dspring-boot.run.arguments='--app.bootstrap-admin.enabled=true --bootstrap-admin' \
  spring-boot:run
unset APP_BOOTSTRAP_ADMIN_PASSWORD
```

Use a fresh secure password instead of the example email/name values. Do not put credentials in command-line arguments. To avoid command history containing organization or administrator details, use a protected local environment/secret manager where appropriate.

## PowerShell

From `backend/`, set `DB_URL`, `DB_USER` and `DB_PASSWORD` in the process environment using your local values, then set the administrator values. (The regular backend additionally needs its local `JWT_SECRET`.) Enter the password without echoing it:

```powershell
$env:APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME = 'Example municipality'
$env:APP_BOOTSTRAP_ADMIN_EMAIL = 'admin@example.invalid'
$env:APP_BOOTSTRAP_ADMIN_FIRST_NAME = 'Alex'
$env:APP_BOOTSTRAP_ADMIN_LAST_NAME = 'Lind'
$securePassword = Read-Host 'First ADMIN password' -AsSecureString
$env:APP_BOOTSTRAP_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password
.\mvnw.cmd "-Dspring-boot.run.main-class=se.lernia.snowy.bootstrap.BootstrapAdminApplication" "-Dspring-boot.run.arguments=--app.bootstrap-admin.enabled=true --bootstrap-admin" spring-boot:run
Remove-Item Env:APP_BOOTSTRAP_ADMIN_PASSWORD
```

## Safety and result

The runner is conditional on `app.bootstrap-admin.enabled=true` and also requires the explicit `--bootstrap-admin` option. Only the dedicated bootstrap application passes that option and it runs without a web server. The normal application entry point does not activate bootstrap.

Bootstrap validates all fields before writing, obtains a PostgreSQL transaction advisory lock, and checks that both `organizations` and `users` are empty. It creates the organization and enabled `ADMIN` in the same transaction. If any organization or user already exists, or another bootstrap has completed first, the process exits with a clear error and makes no changes. The transaction advisory lock is released automatically at commit/rollback.

The `ActiveAdminGuard` enforces the global active-ADMIN rule for role changes, activation changes and user soft deletion. Any future operation that disables or deletes organizations must acquire that same guard's advisory lock and check the global active-ADMIN count in the same transaction before applying the change.
