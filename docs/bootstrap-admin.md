# First administrator bootstrap

Each Snowy database needs its own first organization and active ADMIN. Choose one initialization method per database.

- **Automatic** runs during normal web application startup when explicitly enabled. Use it when only the application server can reach PostgreSQL.
- **Manual** runs the dedicated `BootstrapAdminApplication` with `WebApplicationType.NONE` from a machine with database access. It exposes no HTTP endpoints and requires the explicit command shown below.

## Required configuration

Both modes use the backend database settings (`DB_URL`, `DB_USER`, `DB_PASSWORD`). Normal startup also requires the usual backend configuration, including separate `JWT_SECRET` and `LOGIN_RATE_LIMIT_SECRET` values. The manual process runs without web security or login rate limiting.

The first variable controls automatic startup. Both modes use the remaining five values to create the account.

- `APP_BOOTSTRAP_ADMIN_ON_STARTUP` — maps to `app.bootstrap-admin.on-startup`. Only `true` enables automatic bootstrap. Defaults to `false`.
- `APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME` — organization name, up to 255 characters.
- `APP_BOOTSTRAP_ADMIN_EMAIL` — administrator email, up to 255 characters.
- `APP_BOOTSTRAP_ADMIN_PASSWORD` — password for the first ADMIN, at least 8 Unicode code points and at most 72 UTF-8 bytes. Whitespace-only passwords are rejected.
- `APP_BOOTSTRAP_ADMIN_FIRST_NAME` — first name, up to 100 characters.
- `APP_BOOTSTRAP_ADMIN_LAST_NAME` — last name, up to 100 characters.

Never hard-code, commit or log the password. Keep it out of command arguments, shell history and deployment output. Use a protected secret manager or a hidden terminal prompt. Bootstrap preserves leading and trailing spaces, applies no normalization and stores only the BCrypt hash.
Avoid passwords containing Spring placeholder syntax (`${...}`). Spring's property resolution may substitute these expressions before the password is hashed, causing the stored password hash to correspond to a different password than the one supplied. The password passed to BCrypt must match the intended password exactly. Until literal password binding is supported, choose a bootstrap password without placeholder expressions.

## Automatic bootstrap with Docker Compose

1. Prepare the backend's normal deployment settings and verify the target database before enabling bootstrap. The repository's Compose file sets `backend.environment.DB_URL` to `jdbc:postgresql://database:5432/${DB_NAME}`. Setting a host `DB_URL` alone does not override this value. For a separate internal PostgreSQL server, use a deployment Compose configuration that sets the backend's JDBC URL to that server, supplies its database credentials and removes the dependency on the bundled database service. Keep the database private.
2. Set `APP_BOOTSTRAP_ADMIN_ON_STARTUP=true` and inject all five account values into the Compose process through protected deployment variables. The repository's Compose file forwards all six to the backend. Keep shell tracing disabled and avoid printing the environment or rendered Compose configuration. Restrict Docker access to trusted operators.
3. From the project root, run `docker compose up -d --build backend` with the selected deployment configuration. Use the same Compose files and project name for subsequent commands. Normal startup runs Flyway before the bootstrap runner. No manual flags are needed.
4. Verify that the backend is ready and sign in with the new ADMIN over HTTPS. The repository's Compose configuration exposes the backend over HTTP on `127.0.0.1:8080` and does not provide TLS termination. Before production verification, configure a deployment-provided HTTPS reverse proxy with a valid TLS certificate that forwards requests to the backend. Confirm the organization and role. A successful startup alone can also mean that initialization was skipped.
5. Set `APP_BOOTSTRAP_ADMIN_ON_STARTUP=false`, remove all five account values from the deployment configuration and process environment, then run `docker compose up -d --force-recreate backend`. A restart alone retains the old container environment. Keep the regular database credentials and backend secrets in place. Verify that the same account still works.

### Startup outcomes

| State | Automatic behavior |
|---|---|
| Disabled or flag absent | No bootstrap runner. No account settings required. |
| Both tables empty | Validate all five values and the password policy. Create one organization and one enabled ADMIN. Missing or invalid values, including an invalid password, abort startup without creating either record. Correct the protected settings before restarting. |
| Both tables populated | Skip creation before validating credentials. Startup continues even if the account settings have been removed. |
| Only one table populated | Log a warning without account details and continue without writing. Investigate the existing data before taking corrective action. |

Neither mode overwrites organizations, accounts or password hashes. Disabling bootstrap after verification prevents accidental initialization if a future deployment points to an empty database.

## Manual bootstrap

Before running bootstrap, check that the ignored root `.env` contains a non-empty `JWT_SECRET`. If it already does, keep it unchanged. If it is missing or empty, run `openssl rand -base64 32` once and save the generated value as `JWT_SECRET=<generated-value>` in `.env`. Do not commit or share the generated value. The Git Bash command below loads this saved value and does not replace it; the regular backend must use the same value after bootstrap.

### Git Bash / IntelliJ terminal

Start PostgreSQL first (for example `docker compose up -d database` from the repository root). In Git Bash, from `backend/`, load the local settings and enter the bootstrap values into the current shell:

```bash
set -a
source ../.env
set +a
export APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME='Example municipality'
export APP_BOOTSTRAP_ADMIN_EMAIL='admin@example.invalid'
export APP_BOOTSTRAP_ADMIN_FIRST_NAME='Alex'
export APP_BOOTSTRAP_ADMIN_LAST_NAME='Lind'
IFS= read -rsp 'First ADMIN password: ' APP_BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export APP_BOOTSTRAP_ADMIN_PASSWORD
./mvnw -Dspring-boot.run.main-class=se.lernia.snowy.bootstrap.BootstrapAdminApplication \
  -Dspring-boot.run.arguments='--app.bootstrap-admin.enabled=true --bootstrap-admin' \
  spring-boot:run
unset APP_BOOTSTRAP_ADMIN_PASSWORD
```

Use a fresh secure password instead of the example email/name values. Do not put credentials in command-line arguments. To avoid command history containing organization or administrator details, use a protected local environment/secret manager where appropriate.

### PowerShell

From `backend/`, set `DB_URL`, `DB_USER` and `DB_PASSWORD` in the process environment using your local values, then set the administrator values. Enter the password without echoing it:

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

The manual runner requires both `app.bootstrap-admin.enabled=true` and `--bootstrap-admin`. It validates the account settings before acquiring the lock. The automatic runner is excluded from this non-web application, even if the startup flag is set.

Both modes acquire the same PostgreSQL transaction advisory lock before checking that `organizations` and `users` are both empty. Concurrent attempts wait for the lock and check again after acquiring it. If data already exists, the manual command exits with an error and automatic startup skips creation. The organization and enabled ADMIN are saved in one transaction. A failed user insert rolls back organization creation. Commit or rollback releases the lock.

The `ActiveAdminGuard` enforces the global active-ADMIN rule for role changes, activation changes and user soft deletion. Any future operation that disables or deletes organizations must acquire that same guard's advisory lock and check the global active-ADMIN count in the same transaction before applying the change.
