/**
 * Importação da planilha de lançamentos (o mesmo CSV da exportação). O lançamento é reconhecido
 * somente pelo Código; descrição e datas podem se repetir e podem ser alteradas. Funções puras:
 * nada é salvo aqui, só se calcula o que mudaria.
 */
import { parseBalance } from "./balance";
import { invoiceDueDate } from "./card-invoice";
import { categoriesFor, foldName } from "./categories";
import { methodLabels, transactionCode } from "./csv";
import { daysInMonth, formatDateBR } from "./dates";
import type { FinanceCard, FinanceCategory, FinanceTransaction } from "./finance-data";
import { decodeOfx } from "./ofx";
import { normalizeRecipient } from "./recipients";
import { splitProblem } from "./splits";
import type { NewTransaction } from "./transaction-series";

export const CSV_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 1000;

export type FieldChange = { label: string; from: string; to: string; money?: boolean };
export type ImportUpdate = {
  key: string;
  line: number;
  before: FinanceTransaction;
  after: FinanceTransaction;
  changes: FieldChange[];
};
export type ImportCreate = {
  key: string;
  line: number;
  value: NewTransaction;
  /** Já existe um lançamento igual: provável arquivo importado duas vezes. */
  duplicate: boolean;
};
export type ImportProblem = { line: number; title: string; message: string };
export type ImportPlan = {
  updates: ImportUpdate[];
  creates: ImportCreate[];
  problems: ImportProblem[];
  unchanged: number;
};
export type ImportContext = {
  transactions: FinanceTransaction[];
  cards: FinanceCard[];
  categories: FinanceCategory[];
  /** false enquanto o banco não tem a data de pagamento; a coluna "Pago em" é ignorada. */
  paidOnReady: boolean;
};

const columns = {
  codigo: "code",
  descricao: "description",
  valor: "amount",
  tipo: "type",
  categoria: "category",
  "forma de pagamento": "method",
  "origem/cartao": "source",
  destinatario: "recipient",
  emissao: "issue",
  vencimento: "due",
  status: "status",
  "pago em": "paidOn",
  parcela: "installment",
} as const;
type Column = (typeof columns)[keyof typeof columns];
export type SheetRow = { line: number; cells: Partial<Record<Column, string>> };

/** Lê o arquivo salvo pelo Excel (UTF-8 ou Windows-1252). */
export function decodeCsv(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    throw new Error("Este é um arquivo do Excel (.xlsx). Salve como CSV e tente de novo.");
  return decodeOfx(bytes);
}

function splitCells(text: string, separator: string) {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    rows.push({ line: start, cells: [...cells, cell] });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\n") line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      cells.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRow();
      start = line;
    } else cell += char;
  }
  if (quoted) throw new Error("O arquivo tem aspas sem fechamento. Exporte e edite novamente.");
  if (cell || cells.length) endRow();
  return rows.filter((r) => r.cells.some((c) => c.trim()));
}

const headerKey = (value: string) => foldName(value.replace(/\s+/g, " ").trim());

/** O Excel em português usa ";"; Google Planilhas e Numbers usam ",". */
export function parseSheet(input: string): SheetRow[] {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (const separator of [";", ",", "\t"]) {
    const firstLine = text.split("\n", 1)[0] ?? "";
    if (!firstLine.includes(separator)) continue;
    const [header, ...rows] = splitCells(text, separator);
    const names = (header?.cells ?? []).map(
      (h) => (columns as Record<string, Column | undefined>)[headerKey(h)],
    );
    if (!names.includes("description")) continue;
    if (!names.includes("code"))
      throw new Error(
        "A planilha não tem a coluna Código. Exporte o CSV novamente e edite esse arquivo novo.",
      );
    if (new Set(names.filter(Boolean)).size !== names.filter(Boolean).length)
      throw new Error("A planilha tem colunas repetidas.");
    return rows.map(({ line, cells }) => {
      const row: SheetRow = { line, cells: {} };
      names.forEach((name, i) => {
        if (name) row.cells[name] = (cells[i] ?? "").trim();
      });
      return row;
    });
  }
  throw new Error("Não reconheci as colunas. Use o arquivo gerado em “Exportar CSV”.");
}

export function parseSheetDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(value);
  const parts = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3], br[2], br[1]] : null;
  if (!parts) return null;
  const [y = 0, month = 0, day = 0] = parts.map(Number);
  const year = y < 100 ? 2000 + y : y;
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month))
    return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const types: Record<string, string> = { despesa: "expense", receita: "income" };
const statuses: Record<string, string> = {
  pago: "paid",
  recebido: "paid",
  pendente: "pending",
  vencido: "pending",
};
const methods: Record<string, string> = {
  cartao: "credit",
  "cartao de credito": "credit",
  credito: "credit",
  debito: "debit",
  "cartao de debito": "debit",
  pix: "pix",
  dinheiro: "cash",
};
const typeLabel = (type: string) => (type === "income" ? "Receita" : "Despesa");
const statusLabel = (t: FinanceTransaction) =>
  t.status !== "paid" ? "Pendente" : t.transaction_type === "income" ? "Recebido" : "Pago";

