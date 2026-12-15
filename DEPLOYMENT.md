# Deploying DocTrack with PHP and MySQL

DocTrack's sign-in page calls `api.php` on the same host. It cannot run on static-only hosting such as GitHub Pages; use a web host that runs PHP and provides MySQL/MariaDB.

1. Create a MySQL database and database user in your hosting control panel. Grant that user access to the database.
2. Import `doctrack (8).sql` into that database using the host's database import tool. This restores the existing accounts and records.
3. Copy `config.local.example.php` to `config.local.php` and enter the database host, port, database name, database user, and password. Alternatively, set the corresponding `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS` environment variables in the hosting control panel. The local config file is excluded from Git.
4. Upload the PHP files and website assets to the PHP site's document root. Confirm that PHP has the PDO MySQL extension enabled and that HTTPS is active.
5. Open the website and sign in using an existing account's username and password. Password hashes in the SQL export cannot be used as passwords.

For a brand-new database instead of an import, set `INITIAL_ADMIN_PASSWORD` before the first request to create the initial `gilbert` administrator. Do not use a public or reused password. Remove that setting after the account is created and change the password after signing in.

The application connects directly to the configured database and does not create it at runtime, so the database must already exist before opening the site.
