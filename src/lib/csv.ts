import type { FinanceCard, FinanceTransaction } from "./finance-data";
import { formatDateBR } from "./dates";

/**
 * Código único do lançamento na planilha, derivado do id interno. É a única chave usada para
 * reconhecer o lançamento na importação. O prefixo impede o Excel de converter o código em número.
 */
export function transactionCode(id: string) {
  return `LC-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

const escape = (value: string) =>
  /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export const methodLabels: Record<string, string> = {
  credit: "Cartão",
  debit: "Débito",
  pix: "Pix",
  cash: "Dinheiro",
};

export const csvHeaders = [
  "Código",
  "Descrição",
  "Valor",
  "Tipo",
  "Categoria",
  "Forma de pagamento",
  "Origem/Cartão",
  "Destinatário",
  "Emissão",
  "Vencimento",
  "Status",
  "Pago em",
  "Parcela",
];

export function toCSV(rows: FinanceTransaction[], cards: FinanceCard[]) {
  const lines = rows.map((t) => [
    transactionCode(t.id),
    t.description,
    t.amount.toFixed(2).replace(".", ","),
    t.transaction_type === "income" ? "Receita" : "Despesa",
    t.category,
    methodLabels[t.payment_method] ?? t.payment_method,
    cards.find((c) => c.id === t.card_id)?.name ?? t.payment_source,
    t.recipient ?? "",
    formatDateBR(t.issue_date),
    formatDateBR(t.due_date),
    t.status === "paid" ? (t.transaction_type === "income" ? "Recebido" : "Pago") : "Pendente",
    t.paid_on ? formatDateBR(t.paid_on) : "",
    t.installment_count > 1 ? `${t.installment_number}/${t.installment_count}` : "",
  ]);
  return "\uFEFF" + [csvHeaders, ...lines].map((r) => r.map(escape).join(";")).join("\r\n");
}

export function downloadFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
