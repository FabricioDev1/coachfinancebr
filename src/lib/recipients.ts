import { foldName } from "./categories";
import type { FinanceTransaction } from "./finance-data";

/** Tamanho máximo do destinatário (igual à restrição do banco). */
export const RECIPIENT_MAX = 80;

/** Limpa o texto digitado: tira espaços extras; vazio vira null. */
export function normalizeRecipient(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/\s+/g, " ").trim().slice(0, RECIPIENT_MAX);
  return clean ? clean : null;
}

/** Busca parcial, sem diferenciar acento nem maiúsculas. Filtro vazio aceita tudo. */
export function matchesRecipient(recipient: string | null | undefined, filter: string): boolean {
  const wanted = foldName(filter.trim());
  if (!wanted) return true;
  return !!recipient && foldName(recipient).includes(wanted);
}

/** Lista de destinatários já usados (sem repetição por acento/caixa), em ordem alfabética. */
export function recipientNames(rows: Pick<FinanceTransaction, "recipient">[]): string[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    const name = normalizeRecipient(row.recipient);
    if (name && !seen.has(foldName(name))) seen.set(foldName(name), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
}

export type TotalsSummary = { expense: number; income: number; count: number };
export type RecipientTotal = TotalsSummary & { name: string };

const cents = (value: number) => Math.round(value * 100);

/** Soma despesas e receitas de uma lista (em centavos, para não acumular erro). */
export function summarizeTotals(rows: Pick<FinanceTransaction, "amount" | "transaction_type">[]): TotalsSummary {
  let expense = 0;
  let income = 0;
  for (const row of rows) {
    if (row.transaction_type === "income") income += cents(row.amount);
    else expense += cents(row.amount);
  }
  return { expense: expense / 100, income: income / 100, count: rows.length };
}

/** Totais agrupados por destinatário (lançamentos sem destinatário ficam de fora), maior despesa primeiro. */
export function totalsByRecipient(
  rows: Pick<FinanceTransaction, "amount" | "transaction_type" | "recipient">[],
): RecipientTotal[] {
  const groups = new Map<string, { name: string; rows: typeof rows }>();
  for (const row of rows) {
    const name = normalizeRecipient(row.recipient);
    if (!name) continue;
    const key = foldName(name);
    const group = groups.get(key) ?? { name, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ name, rows: items }) => ({ name, ...summarizeTotals(items) }))
    .sort((a, b) => b.expense - a.expense || b.income - a.income || a.name.localeCompare(b.name, "pt-BR"));
}