function lookup(value: string, options: Record<string, string>, label: string) {
  const found = options[headerKey(value)];
  if (!found) throw new Error(value ? `${label} inválido: “${value}”.` : `${label} está vazio.`);
  return found;
}
function readDate(value: string, label: string) {
  const date = parseSheetDate(value);
  if (!date)
    throw new Error(
      value ? `${label}: data inválida “${value}”. Use dd/mm/aaaa.` : `${label} está vazio.`,
    );
  return date;
}

/** Aplica as células sobre a base. Coluna ausente mantém o valor atual. */
function applyCells(
  cells: SheetRow["cells"],
  base: FinanceTransaction,
  isNew: boolean,
  context: ImportContext,
): FinanceTransaction {
  const next = { ...base };
  if (cells.description !== undefined && cells.description !== base.description.trim()) {
    if (!cells.description || cells.description.length > 120)
      throw new Error("A descrição deve ter de 1 a 120 caracteres.");
    next.description = cells.description;
  }
  if (cells.amount !== undefined) {
    const amount = parseBalance(cells.amount);
    if (amount === null || amount <= 0)
      throw new Error(`Valor inválido: “${cells.amount}”. Use um valor maior que zero.`);
    next.amount = amount;
  }
  if (cells.type !== undefined) next.transaction_type = lookup(cells.type, types, "Tipo");
  if (cells.category !== undefined && foldName(cells.category) !== foldName(base.category)) {
    const found = context.categories.find((c) => foldName(c.name) === foldName(cells.category!));
    if (!found)
      throw new Error(
        cells.category
          ? `A categoria “${cells.category}” não existe. Cadastre em Categorias.`
          : "Categoria está vazia.",
      );
    next.category = found.name;
  }
  if (isNew || next.category !== base.category || next.transaction_type !== base.transaction_type) {
    const kind = next.transaction_type === "income" ? "income" : "expense";
    if (!categoriesFor(kind, context.categories).some((c) => c.name === next.category))
      throw new Error(`A categoria “${next.category}” não é de ${typeLabel(kind).toLowerCase()}.`);
  }
  if (cells.recipient !== undefined) {
    const recipient = normalizeRecipient(cells.recipient);
    if (recipient !== normalizeRecipient(base.recipient)) next.recipient = recipient;
  }

  if (cells.method !== undefined)
    next.payment_method = lookup(cells.method, methods, "Forma de pagamento");
  const currentCard = context.cards.find((c) => c.id === base.card_id);
  const source = cells.source ?? currentCard?.name ?? base.payment_source;
  if (next.payment_method === "credit") {
    if (!currentCard || foldName(currentCard.name) !== foldName(source)) {
      const found = context.cards.filter((c) => foldName(c.name) === foldName(source));
      if (found.length !== 1)
        throw new Error(
          found.length
            ? `Há mais de um cartão chamado “${source}”.`
            : `O cartão “${source}” não está cadastrado.`,
        );
      next.card_id = found[0]!.id;
      next.payment_source = found[0]!.name;
    }
  } else {
    next.card_id = null;
    if (source.length > 80) throw new Error("Origem deve ter até 80 caracteres.");
    if (source !== base.payment_source.trim()) next.payment_source = source || "Conta principal";
  }

  if (cells.issue !== undefined) next.issue_date = readDate(cells.issue, "Emissão");
  const wantedDue =
    cells.due === undefined || (isNew && !cells.due)
      ? isNew
        ? next.issue_date
        : base.due_date
      : readDate(cells.due, "Vencimento");
  const card = context.cards.find((c) => c.id === next.card_id);
  if (card) {
    const recalculate =
      isNew || next.issue_date !== base.issue_date || next.card_id !== base.card_id;
    if (!recalculate && wantedDue !== base.due_date)
      throw new Error(
        "No cartão, o vencimento é calculado pela fatura. Altere a emissão ou o cartão.",
      );
    if (recalculate)
      next.due_date = invoiceDueDate(next.issue_date, card.closing_day, card.due_day);
  } else next.due_date = wantedDue;

  if (cells.status !== undefined && !(isNew && !cells.status))
    next.status = lookup(cells.status, statuses, "Status");
  if (next.status !== "paid") next.paid_on = null;
  else if (context.paidOnReady && cells.paidOn) next.paid_on = readDate(cells.paidOn, "Pago em");
  return next;
}

