CREATE DATABASE IF NOT EXISTS doctrack CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE doctrack;

-- The PHP API creates missing tables automatically on first request.
-- For existing accounts and records, import doctrack (8).sql instead.
-- A new administrator account is created only when INITIAL_ADMIN_PASSWORD is configured.
