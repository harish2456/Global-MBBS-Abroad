# GLOBAL MBBS ABROAD — Security Policy, Operations & Incident Response

> This file is excluded from public Vercel deployments via `.vercelignore`.

## 1. Current Architecture & Data Protection Posture
- **Frontend**: Static HTML/CSS/JS deployed over HTTPS on Vercel (`https://globalmbbsabroad.com`). No student personal information is stored in `localStorage`, `sessionStorage`, cookies, or frontend source code.
- **API**: Serverless endpoint `POST /api/counselling` (`api/counselling.js`) validates, sanitizes, rate-limits, and protects form submissions. It **never** reflects submitted student PII (name, phone, email, NEET data) in HTTP responses or security logs.
- **Database**: Currently no live database is connected to this repository, so zero student enquiry records are publicly exposed. Before connecting PostgreSQL/Supabase, apply `security/rls-policies.sql` so Row Level Security (RLS) denies all public reads, updates, and deletions by default.

## 2. Secrets & Environment Variable Policy
- Never commit `.env`, `.env.*`, API keys, database URLs, or private keys to Git (enforced by `.gitignore` and `.vercelignore`).
- Store all future integration secrets (SMTP/Resend API keys, database connection strings, webhook signing keys, Redis rate-limit tokens) exclusively in **Vercel Project Environment Variables** (encrypted at rest, scoped per environment).
- Rotate credentials immediately if accidental exposure is suspected.

## 3. Admin & Authentication Requirements (Before Enabling Any Admin Dashboard)
- Enforce MFA (TOTP / hardware key) for every admin account.
- Enforce strong password policy (minimum 14 characters, breached-password check, Argon2id/bcrypt hashing).
- Enforce server-side Role-Based Access Control (RBAC) on every admin route — never rely on client-side checks.
- Issue `HttpOnly`, `Secure`, `SameSite=Strict` session cookies with idle timeout (30 min) and absolute timeout (8 hr), rotating session IDs on login.
- Log all admin logins, failed attempts, exports, and record views to `security_audit_logs` without storing raw student PII.

## 4. Monitoring, Backup & Incident Response Plan
- **Monitoring**: Review Vercel Function Logs weekly for `security_event` entries (`csrf_blocked`, `rate_limited`, `spam_honeypot`, `injection_blocked`, `traversal_blocked`). Configure Vercel Log Drains / alerting for spikes in `403`, `429`, or `5xx` responses.
- **Dependency Hygiene**: Run `npm audit` monthly and before major releases; remove unused packages.
- **Backups & Recovery**:
  - Website code: Versioned on GitHub (`origin/main`) with immutable Vercel deployment history for 1-click rollback.
  - Future database: Enable automated daily encrypted backups with Point-in-Time Recovery (PITR) and quarterly restore drills.
- **Incident Response Steps**:
  1. **Contain**: Revoke compromised API keys/sessions, disable affected endpoint or roll back Vercel deployment.
  2. **Assess**: Inspect `security_audit_logs` and Vercel access logs to determine scope and affected records.
  3. **Remediate**: Patch root cause, rotate all secrets, add regression tests.
  4. **Notify & Review**: Follow applicable Indian DPDP Act / regulatory notification obligations if student personal data is ever affected, and document post-mortem lessons.
