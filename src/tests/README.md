# Disposable local tests

Never point these fixtures at production. `environment.php` deliberately selects the loopback-only `medelife_test` database on port 3308 and a fixed, disposable encryption key. `seed.php` refuses a different database/host. The public web configuration blocks `/tests` and `/scripts`.

Prerequisites: PHP with mysqli/mysqlnd, OpenSSL, fileinfo, mbstring and GD; Node; MariaDB listening only on `127.0.0.1:3308`; an empty `medelife_test` database accessible to the local test root account. The supplied schema export is used for initial test setup. Keep this schema available locally while excluding it from public deployment.

```sh
npm ci
npx playwright install chromium
php tests/setup.php
php -S 127.0.0.1:8085 tests/router.php
```

In another terminal:

```sh
php tests/unit.php
php tests/migration.php
npm test
npm audit
```

On this Windows workspace, PHP requires the configured extension file:

```powershell
php -c "$env:TEMP\medelife-test-tools\php.ini" tests/setup.php
php -c "$env:TEMP\medelife-test-tools\php.ini" tests/unit.php
php -c "$env:TEMP\medelife-test-tools\php.ini" tests/migration.php
php -c "$env:TEMP\medelife-test-tools\php.ini" -S 127.0.0.1:8085 tests/router.php
```

Portable MariaDB is in `$env:TEMP\medelife-test-tools\mariadb-11.4.8-winx64`; its existing test data configuration is `$env:TEMP\medelife-test-tools\data\my.ini`. If the development services have stopped, start MariaDB with this config and loopback binding, then start PHP. Do not start a second instance against the same data directory. These temporary tools are not part of deployment.

Fixture emails are `patient_a@example.test`, `patient_b@example.test`, `doctor_a@example.test`, `doctor_pending@example.test`, `patient_private@example.test`, `pharmacy_a@example.test` and `admin_a@example.test`. All use the disposable password `Test-only-pass-2026!`. Patient A follows Doctor A and has an accepted appointment with document consent. Patient Private has a locked/private profile.

`setup.php` prepares schema/fixtures and resets disposable passwords, account statuses and request-limit counters. Rerun it before a full suite if previous runs hit login quotas. Most social fixtures persist; tests use identifiable test content and do not reset a real database. A failed run can leave fixture state requiring inspection.

The six Playwright tests cover Community UI, legacy stored-XSS handling, two-member messaging, dashboard navigation and server logout, API authorization/privacy, and uploads/moderation. They run sequentially. Screenshots and failure traces appear in `test-results/`; a later test invocation replaces that directory. Unit tests contain 21 checks. The migration test also verifies that repeated migration leaves encrypted references unchanged.

The expanded suite also includes `community-features.spec.cjs` (sidebar destinations, post/reply menus, requests and block recovery, locked replies, atomic profile saves, photos and notifications), `community-recovery.spec.cjs` (controlled service failures), and `dashboards-ui.spec.cjs` (controlled dashboard API contracts). Integration tests use `fixtures.cjs` to clear request quotas between independent tests through the CLI-only `reset-limits.php`. That script refuses any database other than loopback `medelife_test` on port 3308; quotas remain enforced inside each test and production rate limits are unchanged.

Set `MEDELIFE_TEST_PHP_INI` when PHP requires an explicit extension configuration; the fixtures pass it to their PHP subprocesses. `MEDELIFE_TEST_PHP` can select a PHP executable. Ensure `php.ini` loads `mysqli`, `openssl`, `fileinfo`, `mbstring`, and `gd`. Do not point the runner at production.

```powershell
$env:MEDELIFE_TEST_PHP_INI = "$env:TEMP\medelife-test-tools\php.ini"
php -c $env:MEDELIFE_TEST_PHP_INI tests/setup.php
php -c $env:MEDELIFE_TEST_PHP_INI -S 127.0.0.1:8085 tests/router.php
# In a separate terminal, set MEDELIFE_TEST_PHP_INI again and run npm test.
```
