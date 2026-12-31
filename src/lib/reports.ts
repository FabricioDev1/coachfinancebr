/**
 * Relatórios prontos do dia a dia. Funções puras; os totais do mês usam as mesmas regras da Visão geral.
 * Gastos somam só a parte do usuário nos lançamentos divididos; contas a pagar usam o valor cheio.
 */
import { foldName } from "./categories";
import { addDaysISO, addMonthsISO, daysInMonth, monthRange, shiftMonthKey } from "./dates";
import { spendable } from "./balance";
import { monthSummary, sumMoney } from "./finance-calc";
import { sumOwnShare } from "./splits";
import type { FinanceCard, FinanceIncome, FinanceTransaction } from "./finance-data";

type Tx = FinanceTransaction;
const isExpense = (t: Tx) => t.transaction_type === "expense";
const round = (value: number) => Math.round(value * 100) / 100;
const newestFirst = (a: Tx, b: Tx) => b.issue_date.localeCompare(a.issue_date);

/** Gastos pela data da compra (não pelo vencimento da fatura), do mais recente ao mais antigo. */
export function boughtBetween(transactions: Tx[], from: string, to: string) {
  return transactions
    .filter((t) => isExpense(t) && t.issue_date >= from && t.issue_date <= to)
    .sort(newestFirst);
}

export function dailyReport(
  transactions: Tx[],
  incomes: FinanceIncome[],
  today: string,
  balance: number | null = null,
) {
  const month = today.slice(0, 7);
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const day = Number(today.slice(8, 10));
  const week = boughtBetween(transactions, addDaysISO(today, -6), today);
  const monthItems = boughtBetween(transactions, `${month}-01`, today);
  // dia 31 comparado com um mês de 30 dias usa o último dia daquele mês
  const samePoint = addMonthsISO(today, -1);
  const lastMonth = boughtBetween(transactions, `${samePoint.slice(0, 7)}-01`, samePoint);
  const daysLeft = daysInMonth(year, monthNumber) - day + 1;
  const canSpend =
    balance === null
      ? monthSummary(incomes, transactions, month, today).canSpend
      : spendable(balance, transactions, incomes, month);
  return {
    today: week.filter((t) => t.issue_date === today),
    week,
    weekTotal: sumOwnShare(week),
    previousWeekTotal: sumOwnShare(
      boughtBetween(transactions, addDaysISO(today, -13), addDaysISO(today, -7)),
    ),
    days: Array.from({ length: 7 }, (_, i) => {
      const date = addDaysISO(today, i - 6);
      return { date, total: sumOwnShare(week.filter((t) => t.issue_date === date)) };
    }),
    monthItems,
    monthTotal: sumOwnShare(monthItems),
    lastMonthTotal: sumOwnShare(lastMonth),
    lastMonthDate: samePoint,
    averagePerDay: round(sumOwnShare(monthItems) / day),
    canSpend,
    daysLeft,
    // arredonda para baixo: seguir a sugestão nunca estoura o saldo
    perDay: canSpend > 0 ? Math.floor((canSpend * 100) / daysLeft + 1e-6) / 100 : 0,
  };
}

export type Group = { name: string; total: number; items: Tx[] };

function groupBy(items: Tx[], nameOf: (t: Tx) => string): Group[] {
  const groups = new Map<string, { name: string; items: Tx[] }>();
  for (const item of items) {
    const name = nameOf(item);
    const key = foldName(name);
    const group = groups.get(key) ?? { name, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: g.items.sort(newestFirst), total: sumOwnShare(g.items) }))
    .filter((g) => g.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
}

const methodNames: Record<string, string> = { debit: "Débito", pix: "Pix", cash: "Dinheiro" };