function describeChanges(
  before: FinanceTransaction,
  after: FinanceTransaction,
  cards: FinanceCard[],
): FieldChange[] {
  const source = (t: FinanceTransaction) =>
    cards.find((c) => c.id === t.card_id)?.name ?? t.payment_source;
  const date = (value: string | null | undefined) => (value ? formatDateBR(value) : "");
  const read: [string, (t: FinanceTransaction) => string, boolean?][] = [
    ["Descrição", (t) => t.description],
    ["Valor", (t) => t.amount.toFixed(2), true],
    ["Tipo", (t) => typeLabel(t.transaction_type)],
    ["Categoria", (t) => t.category],
    ["Pagamento", (t) => methodLabels[t.payment_method] ?? t.payment_method],
    ["Origem", source],
    ["Destinatário", (t) => t.recipient ?? ""],
    ["Emissão", (t) => date(t.issue_date)],
    ["Vencimento", (t) => date(t.due_date)],
    ["Status", (t) => (t.status === "paid" ? "Pago" : "Pendente")],
    ["Pago em", (t) => date(t.paid_on)],
  ];
  return read
    .map(([label, get, money]) => ({
      label,
      from: get(before),
      to: get(after),
      ...(money ? { money } : {}),
    }))
    .filter((c) => c.from !== c.to)
    .map((c) =>
      c.label === "Status" ? { ...c, from: statusLabel(before), to: statusLabel(after) } : c,
    );
}

const similarKey = (t: Pick<FinanceTransaction, "description" | "amount" | "due_date">) =>
  `${foldName(t.description.trim())}|${Math.round(t.amount * 100)}|${t.due_date}`;

export function planImport(rows: SheetRow[], context: ImportContext): ImportPlan {
  const plan: ImportPlan = { updates: [], creates: [], problems: [], unchanged: 0 };
  const byCode = new Map<string, FinanceTransaction[]>();
  for (const t of context.transactions) {
    const code = transactionCode(t.id);
    byCode.set(code, [...(byCode.get(code) ?? []), t]);
  }
  const codeOf = (row: SheetRow) => (row.cells.code ?? "").toUpperCase();
  const uses = new Map<string, number>();
  for (const row of rows) uses.set(codeOf(row), (uses.get(codeOf(row)) ?? 0) + 1);
  const existing = new Set(context.transactions.map(similarKey));
  // o banco não aceita dois vencimentos iguais na mesma série por tempo indeterminado
  const seriesKey = (t: FinanceTransaction) =>
    t.recurrence === "indefinite" && t.parent_id ? `${t.parent_id}|${t.due_date}` : "";
  const seriesDates = new Set(context.transactions.map(seriesKey));

  for (const row of rows) {
    const { line, cells } = row;
    const code = codeOf(row);
    try {
      if (!code) {
        if (cells.installment && !/^1\s*\/\s*1$/.test(cells.installment))
          throw new Error("Compras parceladas novas devem ser criadas em “Adicionar”.");
        if (cells.amount === undefined || cells.issue === undefined)
          throw new Error("Para criar, informe ao menos descrição, valor e emissão.");
        const blank: FinanceTransaction = {
          id: "",
          parent_id: null,
          card_id: null,
          description: "",
          amount: 0,
          transaction_type: "expense",
          issue_date: "",
          due_date: "",
          payment_method: "pix",
          payment_source: "Conta principal",
          category: "",
          status: "pending",
          installment_number: 1,
          installment_count: 1,
          recurrence: "none",
          recurrence_months: null,
          recipient: null,
          paid_on: null,
        };
        if (!cells.description) throw new Error("Descrição está vazia.");
        if (!cells.category) throw new Error("Categoria está vazia.");
        const filled = applyCells(cells, blank, true, context);
        const { id: _id, parent_id: _parent, installment_number: _number, ...value } = filled;
        const key = similarKey(filled);
        plan.creates.push({ key: `new-${line}`, line, value, duplicate: existing.has(key) });
        existing.add(key);
        continue;
      }
      if ((uses.get(code) ?? 0) > 1)
        throw new Error(
          `O código ${code} aparece em mais de uma linha. Para criar uma cópia, deixe o código vazio.`,
        );
      const found = byCode.get(code) ?? [];
      const before = found[0];
      if (!before || found.length > 1)
        throw new Error(
          `O código ${code} não foi encontrado. O lançamento pode ter sido excluído.`,
        );
      const after = applyCells(cells, before, false, context);
      const problem = splitProblem(after);
      if (problem) throw new Error(problem);
      const changes = describeChanges(before, after, context.cards);
      if (!changes.length) {
        plan.unchanged++;
        continue;
      }
      const series = seriesKey(after);
      if (series && series !== seriesKey(before)) {
        if (seriesDates.has(series))
          throw new Error("Já existe um lançamento desta recorrência com esse vencimento.");
        seriesDates.add(series);
      }
      plan.updates.push({ key: before.id, line, before, after, changes });
    } catch (e) {
      plan.problems.push({
        line,
        title: cells.description || code || "Sem descrição",
        message: e instanceof Error ? e.message : "Linha inválida.",
      });
    }
  }
  return plan;
}
