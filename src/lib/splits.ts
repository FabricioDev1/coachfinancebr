/**
 * Lançamentos divididos: a parte de cada pessoa que o usuário pagou e precisa cobrar.
 * O valor do lançamento continua sendo o total pago; o gasto do usuário é só a parte dele (ownShare).
 */
import { foldName } from "./categories";
import { formatDateBR, monthRange } from "./dates";
import type { FinanceTransaction, Split } from "./finance-data";

export const PERSON_MAX = 60;
export const MAX_PEOPLE = 10;

type Tx = FinanceTransaction;
const cents = (value: number) => Math.round(value * 100);

/** Lê o que veio do banco sem confiar no formato; nada válido vira null. */
export function readSplits(value: unknown): Split[] | null {
  if (!Array.isArray(value)) return null;
  const splits = value.flatMap((item): Split[] => {
    if (!item || typeof item !== "object") return [];
    const s = item as Partial<Record<keyof Split, unknown>>;
    const amount = Number(s.amount);
    if (typeof s.person !== "string" || !s.person || !Number.isFinite(amount) || amount <= 0)
      return [];
    return [
      {
        person: s.person,
        amount,
        received_on: typeof s.received_on === "string" ? s.received_on : null,
        received_at: typeof s.received_at === "string" ? s.received_at : null,
      },
    ];
  });
  return splits.length ? splits : null;
}

const splitsOf = (t: Pick<Tx, "splits" | "transaction_type">) =>
  t.transaction_type === "expense" ? (t.splits ?? []) : [];

export function othersShare(t: Pick<Tx, "splits" | "transaction_type">) {
  return splitsOf(t).reduce((sum, s) => sum + cents(s.amount), 0) / 100;
}

/** Quanto do lançamento é gasto do próprio usuário. */
export function ownShare(t: Pick<Tx, "amount" | "splits" | "transaction_type">) {
  return Math.max(0, cents(t.amount) - cents(othersShare(t))) / 100;
}

export const sumOwnShare = (rows: Tx[]) =>
  rows.reduce((sum, t) => sum + cents(ownShare(t)), 0) / 100;

/** O que as outras pessoas já devolveram. */
export const sumReceived = (rows: Tx[]) =>
  rows
    .flatMap(splitsOf)
    .filter((s) => s.received_on)
    .reduce((sum, s) => sum + cents(s.amount), 0) / 100;

export const hasReceived = (t: Pick<Tx, "splits" | "transaction_type">) =>
  splitsOf(t).some((s) => s.received_on);

/** Parte de cada um em partes iguais; os centavos que sobram ficam com o usuário. */
export const equalPart = (total: number, people: number) =>
  Math.floor(cents(total) / (people + 1)) / 100;

const clearReceipt = (s: Split): Split => ({ ...s, received_on: null, received_at: null });

/**
 * Distribui a divisão do valor total entre as parcelas. Cada parcela fecha com o seu valor, e a soma
 * das parcelas de cada pessoa fecha com a parte combinada.
 */
export function allocateSplits(
  splits: Split[] | null | undefined,
  amounts: number[],
): (Split[] | null)[] {
  if (!splits?.length) return amounts.map(() => null);
  const totals = amounts.map(cents);
  let open = totals.reduce((sum, a) => sum + a, 0);
  const people = splits.map((s) => cents(s.amount));
  const left = [...people, open - people.reduce((sum, p) => sum + p, 0)];
  if (left.at(-1)! < 0) throw new Error("A divisão passa do valor do lançamento.");
  return totals.map((amount) => {
    const exact = left.map((l) => (open > 0 ? (l * amount) / open : 0));
    const parts = exact.map((v) => Math.floor(v + 1e-9));
    let missing = amount - parts.reduce((sum, p) => sum + p, 0);
    const order = exact
      .map((v, i) => ({ i, rest: v - parts[i]! }))
      .sort((a, b) => b.rest - a.rest || a.i - b.i);
    for (const { i } of order) {
      if (missing <= 0) break;
      if (parts[i]! < left[i]!) {
        parts[i]!++;
        missing--;
      }
    }
    parts.forEach((p, i) => (left[i]! -= p));
    open -= amount;
    const row = splits
      .map((s, i) => ({ ...clearReceipt(s), amount: parts[i]! / 100 }))
      .filter((s) => s.amount > 0);
    return row.length ? row : null;
  });
}

/** Mesma proporção em outro valor (próximos meses da série). */
export function scaleSplits(splits: Split[] | null | undefined, from: number, to: number) {
  if (!splits?.length) return null;
  if (cents(from) === cents(to)) return splits.map(clearReceipt);
  const scaled = splits
    .map((s) => ({
      ...clearReceipt(s),
      amount: Math.floor((cents(s.amount) * cents(to)) / cents(from) + 1e-9) / 100,
    }))
    .filter((s) => s.amount > 0);
  return scaled.length ? scaled : null;
}

/** Marca ou desmarca o recebimento de uma pessoa no lançamento. */
export function markReceived(
  splits: Split[] | null | undefined,
  person: string,
  date: string | null,
  now: string,
) {
  return (splits ?? []).map((s) =>
    foldName(s.person) === foldName(person)
      ? { ...s, received_on: date, received_at: date ? now : null }
      : s,
  );
}

