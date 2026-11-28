# Backups, restore drill and uptime check (NFR-8)

## What is built

| Part | Where | State |
|---|---|---|
| Nightly encrypted backup | `.github/workflows/backup.yml` | Written, not run yet. Does nothing until `BACKUP_ENABLED` is `true`. |
| Weekly restore drill | `.github/workflows/restore-drill.yml` | Written, not run yet. Same switch. |
| Health check | `supabase/functions/health` | Unit tests pass (`node --test supabase/functions/health/handler.test.ts`). Not deployed. |

**Do not rely on the backups until the restore drill has passed at least once.** The first drill may fail:
a Supabase database has its own schemas and extensions, and the drill is the first real test of them.

## What only the Owner can do

These steps need your accounts, so I have not done them.

1. **Choose the off-site target (decision D6).** Recommended: Cloudflare R2, because it is S3-compatible and
   sits in the same Cloudflare account as the hosting. Check the current free allowance on Cloudflare's
   pricing page before relying on ₱0.
2. **Create the bucket and its rules.** In R2, create a bucket (for example `sjpt-backups`) and add a lifecycle
   rule that deletes objects after 30 days (the retention in `docs/deployment.md`). Create an API token that
   can read and write only that bucket.
3. **Create the encryption key pair on your own computer.**
   ```powershell
   age-keygen -o backup-key.txt
   ```
   The line starting with `age1` is the public key. The file also holds the private key. Store the whole file
   in your password manager and delete the local copy. The private key is needed to restore a backup.
4. **Add the GitHub secrets** (Settings → Secrets and variables → Actions → Secrets):

   | Secret | What it is |
   |---|---|
   | `BACKUP_DATABASE_URL` | Supabase session-pooler connection string (from the database password in your password manager) |
   | `BACKUP_AGE_RECIPIENT` | The public key (`age1...`) from step 3 |
   | `BACKUP_AGE_IDENTITY` | The private key from step 3 (used only by the drill) |
   | `BACKUP_ACCESS_KEY_ID` and `BACKUP_SECRET_ACCESS_KEY` | The R2 token from step 2 |

   Add these as repository variables (Variables tab):

   | Variable | Value |
   |---|---|
   | `BACKUP_BUCKET` | The bucket name, for example `sjpt-backups` |
   | `BACKUP_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
   | `BACKUP_ENABLED` | `true` (turns both workflows on) |

   The private key is stored as a GitHub secret, so anyone who can change this repository's secrets can read it.
   Keep the repository's admin access limited to you and the team.
5. **Run the first backup by hand:** Actions → Backup → Run workflow. Check that a `.pgdump.age` file appears in the bucket.
6. **Run the drill by hand:** Actions → Restore drill → Run workflow. It must pass before the backups are relied on.
   If it fails, the log in the Actions tab shows which step failed. Fix that step before changing anything else.
7. **Uptime monitor (free).** Create a free account on an uptime service (for example UptimeRobot), then add an
   HTTP monitor for:
   `https://<project-ref>.supabase.co/functions/v1/health`
   with a check every 5 minutes. The health function must be deployed first (next section).

## Deploying the health check

The function reads the database through the public catalog, so it returns 503 until the `public_catalog`
view exists in the database (DEF-04, `supabase/drafts/public_catalog_view.sql`).

```powershell
supabase functions deploy health --project-ref <project-ref>
```

`supabase/config.toml` already sets `verify_jwt = false` for it, so the uptime monitor can call it without a sign-in.

## Not built yet

- **A backup record for the dashboard.** The plan is a table of backup runs, so the dashboard can warn when the
  last success is more than 26 hours old. Until that exists, check the Actions tab.
- **Restore checks beyond row counts.** The drill prints row counts only; it does not compare them with the live database.
