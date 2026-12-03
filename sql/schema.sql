-- schema.sql — the 3 tables this service needs.
-- Safe to run many times (IF NOT EXISTS).

-- 1) projects: one row per client website.
CREATE TABLE IF NOT EXISTS projects (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id         CHAR(36)     NOT NULL,            -- public UUID the website sends. NOT a secret.
  client_name        VARCHAR(100) NOT NULL,
  recipient_email    VARCHAR(254) NOT NULL,            -- who receives the email. Server-side only!
  allowed_origins    JSON         NOT NULL,            -- e.g. ["https://www.client.com"]
  logo_url           VARCHAR(500) NULL,
  theme_color        CHAR(7)      NOT NULL DEFAULT '#2563EB',
  email_subject      VARCHAR(150) NOT NULL DEFAULT 'New website enquiry',
  email_provider     ENUM('console','gmail_smtp','msg91') NULL,  -- NULL = use global default
  captcha_config_ref VARCHAR(64)  NOT NULL DEFAULT 'TURNSTILE_SECRET_DEFAULT', -- NAME of an env var, not the secret
  is_active          TINYINT(1)   NOT NULL DEFAULT 1,  -- 0 = project switched off instantly
  created_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_projects_project_id (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2) submission_tokens: short-lived, one-time permission slips.
--    We store only the SHA-256 HASH, so a database leak does not leak usable tokens.
CREATE TABLE IF NOT EXISTS submission_tokens (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64)     NOT NULL,
  project_id CHAR(36)     NOT NULL,
  origin     VARCHAR(255) NOT NULL,
  expires_at DATETIME     NOT NULL,
  used       TINYINT(1)   NOT NULL DEFAULT 0,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tokens_hash (token_hash),
  KEY idx_tokens_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3) email_logs: one row per send attempt. NO message contents stored (privacy).
CREATE TABLE IF NOT EXISTS email_logs (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  correlation_id      CHAR(36)    NOT NULL,            -- same id appears in the server console logs
  project_id          CHAR(36)    NOT NULL,
  provider            VARCHAR(20) NOT NULL,
  status              ENUM('sent','failed') NOT NULL,
  error_category      VARCHAR(40) NULL,                -- e.g. quota_cap, auth_failed, timeout
  provider_message_id VARCHAR(255) NULL,
  created_at          TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_logs_project (project_id, created_at),
  KEY idx_logs_provider_time (provider, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