/** Tudo que vence no mês: bate com "Total de gastos" da Visão geral. */
export function monthReport(transactions: Tx[], cards: FinanceCard[], month: string) {
  const dueIn = (key: string) =>
    transactions.filter((t) => isExpense(t) && t.due_date.startsWith(key));
  const items = dueIn(month);
  const previous = dueIn(shiftMonthKey(month, -1));
  const before = new Map(
    groupBy(previous, (t) => t.category).map((g) => [foldName(g.name), g.total] as const),
  );
  const categories = groupBy(items, (t) => t.category).map((g) => ({
    ...g,
    previous: before.get(foldName(g.name)) ?? 0,
  }));
  const rise = categories
    .map((c) => ({ name: c.name, value: round(c.total - c.previous) }))
    .sort((a, b) => b.value - a.value)[0];
  return {
    total: sumOwnShare(items),
    previousTotal: sumOwnShare(previous),
    categories,
    /** Categoria que mais aumentou; só existe quando há mês anterior para comparar. */
    biggestRise: previous.length > 0 && rise && rise.value > 0 ? rise : null,
    places: groupBy(items, (t) => t.recipient ?? t.description),
    methods: groupBy(items, (t) =>
      t.payment_method === "credit"
        ? `Cartão ${cards.find((c) => c.id === t.card_id)?.name ?? t.payment_source}`
        : (methodNames[t.payment_method] ?? t.payment_method),
    ),
  };
}

export type Bill = { key: string; name: string; dueDate: string; total: number; items: Tx[] };

/** Contas em aberto. As compras do cartão viram uma única conta: a fatura. */
export function billsReport(transactions: Tx[], cards: FinanceCard[], today: string) {
  const bills = new Map<string, Bill>();
  for (const t of transactions) {
    if (!isExpense(t) || t.status === "paid") continue;
    const card = cards.find((c) => c.id === t.card_id);
    const key = card ? `${card.id}|${t.due_date}` : t.id;
    const bill = bills.get(key) ?? {
      key,
      name: card ? `Fatura ${card.name}` : t.description,
      dueDate: t.due_date,
      total: 0,
      items: [],
    };
    bill.items.push(t);
    bills.set(key, bill);
  }
  const all = [...bills.values()]
    .map((b) => ({ ...b, items: b.items.sort(newestFirst), total: sumMoney(b.items) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.total - a.total);
  const between = (from: string, to: string) =>
    all.filter((b) => b.dueDate >= from && b.dueDate <= to);
  return {
    overdue: all.filter((b) => b.dueDate < today),
    week: between(today, addDaysISO(today, 7)),
    month: between(addDaysISO(today, 8), addDaysISO(today, 30)),
  };
}

export type InstallmentPlan = {
  key: string;
  name: string;
  source: string;
  amount: number;
  left: number;
  total: number;
  lastDate: string;
};

/** O que já está comprometido: contas recorrentes do mês e compras parceladas em aberto. */
export function commitmentsReport(transactions: Tx[], month: string) {
  const expenses = transactions.filter(isExpense);
  const recurring = expenses
    .filter((t) => t.recurrence !== "none" && t.due_date.startsWith(month))
    .sort((a, b) => b.amount - a.amount);
  const groups = new Map<string, Tx[]>();
  for (const t of expenses) {
    if (t.installment_count < 2 || t.status === "paid") continue;
    const key = t.parent_id ?? t.id;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const plans: InstallmentPlan[] = [];
  for (const [key, items] of groups) {
    items.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const first = items[0];
    if (!first) continue;
    plans.push({
      key,
      name: first.description,
      source: first.payment_source,
      amount: first.amount,
      left: items.length,
      total: sumMoney(items),
      lastDate: items.at(-1)?.due_date ?? first.due_date,
    });
  }
  plans.sort((a, b) => a.lastDate.localeCompare(b.lastDate));
  return {
    recurring,
    recurringTotal: sumMoney(recurring),
    plans,
    plansTotal: sumMoney(plans.map((p) => ({ amount: p.total }))),
  };
}

/** Receitas e gastos dos meses até o selecionado. Meses anteriores ao primeiro registro ficam de fora. */
export function historyReport(
  transactions: Tx[],
  incomes: FinanceIncome[],
  month: string,
  today: string,
  count = 6,
) {
  const months = Array.from({ length: count }, (_, i) => {
    const key = shiftMonthKey(month, i - count + 1);
    const s = monthSummary(incomes, transactions, key, today);
    const income = round(s.receivedIncome + s.expectedIncome);
    return { month: key, income, expenses: s.expenses, left: round(income - s.expenses) };
  });
  const start = months.findIndex((m) => m.income > 0 || m.expenses > 0);
  return start < 0 ? [] : months.slice(start);
}

/** Variação em %; null quando não há base de comparação. */
export function change(current: number, previous: number) {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

export const isOpenMonth = (month: string, today: string) => monthRange(month).end >= today;
