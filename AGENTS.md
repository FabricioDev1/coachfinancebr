<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Reload financial state on authentication events only when the user identity changes; same-user focus events must not unmount unsaved forms.

- Centralize local calendar arithmetic, invoice due dates, cent-based installments, and financial totals in pure lib modules; screens share these rules to prevent divergent balances.
- FinanceProvider owns selected month and value visibility, and uses its loaded identity for mutations; same-user auth events preserve unsaved forms.
- Extend indefinite series on authenticated load using canonical series dates and a database uniqueness constraint; duplicate loads cannot duplicate installments.
- Keep protected account pages under the client-only _authenticated layout and protect account deletion with requireSupabaseAuth; import the admin client only inside its handler.
- Delete finance rows atomically through an auth deletion lifecycle trigger rather than new foreign keys to the managed auth schema; existing account data remains compatible.
- Keep generated integration files, route tree, and Vite configuration unchanged, and use existing dependencies for this revision.

- Store per-user categories separately while transactions retain category names; database triggers cascade renames and enforce references, and the transfer RPC moves all series atomically.
- Seed default categories only when the user has no category set; later loads preserve intentional deletions and backfill missing legacy names.
- Assistant AI parsing runs only in an authenticated server fn that validates drafts via src/lib/assistant-drafts.ts and never writes; saving goes through FinanceProvider.addTransaction so finance rules stay single-sourced.
- New accounts start pending in public.user_access (trigger on auth.users); finance RLS and the assistant quota require public.is_approved(), the admin (public.app_admins) approves at /acessos via set_user_access, and AccessGate shows the waiting screen and the one-time 'acesso liberado' notice.
- OFX statements are parsed and reconciled only in the browser (src/lib/ofx.ts, src/lib/reconcile.ts); files are never uploaded or stored. Results are recomputed from current rows, so re-importing a file cannot duplicate entries, and card invoice payments are never offered as expenses.
- Report figures live in pure functions in src/lib/reports.ts: day/week views use the purchase date (issue_date), month views use due_date and must match monthSummary.
- Real balance = latest balance_snapshots row plus what was paid/received after it (src/lib/balance.ts). transactions.paid_on is the real payment day; paid_on defaults and settled_at are stamped by database triggers, mirrored by stampPayment/stampReceipt for the demo. The app must keep loading when that migration is absent (balanceReady=false).
- Spreadsheet import (src/lib/csv-import.ts) matches rows only by the Código column (transactionCode in src/lib/csv.ts, derived from the row id), never by description or date; blank code creates, removed lines never delete. FinanceProvider.saveImport writes everything in one upsert and must send paid_on explicitly, because the insert trigger runs before the conflict is resolved.
- Split expenses keep the full amount in transactions.amount and the other people's parts in transactions.splits (jsonb, src/lib/splits.ts). Spending totals use ownShare; invoices, limits, bills and overdue use the full amount; money returned raises the balance but is never income. The app must keep loading when that column is absent (splitsReady=false).
- The app has a single dark theme: colors live only as tokens in src/styles.css (root color-scheme: dark), text on bg-primary is dark navy, and small text must keep 4.5:1 contrast on glass panels. The logo is src/components/brand-mark.tsx; public/ icons are exports of public/favicon.svg, and their ?v= must be bumped when they change.
