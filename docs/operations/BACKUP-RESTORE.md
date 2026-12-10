# BrewBudget — Backup and Restore Runbook

**Status:** Prepared; first real backup and restore drill have not yet been performed.  
**Project:** BrewBudget (Supabase Free plan)  
**Purpose:** Keep a recoverable, encrypted copy of the database outside Supabase before using real financial data broadly.

## 1. Current backup posture

- The current Supabase project is on the Free plan. Free projects do **not** receive automatic daily database backups. Supabase recommends regular manual exports and off-site storage.
- A database dump is not a complete project backup. Supabase-managed `auth` and `storage` schemas, extension-owned schemas, Storage file contents, Auth settings, API keys, Edge Functions, and dashboard configuration are not captured by the standard `db dump`.
- The live database reports 14 applied migrations, while this repository currently contains only two migration SQL files. The schema dump is therefore the essential recovery artifact until the complete migration history is reconciled.
- BrewBudget encrypts Plaid access tokens at the application layer. The existing `PLAID_TOKEN_ENCRYPTION_KEY` must remain available and unchanged for restored ciphertext to be usable. Keep it in the password manager / Vercel secret store; never put it in the backup archive or Git.
- The project currently has no Storage buckets configured (re-check if that changes).

**Do not run restore commands against the live production project.** Restore drills must target a separate, disposable project and require owner approval for any paid resource.

## 2. Backup schedule and retention

Until a backup automation is configured:

- Make a manual backup **before every production schema migration or risky release**.
- Make a scheduled manual backup at least **weekly** while the project is on Free.
- Keep at least four weekly encrypted backup sets in an off-device location (for example, an encrypted external drive or a private encrypted cloud folder).
- Keep one additional copy in a second location. Do not store database dumps in this public Git repository, Vercel, or an unencrypted shared folder.
- Record the UTC backup timestamp, project reference, CLI version, file sizes, and SHA-256 hashes in a private backup log. Never record database passwords or API keys there.

## 3. Create a manual database backup

Run these steps on a trusted computer with Docker Desktop and the Supabase CLI installed. Use the CLI's current help output before running commands:

```bash
supabase --version
supabase db dump --help
```

Supabase CLI v3 targets the local database by default. For a remote backup, explicitly use `--remote` with the production database URL. Confirm the CLI prints the expected remote target before proceeding.

1. In Supabase Dashboard, open **Connect** and copy the production database connection string. Prefer the direct connection; use the session pooler if the network cannot reach the direct IPv6 endpoint.
2. Keep the connection string private. Do not paste it into ChatGPT, GitHub, issue comments, terminal screenshots, or chat. Avoid putting the literal password in shell history. Use a secure local secret manager or a temporary shell variable.
3. Create a timestamped folder outside the repository, with restrictive permissions:

```bash
umask 077
BACKUP_DIR="$HOME/BrewBudget-backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
```

4. Run the three exports from the Supabase backup guide, substituting your locally held database URL for `$DB_URL`:

```bash
supabase db dump --remote="$DB_URL" -f "$BACKUP_DIR/roles.sql" --role-only
supabase db dump --remote="$DB_URL" -f "$BACKUP_DIR/schema.sql"
supabase db dump --remote="$DB_URL" -f "$BACKUP_DIR/data.sql" --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
```

5. Also export the Supabase migration-history schema and rows so the restored project can retain its migration ledger:

```bash
supabase db dump --remote="$DB_URL" -f "$BACKUP_DIR/history_schema.sql" --schema supabase_migrations
supabase db dump --remote="$DB_URL" -f "$BACKUP_DIR/history_data.sql" --use-copy --data-only --schema supabase_migrations
```

6. Check that all five files exist and are non-empty. Record sizes and hashes:

```bash
ls -lh "$BACKUP_DIR"
shasum -a 256 "$BACKUP_DIR"/*.sql > "$BACKUP_DIR/SHA256SUMS.txt"
```

