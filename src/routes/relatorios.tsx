import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { AppShell } from "@/components/finance/app-shell";
import { ReceivablesReport } from "@/components/finance/receivables-report";
import { useFinance } from "@/components/finance/finance-provider";
import { TransactionDialog } from "@/components/finance/transaction-dialog";
import { categoryColor } from "@/lib/categories";
import { currentMonthKey, formatDateBR, monthLabel, monthShortLabel, todayISO } from "@/lib/dates";
import { sumMoney } from "@/lib/finance-calc";
import { ownShare, sumOwnShare } from "@/lib/splits";
import type { FinanceTransaction } from "@/lib/finance-data";
import {
  billsReport,
  change,
  commitmentsReport,
  dailyReport,
  historyReport,
  isOpenMonth,
  monthReport,
  type Bill,
} from "@/lib/reports";

const title = "Relatórios — Coach Finance BR";
const description =
  "Gastos do dia, da semana e do mês, contas a pagar e evolução, sem usar filtros.";

export const Route = createFileRoute("/relatorios")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReportsPage,
});

const tabs = [
  { key: "day", label: "Dia a dia" },
  { key: "month", label: "Mês" },
  { key: "bills", label: "A pagar" },
  { key: "receive", label: "A receber" },
  { key: "history", label: "Evolução" },
] as const;
type Tab = (typeof tabs)[number]["key"];

