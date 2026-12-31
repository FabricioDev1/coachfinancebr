/**
 * Saldo real: parte do último saldo informado pelo usuário e aplica só o que foi pago ou recebido
 * depois dele. O histórico de lançamentos nunca é alterado por um ajuste.
 */
import { monthRange } from "./dates";
import { sumMoney } from "./finance-calc";
import type { FinanceIncome, FinanceTransaction } from "./finance-data";

export type BalanceSnapshot = {
  id: string;
  amount: number;
  /** O que o app calculava no momento do ajuste; null no primeiro. */
  calculated: number | null;
  balance_date: string;
  created_at: string;
};

export function latestSnapshot(snapshots: BalanceSnapshot[]) {
  return snapshots.reduce<BalanceSnapshot | null>(
    (last, s) => (!last || Date.parse(s.created_at) > Date.parse(last.created_at) ? s : last),
    null,
  );
}

/**
 * Dias posteriores ao ajuste sempre contam. No próprio dia, conta só o que foi marcado como pago
 * depois do ajuste: o que já estava pago fazia parte do saldo informado.
 */
function isAfter(snapshot: BalanceSnapshot, date: string, settledAt: string | null | undefined) {
  if (date !== snapshot.balance_date) return date > snapshot.balance_date;
  return !!settledAt && Date.parse(settledAt) > Date.parse(snapshot.created_at);
}

/** null enquanto o usuário não informar um saldo. Reserva de emergência fica de fora, como no resto do app. */
export function currentBalance(
  snapshots: BalanceSnapshot[],
  transactions: FinanceTransaction[],
  incomes: FinanceIncome[],
): number | null {
  const snapshot = latestSnapshot(snapshots);
  if (!snapshot) return null;
  const settled = transactions.filter(
    (t) => t.status === "paid" && isAfter(snapshot, t.paid_on ?? t.due_date, t.settled_at),
  );
  const received = incomes.filter(
    (i) =>
      !i.is_reserve &&
      i.status === "received" &&
      isAfter(snapshot, (i.received_date ?? i.reference_month).slice(0, 10), i.settled_at),
  );
  // o que outras pessoas devolveram de lançamentos divididos volta ao saldo, sem virar receita
  const returned = transactions
    .filter((t) => t.transaction_type === "expense")
    .flatMap((t) => t.splits ?? [])
    .filter((s) => s.received_on && isAfter(snapshot, s.received_on, s.received_at));
  const cents =
    Math.round(snapshot.amount * 100) +
    Math.round(sumMoney(received) * 100) +
    Math.round(sumMoney(returned) * 100) +
    Math.round(sumMoney(settled.filter((t) => t.transaction_type === "income")) * 100) -
    Math.round(sumMoney(settled.filter((t) => t.transaction_type === "expense")) * 100);
  return cents / 100;
}

/** Quanto sobra até o fim do mês: saldo + receitas previstas do mês − tudo em aberto, inclusive atrasados. */
export function spendable(
  balance: number,
  transactions: FinanceTransaction[],
  incomes: FinanceIncome[],
  month: string,
) {
  const { end } = monthRange(month);
  const open = transactions.filter((t) => t.status === "pending");
  const expected =
    sumMoney(
      incomes.filter(
        (i) => !i.is_reserve && i.status === "expected" && i.reference_month.startsWith(month),
      ),
    ) +
    sumMoney(open.filter((t) => t.transaction_type === "income" && t.due_date.startsWith(month)));
  const due = sumMoney(open.filter((t) => t.transaction_type === "expense" && t.due_date <= end));
  return Math.round((balance + expected - due) * 100) / 100;
}

/** Aceita "1.234,56", "1234,56", "1234.56" e valores negativos (cheque especial). */
export function parseBalance(text: string): number | null {
  const clean = text.replace(/R\$|\s/g, "");
  if (!/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(clean) && !/^-?\d+\.\d{1,2}$/.test(clean))
    return null;
  const plain = /^-?\d+\.\d{1,2}$/.test(clean)
    ? clean
    : clean.replaceAll(".", "").replace(",", ".");
  const value = Number(plain);
  return Math.abs(value) < 1e10 ? value : null;
}

/** Repete no aparelho a regra do banco (gatilho stamp_transaction_payment); usada no modo demonstração. */
export function stampPayment(
  next: FinanceTransaction,
  previous: FinanceTransaction | undefined,
  today: string,
  now: string,
): FinanceTransaction {
  if (next.status !== "paid") return { ...next, paid_on: null, settled_at: null };
  if (previous?.status === "paid")
    return {
      ...next,
      paid_on: next.paid_on ?? previous.paid_on ?? null,
      settled_at: previous.settled_at ?? null,
    };
  const fallback = previous || next.due_date > today ? today : next.due_date;
  return { ...next, paid_on: next.paid_on ?? fallback, settled_at: now };
}

export function stampReceipt(
  next: FinanceIncome,
  previous: FinanceIncome | undefined,
  now: string,
): FinanceIncome {
  if (next.status !== "received") return { ...next, settled_at: null };
  return {
    ...next,
    settled_at: previous?.status === "received" ? (previous.settled_at ?? null) : now,
  };
}
