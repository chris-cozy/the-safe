# The Safe

The Safe is a local-first personal finance tracker for accounts, transactions, transfers, budgets, recurring rules, tax markers, CSV import/export, and full local backups.

## Stack

- React + TypeScript + Vite
- Express local API
- SQLite database on the local filesystem
- Recharts for dashboard and trend charts
- Vitest for financial logic tests
- Docker and Docker Compose for repeatable local deployment

No cloud services, external financial APIs, telemetry, or analytics are required.

## Local Development

Install dependencies:

```bash
npm install
```

Run the API and Vite dev server:

```bash
npm run dev
```

Open:

```text
http://localhost:5173
```

The local API runs on `http://localhost:3001` in development. Local data is stored by default in:

```text
./data/the-safe.db
```

Override the data directory:

```bash
DATA_DIR=/path/to/local/data npm run dev:server
```

Override the exact SQLite file:

```bash
DATABASE_PATH=/path/to/local/data/the-safe.db npm run dev:server
```

## Docker

Build and run:

```bash
docker compose up --build
```

Open:

```text
http://localhost:3000
```

Docker stores app data in the named volume `safe-data`, mounted inside the container at:

```text
/app/data
```

The SQLite database defaults to:

```text
/app/data/the-safe.db
```

The container uses these environment variables:

- `PORT`: container HTTP port, default `3000`
- `DATA_DIR`: local app data directory inside the container, default `/app/data`
- `DATABASE_PATH`: SQLite database path, default `/app/data/the-safe.db`
- `APP_MODE`: app mode label shown by health checks, default `local`
- `SAFE_PORT`: host port used by Docker Compose, default `3000`

Change the host port:

```bash
SAFE_PORT=8080 docker compose up --build
```

Then open `http://localhost:8080`.

## Docker Operations

Stop the app:

```bash
docker compose down
```

View logs:

```bash
docker compose logs -f app
```

Rebuild:

```bash
docker compose up --build
```

Reset Docker data with warning:

```bash
docker compose down -v
```

That deletes the `safe-data` volume and permanently removes the local Docker data set unless you have a backup.

## Backup And Restore

In the app, open `Data & backups` and select `Backup & restore`.

- `Download Backup` exports the complete app state as JSON.
- Restore accepts a previously exported JSON backup and replaces the current local data file.
- Use `CSV import & export` to exchange transaction records. Use a JSON backup to preserve the complete ledger.

Make a backup before upgrading. On first launch, SQLite upgrades to schema version 8, which adds optional payees to recurring rules and saves monthly subscription dismissals. For upgrades from before version 7, each existing month's spending limits become a named budget assigned only to that month. Restoring an older JSON backup uses the same conversion. Upgrades from before version 6 also add an empty payee field to existing transactions. Use a separate copy of the original database if you switch back to an older build.

Back up the Docker volume manually:

```bash
docker run --rm -v the-safe_safe-data:/data -v "%cd%":/backup alpine tar czf /backup/the-safe-data-backup.tgz -C /data .
```

Restore the Docker volume manually:

```bash
docker compose down
docker volume create the-safe_safe-data
docker run --rm -v the-safe_safe-data:/data -v "%cd%":/backup alpine sh -c "cd /data && tar xzf /backup/the-safe-data-backup.tgz"
docker compose up
```

On macOS or Linux, replace `%cd%` with `$(pwd)`.

## Tests

Run financial logic tests:

```bash
npm test
```

Run type checks:

```bash
npm run typecheck
```

Build production assets:

```bash
npm run build
```

## Reusable budgets

In **Budgets**, select a month and choose **New budget**. Name the budget and add spending limits for categories or accounts. Save it for later, apply it to the selected month only, or make it the default starting that month.

**Change budget** lets you assign an existing budget. A default stays in effect up to the next default change. Monthly overrides take priority. Choose **Use default** to remove an override and return to the default in effect for that month.

**Manage budgets** lists saved budgets and assignments. Editing a budget changes the limits for all months using it, including earlier ones. To change just one month, duplicate the budget and assign the copy to that month. You can delete a budget once it has no assignments.

## Subscription recommendations

Set the **Category** of expenses and monthly expense rules to **Subscriptions** or **Subscription**. The separate Tags field is optional and does not affect recommendations. Open **Recurring** or select the recommendation count in **Overview → Monthly Subscriptions**. The review always uses the last completed calendar month, even when browsing another month on Overview.

- **Add** opens an editable monthly rule with the latest subscription charge's payee, amount, account, category, tags, notes and billing date.
- **Update** changes the amount on a matching monthly rule. Split allocations and conflicting subscription prices are left for manual review.
- **Possible removal** appears when a monthly rule in the subscription category was due last month, is still scheduled this month and has no matching expense. Check that all charges have been imported before choosing **Disable** or **Delete**.

An explicit rule link takes priority. Otherwise, The Safe matches the account and payee, using the rule name and transaction notes when payee links are missing. A matching expense in any category prevents a removal suggestion. **Dismiss** and **Keep** hide a recommendation for that review month. No action changes recorded transactions or cancels a service with its provider.

In **Recurring rules**, **Disable** stops projections and keeps the rule available to **Enable** later. **Delete** removes an active or disabled rule from the list and projections after confirmation. The app retains the deleted rule and its version history in full backups to preserve links to past transactions.

## Implemented Workflows

- Create, edit, and archive accounts
- Store normalized finance records in SQLite with foreign keys, check constraints, indexes, and migrations
- Track calculated account balances and total net worth
- Add, edit, delete, duplicate, search, and filter transactions
- Review entries one at a time and choose 10, 50, or 100 rows per page. Charts use all matching entries.
- Assign payees to expenses and refunds individually, by page, or across all matches. Preview description changes before optionally removing a matching payee prefix.
- Add, rename, search, and merge payees in Settings
- Use Add entry on Transactions to record income, expenses, refunds, adjustments, investment contributions, and transfers. The last entry's date is prefilled. Search for an existing income source or create one when saving income.
- Preview and save split deposits with fixed amounts or percentages across accounts
- Track income source, deposit group metadata, source totals by date range, and all-time source totals
- Keep transfers out of income, spending, and savings-rate calculations
- Categorize and tag transactions
- Manage categories and tags, including category merge
- Set default budgets and monthly overrides, and compare limits with actual spending
- Create recurring rules with fixed or percentage account allocations
- Preserve recurring rule version snapshots when future rule amounts or allocations change
- See active monthly expense rules, billing dates, and the combined total in Monthly Subscriptions
- Compare monthly spending by category and account in Trends, edit monthly notes, and select a month for Spending by Category
- See monthly balance changes across all accounts, including archived accounts. Internal transfers cancel in Total Change. Overview uses only active accounts for net worth.
- Reconcile accounts by month
- View dashboard cards, trend insights, net worth charts, cash flow charts, spending charts, and tax summaries
- Export transactions to CSV, including payee, income source and deposit group metadata
- Import CSV files with column mapping for payees and income sources, preview, and duplicate detection
- Export and restore complete JSON backups
- Run locally through Docker Compose with persistent data volume

## Known Limitations

- CSV import handles common bank files, but unusual date formats or separate debit/credit columns may need manual column selection or future mapper presets.
- Password protection and local encryption are represented as settings placeholders; encryption is not implemented yet.
- Recurring rules and Monthly Subscriptions are projections. Record actual transactions manually or import them from CSV.