/** Impede que outra edição (planilha, extrato) deixe a divisão maior que o lançamento. */
export function splitProblem(t: Pick<Tx, "amount" | "splits" | "transaction_type">) {
  if (!t.splits?.length) return "";
  if (t.transaction_type !== "expense") return "Um lançamento dividido precisa ser despesa.";
  return cents(othersShare(t)) > cents(t.amount)
    ? "O valor ficou menor que a parte das outras pessoas. Ajuste a divisão no lançamento."
    : "";
}

/** Pessoas com quem o usuário já dividiu, em ordem alfabética. */
export function splitPeople(transactions: Tx[]) {
  const names = new Map<string, string>();
  for (const s of transactions.flatMap((t) => t.splits ?? []))
    if (!names.has(foldName(s.person))) names.set(foldName(s.person), s.person);
  return [...names.values()].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
}

export type Receivable = {
  key: string;
  transaction: Tx;
  person: string;
  amount: number;
  dueDate: string;
  receivedOn: string | null;
};
export type Debtor = {
  name: string;
  total: number;
  /** Atrasado + deste mês: o que já dá para cobrar. */
  now: number;
  overdue: Receivable[];
  month: Receivable[];
  future: Receivable[];
};

const total = (items: Receivable[]) => items.reduce((sum, i) => sum + cents(i.amount), 0) / 100;

/** Quem deve, quanto e quando. O prazo é o vencimento do lançamento (no cartão, o da fatura). */
export function receivablesReport(transactions: Tx[], today: string) {
  const { end } = monthRange(today.slice(0, 7));
  const items = transactions.flatMap((t) =>
    splitsOf(t).map((s): Receivable => ({
      key: `${t.id}|${foldName(s.person)}`,
      transaction: t,
      person: s.person,
      amount: s.amount,
      dueDate: t.due_date,
      receivedOn: s.received_on,
    })),
  );
  const open = items
    .filter((i) => !i.receivedOn)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);
  const groups = new Map<string, Receivable[]>();
  for (const item of open) {
    const key = foldName(item.person);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const people: Debtor[] = [...groups.values()]
    .map((list) => {
      const overdue = list.filter((i) => i.dueDate < today);
      const month = list.filter((i) => i.dueDate >= today && i.dueDate <= end);
      return {
        name: list[0]!.person,
        total: total(list),
        now: total([...overdue, ...month]),
        overdue,
        month,
        future: list.filter((i) => i.dueDate > end),
      };
    })
    .sort((a, b) => b.now - a.now || b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
  return {
    people,
    total: total(open),
    overdue: total(open.filter((i) => i.dueDate < today)),
    month: total(open.filter((i) => i.dueDate >= today && i.dueDate <= end)),
    future: total(open.filter((i) => i.dueDate > end)),
    received: items
      .filter((i) => i.receivedOn)
      .sort((a, b) => b.receivedOn!.localeCompare(a.receivedOn!)),
  };
}

export const installmentLabel = (t: Tx) =>
  t.installment_count > 1 ? ` ${t.installment_number}/${t.installment_count}` : "";

const seriesId = (t: Tx) => t.parent_id ?? t.id;

/** Atrasado, mês e futuro. Do que se repete todo mês entra só a próxima cobrança, não o ano inteiro. */
function chargeable(debtor: Debtor) {
  const next = new Set(debtor.month.map((i) => seriesId(i.transaction)));
  const future = debtor.future.filter(({ transaction: t }) => {
    if (t.recurrence === "none") return true;
    if (next.has(seriesId(t))) return false;
    next.add(seriesId(t));
    return true;
  });
  return [...debtor.overdue, ...debtor.month, ...future];
}

/** Texto pronto para enviar: uma linha por compra, com valor, parcelas e vencimento, e o total. */
export function chargeMessage(debtor: Debtor, format: (value: number) => string) {
  const items = chargeable(debtor);
  const overdue = new Set(debtor.overdue);
  const purchases = new Map<string, Receivable[]>();
  for (const item of items) {
    const key = seriesId(item.transaction);
    purchases.set(key, [...(purchases.get(key) ?? []), item]);
  }
  const lines = [...purchases.values()].map((list) => {
    const first = list[0]!;
    const t = first.transaction;
    const late = overdue.has(first);
    const repeats = t.recurrence !== "none";
    const date = formatDateBR(first.dueDate);
    if (list.length === 1) {
      const label = t.installment_count > 1 ? `parcela${installmentLabel(t)} de ` : "";
      const when = late ? "venceu" : repeats ? "próxima" : "vence";
      return `• ${t.description}: ${label}${format(first.amount)}${repeats && !late ? " por mês" : ""} (${when} em ${date})`;
    }
    const next = list.find((i) => !overdue.has(i));
    const when = [
      late && `atraso desde ${date}`,
      next && `próxima em ${formatDateBR(next.dueDate)}`,
    ].filter(Boolean);
    const count = repeats
      ? `${list.length} meses`
      : `faltam ${list.length} de ${t.installment_count} parcelas`;
    const each = list.every((i) => cents(i.amount) === cents(first.amount))
      ? ` de ${format(first.amount)}`
      : "";
    return `• ${t.description}: ${count}${each} = ${format(total(list))} (${when.join(", ")})`;
  });
  return `Oi, ${debtor.name}! Segue a sua parte das despesas que dividimos:\n\n${lines.join("\n")}\n\n*Total: ${format(total(items))}*`;
}