function ReportsPage() {
  const [tab, setTab] = useState<Tab>("day");
  const [open, setOpen] = useState(false);
  return (
    <AppShell onNew={() => setOpen(true)}>
      <TransactionDialog open={open} onOpenChange={setOpen} />
      <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Análises</p>
      <h1 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Relatórios</h1>
      <div
        role="group"
        aria-label="Escolher relatório"
        className="mt-5 grid grid-cols-5 gap-1 rounded-2xl border border-glass-border bg-glass p-1 sm:max-w-xl"
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-11 rounded-xl px-0.5 text-xs transition-colors sm:text-sm ${tab === t.key ? "bg-glass-strong font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        {tab === "day" && <DayReport />}
        {tab === "month" && <MonthReport />}
        {tab === "bills" && <BillsReport />}
        {tab === "receive" && <ReceivablesReport />}
        {tab === "history" && <HistoryReport />}
      </div>
    </AppShell>
  );
}

function DayReport() {
  const { transactions, incomes, balance, money } = useFinance();
  const today = todayISO();
  const r = useMemo(
    () => dailyReport(transactions, incomes, today, balance),
    [transactions, incomes, today, balance],
  );
  const highest = Math.max(...r.days.map((d) => d.total), 0.01);
  return (
    <>
      <Panel
        title="Quanto posso gastar por dia"
        note={`Até o fim de ${monthLabel(currentMonthKey())}`}
      >
        <Big>{money(r.perDay)}</Big>
        <p className="mt-2 text-sm text-muted-foreground">
          {r.canSpend > 0
            ? `Restam ${money(r.canSpend)} para ${r.daysLeft} ${r.daysLeft === 1 ? "dia" : "dias"}, já descontado tudo que falta pagar até lá.`
            : `Faltam ${money(Math.abs(r.canSpend))} para cobrir as contas até o fim do mês.`}
        </p>
      </Panel>
      <Panel title="Gastei hoje" note={formatDateBR(today)}>
        <Big>{money(sumOwnShare(r.today))}</Big>
        <Items items={r.today} empty="Nenhum gasto lançado hoje." />
      </Panel>
      <Panel title="Últimos 7 dias" note="Pela data da compra">
        <Big>{money(r.weekTotal)}</Big>
        <Compare
          current={r.weekTotal}
          previous={r.previousWeekTotal}
          label="nos 7 dias anteriores"
        />
        <ol className="mt-5 grid grid-cols-7 gap-1.5" aria-label="Gastos por dia">
          {r.days.map((d) => (
            <li
              key={d.date}
              className="min-w-0 text-center"
              title={`${formatDateBR(d.date)}: ${money(d.total)}`}
            >
              <div className="flex h-28 items-end justify-center border-b border-border">
                <div
                  className="w-6 max-w-full rounded-t bg-primary"
                  style={{ height: `${(d.total / highest) * 100}%` }}
                />
              </div>
              <span className="mt-1 block text-xs text-muted-foreground">
                {d.date === today ? "Hoje" : weekday(d.date)}
              </span>
              <span className="block text-[10px] tabular-nums sm:text-xs">
                {d.total > 0 ? money(d.total, { short: true }).replace("R$", "").trim() : "–"}
              </span>
            </li>
          ))}
        </ol>
        <Details label={`Ver os ${r.week.length} gastos`} show={r.week.length > 0}>
          <Items items={r.week} empty="" />
        </Details>
      </Panel>
      <Panel
        title="Ritmo do mês"
        note={`Compras de 01 a ${today.slice(8, 10)}, pela data da compra`}
      >
        <Big>{money(r.monthTotal)}</Big>
        <Compare
          current={r.monthTotal}
          previous={r.lastMonthTotal}
          label={`até ${formatDateBR(r.lastMonthDate).slice(0, 5)}`}
        />
        <p className="mt-3 text-sm text-muted-foreground">
          Média de <strong className="text-foreground">{money(r.averagePerDay)}</strong> por dia.
        </p>
        {r.monthItems.length > 0 && (
          <Details label="Ver os maiores gastos" show>
            <Items
              items={[...r.monthItems].sort((a, b) => ownShare(b) - ownShare(a)).slice(0, 10)}
              empty=""
            />
          </Details>
        )}
      </Panel>
    </>
  );
}

function MonthReport() {
  const { transactions, cards, categories, selectedMonth, money } = useFinance();
  const r = useMemo(
    () => monthReport(transactions, cards, selectedMonth),
    [transactions, cards, selectedMonth],
  );
  const share = (value: number) => (r.total > 0 ? (value / r.total) * 100 : 0);
  return (
    <>
      <Panel title={`Gastos de ${monthLabel(selectedMonth)}`} note="Tudo que vence no mês">
        <Big>{money(r.total)}</Big>
        <Compare current={r.total} previous={r.previousTotal} label="no mês anterior" />
        {isOpenMonth(selectedMonth, todayISO()) && (
          <p className="mt-2 text-xs text-muted-foreground">
            Mês em andamento: o total ainda pode subir.
          </p>
        )}
        {r.biggestRise && (
          <p className="mt-3 text-sm text-muted-foreground">
            O que mais aumentou foi{" "}
            <strong className="text-foreground">{r.biggestRise.name}</strong>: mais{" "}
            {money(r.biggestRise.value)}.
          </p>
        )}
      </Panel>
      <Panel title="Como paguei" note="Toque para ver os lançamentos">
        {r.methods.map((g) => (
          <Bar key={g.name} name={g.name} total={g.total} share={share(g.total)} items={g.items} />
        ))}
        {!r.methods.length && <Empty />}
      </Panel>
      <Panel title="Para onde foi o dinheiro" note="Por categoria, comparado ao mês anterior">
        {r.categories.map((c) => (
          <Bar
            key={c.name}
            name={c.name}
            total={c.total}
            share={share(c.total)}
            items={c.items}
            color={categoryColor(c.name, categories).bar}
            note={
              r.previousTotal === 0
                ? ""
                : c.previous === 0
                  ? "sem gasto no mês anterior"
                  : `${money(c.previous)} no mês anterior`
            }
          />
        ))}
        {!r.categories.length && <Empty />}
      </Panel>
      <Panel title="Onde mais gastei" note="Por destinatário ou, sem ele, pela descrição">
        {r.places.slice(0, 10).map((g) => (
          <Bar
            key={g.name}
            name={g.name}
            total={g.total}
            share={share(g.total)}
            items={g.items}
            note={g.items.length > 1 ? `${g.items.length} lançamentos` : ""}
          />
        ))}
        {!r.places.length && <Empty />}
      </Panel>
    </>
  );
}

function BillsReport() {
  const { transactions, cards, money } = useFinance();
  const today = todayISO();
  const bills = useMemo(
    () => billsReport(transactions, cards, today),
    [transactions, cards, today],
  );
  const month = today.slice(0, 7);
  const c = useMemo(() => commitmentsReport(transactions, month), [transactions, month]);
  const open = sumMoney(
    [...bills.overdue, ...bills.week, ...bills.month].map((b) => ({ amount: b.total })),
  );
  return (
    <>
      <Panel
        title="Contas a pagar"
        note="Atrasadas e próximos 30 dias, com as compras do cartão somadas na fatura"
      >
        <Big>{money(open)}</Big>
        <BillList label="Atrasadas" bills={bills.overdue} tone="text-danger" />
        <BillList label="Até 7 dias" bills={bills.week} tone="text-warning" />
        <BillList label="De 8 a 30 dias" bills={bills.month} tone="text-muted-foreground" />
        {!bills.overdue.length && !bills.week.length && !bills.month.length && (
          <Empty>Nenhuma conta em aberto.</Empty>
        )}
      </Panel>
      <div className="grid gap-4">
        <Panel title="Contas fixas" note={`Recorrentes que vencem em ${monthLabel(month)}`}>
          <Big>{money(c.recurringTotal)}</Big>
          <Items items={c.recurring} empty="Nenhuma conta recorrente neste mês." by="due" />
        </Panel>
        <Panel title="Parcelas em aberto" note="Quanto falta pagar e quando termina">
          <Big>{money(c.plansTotal)}</Big>
          <ul className="mt-3 divide-y divide-border">
            {c.plans.map((p) => (
              <Line
                key={p.key}
                name={p.name}
                detail={`${p.left === 1 ? "Falta 1 parcela" : `Faltam ${p.left} parcelas`} de ${money(p.amount)} · ${p.source} · termina em ${monthShortLabel(p.lastDate.slice(0, 7))}`}
                value={money(p.total)}
              />
            ))}
          </ul>
          {!c.plans.length && <Empty>Nenhuma compra parcelada em aberto.</Empty>}
        </Panel>
      </div>
    </>
  );
}

function HistoryReport() {
  const { transactions, incomes, selectedMonth, money } = useFinance();
  const months = useMemo(
    () => historyReport(transactions, incomes, selectedMonth, todayISO()),
    [transactions, incomes, selectedMonth],
  );
  const highest = Math.max(...months.flatMap((m) => [m.income, m.expenses]), 0.01);
  if (!months.length)
    return (
      <Panel title="Receitas e gastos">
        <Empty />
      </Panel>
    );
  return (
    <>
      <Panel
        title="Receitas e gastos"
        note={`Até ${monthLabel(selectedMonth)}, incluindo previstos`}
      >
        <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-accent" />
            Receitas
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-primary" />
            Gastos
          </span>
        </div>
        <ol className="mt-4 flex gap-2">
          {months.map((m) => (
            <li
              key={m.month}
              className="min-w-0 flex-1 text-center"
              title={`${monthLabel(m.month)}: receitas ${money(m.income)}, gastos ${money(m.expenses)}`}
            >
              <div className="flex h-40 items-end justify-center gap-0.5 border-b border-border">
                <div
                  className="w-5 rounded-t bg-accent"
                  style={{ height: `${(m.income / highest) * 100}%` }}
                />
                <div
                  className="w-5 rounded-t bg-primary"
                  style={{ height: `${(m.expenses / highest) * 100}%` }}
                />
              </div>
              <span className="mt-1 block text-xs text-muted-foreground">
                {monthShortLabel(m.month)}
              </span>
            </li>
          ))}
        </ol>
      </Panel>
      <Panel title="Quanto sobrou em cada mês" note="Receitas menos gastos">
        <ul className="mt-3 divide-y divide-border">
          {[...months].reverse().map((m) => (
            <Line
              key={m.month}
              name={monthLabel(m.month)}
              detail={`Receitas ${money(m.income)} · Gastos ${money(m.expenses)}`}
              value={money(m.left)}
              tone={m.left < 0 ? "text-danger" : "text-success"}
            />
          ))}
        </ul>
      </Panel>
    </>
  );
}

function weekday(date: string) {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short" })
    .format(new Date(`${date}T12:00:00`))
    .replace(".", "");
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="glass-panel min-w-0 rounded-[24px] p-4 sm:rounded-[28px] sm:p-5">
      <h2 className="font-display font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

function Big({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 break-words font-display text-3xl font-bold leading-none">{children}</p>
  );
}

function Empty({ children = "Nenhum lançamento neste período." }: { children?: ReactNode }) {
  return <p className="mt-4 text-sm text-muted-foreground">{children}</p>;
}

function Compare({
  current,
  previous,
  label,
}: {
  current: number;
  previous: number;
  label: string;
}) {
  const { money } = useFinance();
  const percent = change(current, previous);
  if (percent === null)
    return <p className="mt-2 text-sm text-muted-foreground">Sem gastos {label} para comparar.</p>;
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      <strong className={percent > 0 ? "text-danger" : "text-success"}>
        {percent === 0 ? "Igual" : `${Math.abs(percent)}% ${percent > 0 ? "a mais" : "a menos"}`}
      </strong>
      : foram {money(previous)} {label}.
    </p>
  );
}

function Details({ label, show, children }: { label: string; show: boolean; children: ReactNode }) {
  if (!show) return null;
  return (
    <details className="group mt-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm text-accent [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

function Bar({
  name,
  total,
  share,
  items,
  color = "bg-primary",
  note = "",
}: {
  name: string;
  total: number;
  share: number;
  items: FinanceTransaction[];
  color?: string;
  note?: string;
}) {
  const { money } = useFinance();
  return (
    <details className="group mt-3">
      <summary className="cursor-pointer list-none py-1 [&::-webkit-details-marker]:hidden">
        <span className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0 truncate font-medium">{name}</span>
          <span className="flex shrink-0 items-center gap-1 tabular-nums">
            {money(total)}
            <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </span>
        </span>
        <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-glass">
          <span className={`block h-full rounded-full ${color}`} style={{ width: `${share}%` }} />
        </span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {share > 0 && share < 1 ? "menos de 1" : Math.round(share)}% do total
          {note && ` · ${note}`}
        </span>
      </summary>
      <Items items={items} empty="" />
    </details>
  );
}

function BillList({ label, bills, tone }: { label: string; bills: Bill[]; tone: string }) {
  const { money } = useFinance();
  if (!bills.length) return null;
  return (
    <div className="mt-5">
      <h3 className={`flex justify-between gap-3 text-sm font-medium ${tone}`}>
        <span>{label}</span>
        <span className="tabular-nums">
          {money(sumMoney(bills.map((b) => ({ amount: b.total }))))}
        </span>
      </h3>
      <ul className="mt-1 divide-y divide-border">
        {bills.map((b) => (
          <Line
            key={b.key}
            name={b.name}
            detail={`Vence ${formatDateBR(b.dueDate)}${b.items.length > 1 ? ` · ${b.items.length} compras` : ""}`}
            value={money(b.total)}
          />
        ))}
      </ul>
    </div>
  );
}

function Items({
  items,
  empty,
  by = "issue",
}: {
  items: FinanceTransaction[];
  empty: string;
  by?: "issue" | "due";
}) {
  const { money } = useFinance();
  if (!items.length) return empty ? <Empty>{empty}</Empty> : null;
  return (
    <ul className="mt-2 divide-y divide-border">
      {items.map((t) => (
        <Line
          key={t.id}
          name={`${t.description}${t.installment_count > 1 ? ` ${t.installment_number}/${t.installment_count}` : ""}`}
          detail={`${by === "due" ? `Vence ${formatDateBR(t.due_date)}` : formatDateBR(t.issue_date)} · ${t.category} · ${t.payment_source}${by === "issue" && t.splits?.length ? ` · sua parte de ${money(t.amount)}` : ""}`}
          value={money(by === "issue" ? ownShare(t) : t.amount)}
        />
      ))}
    </ul>
  );
}

function Line({
  name,
  detail,
  value,
  tone = "",
}: {
  name: string;
  detail: string;
  value: string;
  tone?: string;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="min-w-0">
        <span className="block break-words font-medium">{name}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <strong className={`shrink-0 font-display tabular-nums ${tone}`}>{value}</strong>
    </li>
  );
}