7. Encrypt the backup set before copying it off-device. Use an approved encryption tool such as age or GPG, protect the passphrase in a password manager, and verify the encrypted archive can be opened. Delete plaintext temporary exports securely after confirming the encrypted copy and hashes. Do not commit either plaintext or encrypted financial data to Git.

**Important:** Supabase's standard CLI dump excludes managed schemas including `auth` and `storage`, plus extension-owned schemas. It also does not include Storage file contents, Auth users/passwords, Auth provider configuration, API keys, Edge Functions, or Vercel environment variables. Treat these as separate recovery items, not as included in this database export.

## 4. Restore procedure — new project only

A restore is a disaster-recovery operation, not a routine test. Never restore over the production project to test the process.

1. Create a separate Supabase project only after the owner approves any cost. Use a compatible Postgres major version and region.
2. Configure required extensions and any required database webhooks on the destination.
3. Decrypt the backup into a private local directory. Verify hashes before using it.
4. Review the SQL files before execution. Confirm the destination connection string identifies the **new** project.
5. Supabase notes that a new project's default privileges can be broader than the source dump. Before restoring schema, apply the appropriate restrictive default privileges for `anon` and `authenticated` in the destination. Review the source project's privilege migrations and Supabase's current restore guide rather than blindly applying a generic privilege script.
6. Restore the role, schema, and data files in one transaction with stop-on-error:

```bash
psql --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$BACKUP_DIR/roles.sql" \
  --file "$BACKUP_DIR/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$BACKUP_DIR/data.sql" \
  --dbname "$NEW_DB_URL"
```

7. Restore migration-history files separately as documented by Supabase, if preserving the original migration ledger is required. Do not mark migrations as applied unless the corresponding schema is actually present.
8. Reconfigure items not present in the database dump:
   - Auth Site URL, redirect allowlist, providers, SMTP/email settings, and user-account recovery plan.
   - API keys and server environment variables in the destination deployment.
   - Plaid configuration and the **same existing** `PLAID_TOKEN_ENCRYPTION_KEY` from the approved secret manager. Do not rotate it during restore.
   - Edge Functions, Realtime publications/settings, Storage buckets and file contents (if later added), integrations, and project-level settings.
9. Validate the restored schema, RLS policies, grants/default privileges, indexes, migration history, and a small set of synthetic account/transaction records.
10. Verify that application authentication works and that encrypted Plaid credentials can be decrypted by the server using the preserved application key. Do not connect a real bank during the restore drill.
11. Keep the original production project untouched until the owner explicitly approves a cutover plan.

## 5. Recovery validation checklist

- [ ] Encrypted backup exists in two separate locations.
- [ ] SHA-256 checksums verify.
- [ ] Backup files are readable and non-empty.
- [ ] Restore completed into a separate project with no SQL errors.
- [ ] Schema and expected public tables exist.
- [ ] RLS is enabled and policies/grants match the production security model.
- [ ] Migration history reconciled; no missing migration files are assumed to exist.
- [ ] Auth configuration recreated and sign-in tested with a disposable test user.
- [ ] Plaid encryption key restored from the secret manager and decryption tested without exposing the key.
- [ ] Storage/Edge Functions/Realtime/project settings handled separately where applicable.
- [ ] Synthetic account and transaction flow tested.
- [ ] Restore date, duration, operator, and issues recorded in the private backup log.

## 6. Known issues to resolve before calling recovery production-ready

1. **Migration drift:** 14 migrations are applied in the live project, but only two SQL migration files are currently tracked in this repository. Reconcile and recover the missing migration definitions/history before relying on a fresh-project migration replay.
2. **Auth recovery:** Standard database dumps exclude Supabase's managed Auth schema. Document and test the account recovery / user recreation strategy separately.
3. **First drill outstanding:** This runbook is documentation only. No production data has been exported, encrypted, restored, or modified by adding this document.
4. **Backup automation outstanding:** Weekly manual backups still require an operator. Automating off-site encrypted exports requires an approved destination and credentials; do not put those credentials in GitHub Actions until configured securely.

## Official references

- [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supabase CLI `db dump` reference](https://supabase.com/docs/reference/cli/supabase-config)
- [Supabase Free Plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups)
