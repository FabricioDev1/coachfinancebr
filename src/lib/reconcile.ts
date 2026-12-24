/**
 * Conciliação: compara o extrato do banco com o que já está lançado no app.
 * Funções puras. Como o resultado é recalculado a partir dos lançamentos atuais, importar o mesmo
 * arquivo de novo não duplica nada: o que já foi lançado volta como "conferido".
 */
import { foldName, systemCategory } from "./categories";
import { addMonthsISO, monthRange } from "./dates";
import type {
  FinanceCard,
  FinanceCategory,
  FinanceIncome,
  FinanceTransaction,
} from "./finance-data";
import type { OfxEntry, OfxStatement } from "./ofx";
import { normalizeRecipient } from "./recipients";
import type { NewTransaction } from "./transaction-series";
import { invoiceDueDate } from "./card-invoice";

/** Conta bancária (todas ou uma origem específica) ou um cartão. */
export type Scope = { type: "account"; source: string | null } | { type: "card"; cardId: string };

export type AppRow = {
  key: string;
  kind: "transaction" | "income";
  id: string;
  description: string;
  detail: string;
  amount: number;
  direction: "in" | "out" | "any";
  /** Datas aceitas na comparação (vencimento e emissão, por exemplo). */
  dates: string[];
  /** Receitas do Planejamento só têm mês de referência. */
  month: string | null;
  pending: boolean;
};

export type BankEntry = OfxEntry & {
  /** Data usada na comparação e no lançamento (corrige parcelas que trazem a data da compra). */
  effectiveDate: string;
};

export type Pair = { entry: BankEntry; row: AppRow };
export type InvoicePayment = {
  entry: BankEntry;
  card: FinanceCard | null;
  dueDate: string | null;
  total: number | null;
  exact: boolean;
  pendingIds: string[];
};

export type Reconciliation = {
  period: { start: string; end: string };
  matched: Pair[];
  possible: Pair[];
  missing: BankEntry[];
  invoices: InvoicePayment[];
  /** Pagamentos e estornos dentro do extrato do cartão. */
  cardCredits: BankEntry[];
  appOnly: AppRow[];
};

export type Decisions = {
  /** entrada -> lançamento que o usuário confirmou ser o mesmo */
  same: Record<string, string>;
  /** "entrada|lançamento" que o usuário disse serem diferentes */
  different: Record<string, true>;
  /** entradas que não são pagamento de fatura */
  notInvoice: Record<string, true>;
};
export const noDecisions: Decisions = { same: {}, different: {}, notInvoice: {} };

const NEAR_DAYS = 5;
const FAR_DAYS = 15;
const cents = (value: number) => Math.round(value * 100);

export function daysBetween(a: string, b: string) {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

const stopWords = new Set(
  (
    "pix compra compras debito credito cartao pagamento pagto pag pgto transferencia transf enviada enviado " +
    "recebida recebido pelo pela para com conta banco ltda eireli mei brasil bra boleto titulo efetuado " +
    "efetuada parcela parc ted doc qrs qrcode sao paulo porto alegre canoas dos das loja nacional visa " +
    "mastercard elo aprovada nominal"
  ).split(" "),
);

/** Palavras que identificam o lançamento, sem acentos, números nem termos genéricos do banco. */
export function keywords(text: string): string[] {
  return [
    ...new Set(
      foldName(text)
        .split(/[^a-z]+/)
        .filter((word) => word.length >= 3 && !stopWords.has(word)),
    ),
  ];
}

export function sharedWords(a: string[], b: string[]) {
  const same = (x: string, y: string) =>
    x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
  return a.filter((word) => b.some((other) => same(word, other))).length;
}

/** "PARCELA 2/10", "Parc 02 de 10" -> {number: 2, count: 10} */
export function installmentOf(memo: string) {
  const text = foldName(memo);
  const match =
    /\bparc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/.exec(text) ??
    /(?:^|\s|\()(\d{1,2})\/(\d{1,2})\)?$/.exec(text);
  const number = Number(match?.[1]);
  const count = Number(match?.[2]);
  return match && number >= 1 && count >= 2 && number <= count ? { number, count } : null;
}

/** Alguns bancos repetem a data da compra em toda parcela; o app usa a data de cada mês. */
export function withEffectiveDates(entries: OfxEntry[], isCard: boolean, end: string | null) {
  if (!isCard) return entries.map((entry): BankEntry => ({ ...entry, effectiveDate: entry.date }));
  const regular = entries.filter((e) => e.direction === "out" && !installmentOf(e.memo));
  const anchor = regular.at(-1)?.date ?? end ?? entries.at(-1)?.date ?? "";
  return entries.map((entry): BankEntry => {
    const part = installmentOf(entry.memo);
    const shifted = part ? addMonthsISO(entry.date, part.number - 1) : entry.date;
    return { ...entry, effectiveDate: shifted <= anchor ? shifted : entry.date };
  });
}

function appRows(
  scope: Scope,
  transactions: FinanceTransaction[],
  incomes: FinanceIncome[],
): AppRow[] {
  const rows = transactions
    .filter((t) =>
      scope.type === "card"
        ? t.card_id === scope.cardId && t.transaction_type === "expense"
        : !t.card_id &&
          t.payment_method !== "credit" &&
          t.payment_method !== "cash" &&
          (!scope.source || t.payment_source === scope.source),
    )
    .map((t): AppRow => ({
      key: `t:${t.id}`,
      kind: "transaction",
      id: t.id,
      description: t.description,
      detail: [
        t.installment_count > 1 ? `${t.installment_number}/${t.installment_count}` : "",
        t.recipient ?? "",
        t.payment_source,
      ]
        .filter(Boolean)
        .join(" · "),
      amount: t.amount,
      direction: t.transaction_type === "income" ? "in" : "out",
      dates: scope.type === "card" ? [t.issue_date] : [t.due_date, t.issue_date],
      month: null,
      pending: t.status !== "paid",
    }));
  if (scope.type === "card") return rows;
  return rows.concat(
    incomes.map((i) => ({
      key: `i:${i.id}`,
      kind: "income",
      id: i.id,
      description: i.description,
      detail: i.is_reserve ? "Reserva de emergência" : "Receita do Planejamento",
      amount: i.amount,
      // aplicar na reserva sai da conta; receber entra
      direction: i.is_reserve ? "any" : "in",
      dates: i.received_date ? [i.received_date.slice(0, 10)] : [],
      month: i.reference_month.slice(0, 7),
      pending: i.status !== "received",
    })),
  );
}

function rowDistance(row: AppRow, date: string) {
  const options = row.dates.map((d) => daysBetween(d, date));
  if (row.month) {
    const { start, end } = monthRange(row.month);
    options.push(date < start ? daysBetween(date, start) : date > end ? daysBetween(date, end) : 0);
  }
  return Math.min(...options);
}

function looksLikeInvoice(memo: string, cards: FinanceCard[]) {
  const text = foldName(memo);
  if (/\bpag\w*\s+(de\s+|do\s+)?(cartao|cart\s+cred)/.test(text)) return true;
  if (!/\bfatura\b/.test(text)) return false;
  const words = keywords(memo).filter((w) => w !== "fatura");
  return (
    /\bcartao\b/.test(text) ||
    words.length === 0 ||
    cards.some((card) => sharedWords(keywords(card.name), words) > 0)
  );
}

function openInvoices(cards: FinanceCard[], transactions: FinanceTransaction[]) {
  const groups = new Map<
    string,
    { card: FinanceCard; dueDate: string; cents: number; pendingIds: string[] }
  >();
  for (const t of transactions) {
    const card = t.transaction_type === "expense" && cards.find((c) => c.id === t.card_id);
    if (!card) continue;
    // agrupa por mês, como a tela de Cartões
    const key = `${card.id}|${t.due_date.slice(0, 7)}`;
    const group = groups.get(key) ?? { card, dueDate: t.due_date, cents: 0, pendingIds: [] };
    group.cents += cents(t.amount);
    if (t.status !== "paid") group.pendingIds.push(t.id);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function reconcile(
  statement: OfxStatement,
  scope: Scope,
  data: { cards: FinanceCard[]; transactions: FinanceTransaction[]; incomes: FinanceIncome[] },
  decisions: Decisions = noDecisions,
): Reconciliation {
  const isCard = scope.type === "card";
  const all = withEffectiveDates(statement.entries, isCard, statement.end);
  const cardCredits = isCard ? all.filter((e) => e.direction === "in") : [];
  const entries = isCard ? all.filter((e) => e.direction === "out") : all;
  const rows = appRows(scope, data.transactions, data.incomes);

  const dates = entries.map((e) => e.effectiveDate).sort();
  // no cartão, as datas do cabeçalho costumam ser as da fatura, não as das compras
  const bounds = isCard
    ? dates
    : [...dates, statement.start, statement.end].filter((d): d is string => !!d).sort();
  const period = { start: bounds[0] ?? "", end: bounds.at(-1) ?? "" };

  const usedEntries = new Set<string>();
  const usedRows = new Set<string>();
  const matched: Pair[] = [];
  const possible: Pair[] = [];
  const take = (list: Pair[], pair: Pair) => {
    if (usedEntries.has(pair.entry.id) || usedRows.has(pair.row.key)) return;
    usedEntries.add(pair.entry.id);
    usedRows.add(pair.row.key);
    list.push(pair);
  };

  for (const entry of entries) {
    const row = rows.find((r) => r.key === decisions.same[entry.id]);
    if (row) take(matched, { entry, row });
  }

  const rowWords = new Map(
    rows.map((r) => [r.key, keywords(`${r.description} ${r.detail}`)] as const),
  );
  const sure: (Pair & { score: number })[] = [];
  const maybe: (Pair & { score: number })[] = [];
  for (const entry of entries) {
    const words = keywords(entry.memo);
    const part = isCard ? installmentOf(entry.memo) : null;
    for (const row of rows) {
      if (row.direction !== "any" && row.direction !== entry.direction) continue;
      if (decisions.different[`${entry.id}|${row.key}`]) continue;
      const distance = rowDistance(row, entry.effectiveDate);
      if (distance > FAR_DAYS) continue;
      const shared = sharedWords(words, rowWords.get(row.key) ?? []);
      const score = distance - shared * 3;
      const gap = Math.abs(cents(row.amount) - cents(entry.amount));
      // arredondamento de parcelas pode diferir em 1 centavo
      if (gap === 0 || (gap === 1 && part)) {
        if (distance <= 1 || (distance <= NEAR_DAYS && shared > 0))
          sure.push({ entry, row, score });
        else if (distance <= NEAR_DAYS || shared > 0) maybe.push({ entry, row, score });
      } else if (shared > 0 && distance <= 3 && gap <= cents(entry.amount) * 0.3) {
        maybe.push({ entry, row, score: score + 20 });
      }
    }
  }
  const byScore = (a: { score: number }, b: { score: number }) => a.score - b.score;
  for (const { entry, row } of sure.sort(byScore)) take(matched, { entry, row });

  const invoices: InvoicePayment[] = [];
  if (!isCard) {
    const groups = openInvoices(data.cards, data.transactions);
    for (const entry of entries) {
      if (entry.direction !== "out" || usedEntries.has(entry.id) || decisions.notInvoice[entry.id])
        continue;
      const near = groups
        .filter((g) => daysBetween(g.dueDate, entry.date) <= 10)
        .sort((a, b) => daysBetween(a.dueDate, entry.date) - daysBetween(b.dueDate, entry.date));
      const exact = near.find((g) => g.cents === cents(entry.amount));
      const named = looksLikeInvoice(entry.memo, data.cards);
      if (!exact && !named) continue;
      const words = keywords(entry.memo);
      const group =
        exact ??
        near.find((g) => sharedWords(keywords(g.card.name), words) > 0) ??
        (near.length === 1 ? near[0] : undefined);
      usedEntries.add(entry.id);
      invoices.push({
        entry,
        card: group?.card ?? null,
        dueDate: group?.dueDate ?? null,
        total: group ? group.cents / 100 : null,
        exact: !!exact,
        pendingIds: exact?.pendingIds ?? [],
      });
    }
  }

  for (const { entry, row } of maybe.sort(byScore)) take(possible, { entry, row });

  const inPeriod = (row: AppRow) => {
    if (row.kind === "income") {
      if (scope.type === "account" && scope.source) return false;
      const { start, end } = monthRange(row.month ?? "");
      return start >= period.start && end <= period.end;
    }
    const date = row.dates[0] ?? "";
    return date >= period.start && date <= period.end;
  };
  const byDate = (a: Pair, b: Pair) => a.entry.effectiveDate.localeCompare(b.entry.effectiveDate);
  return {
    period,
    matched: matched.sort(byDate),
    possible: possible.sort(byDate),
    missing: entries.filter((e) => !usedEntries.has(e.id)),
    invoices,
    cardCredits,
    appOnly: rows
      .filter((r) => !usedRows.has(r.key) && inPeriod(r))
      .sort((a, b) => (a.dates[0] ?? "").localeCompare(b.dates[0] ?? "")),
  };
}

/** Investimentos e transferências próprias não são gasto nem receita: vêm desmarcados. */
export function looksNeutral(memo: string) {
  return /\b(aplicac\w*|resgate|rdb|cdb|lci|lca|poupanca|investiment\w*|tesouro|cofrinho|caixinha|mesma titularidade|entre contas)\b/.test(
    foldName(memo),
  );
}

const document = /[\d•*x]{3}\.?[\d•*x]{3}\.?[\d•*x]{3}[-/]?[\d•*x]{2,}/i;

/** Descrição curta e destinatário a partir do texto do banco, sem CPF/CNPJ nem dados da conta. */
export function describeEntry(entry: Pick<OfxEntry, "memo" | "direction">) {
  const parts = entry.memo.split(/\s+-\s+/).map((p) => p.trim());
  const cut = parts.findIndex((p) => document.test(p));
  const useful = (cut > 0 ? parts.slice(0, cut) : parts).filter(Boolean);
  const head = foldName(useful[0] ?? "");
  const isPix = /\bpix\b/.test(foldName(entry.memo));
  const name = useful[1];
  if (name && /^(pix|transferencia|transf|ted)\b/.test(head)) {
    const prefix = isPix ? "Pix" : "Transferência";
    return {
      description: `${prefix} ${entry.direction === "in" ? "de" : "para"} ${name}`.slice(0, 120),
      recipient: normalizeRecipient(name),
    };
  }
  const text = name && /^compra\b/.test(head) ? useful.slice(1).join(" - ") : useful.join(" - ");
  return {
    description: (text || entry.memo).replace(document, "").trim().slice(0, 120) || "Sem descrição",
    recipient: null,
  };
}

const categoryHints: [RegExp, string][] = [
  [
    /mercado(?!\s*(pago|livre))|supermerc|restaur|padaria|ifood|lanche|pizza|zaffari/,
    "Alimentação",
  ],
  [/uber|\b99\w*|posto|combust|estaciona|pedagio|trensurb/, "Transporte"],
  [/farmacia|drogaria|clinica|hospital|panvel/, "Saúde"],
  [/netflix|spotify|disney|youtube|google|apple|openai/, "Assinaturas"],
  [/faculdade|universidade|escola|curso/, "Educação"],
  [/aluguel|condominio/, "Moradia"],
  [/energia|\brge\b|ceee|corsan|vivo|claro|\btim\b|internet/, "Contas"],
  [/amazon|shopee|magalu|mercado\s*livre|aliexpress/, "Compras"],
  [/salario|folha|proventos/, "Salário"],
];

/** Sugere a categoria: primeiro pelo histórico do usuário, depois por palavras comuns. */
export function suggestCategory(
  entry: Pick<OfxEntry, "memo" | "direction">,
  transactions: FinanceTransaction[],
  categories: FinanceCategory[],
): string {
  const kind = entry.direction === "in" ? "income" : "expense";
  const allowed = categories.filter((c) => c.kind === "both" || c.kind === kind);
  const words = keywords(entry.memo);
  let best: { score: number; date: string; name: string } | null = null;
  for (const t of transactions) {
    if (t.transaction_type !== kind || !allowed.some((c) => c.name === t.category)) continue;
    const score = sharedWords(words, keywords(`${t.description} ${t.recipient ?? ""}`));
    if (
      score &&
      (!best || score > best.score || (score === best.score && t.issue_date > best.date))
    )
      best = { score, date: t.issue_date, name: t.category };
  }
  if (best) return best.name;
  const text = foldName(entry.memo);
  for (const [pattern, name] of categoryHints) {
    const found = pattern.test(text) && allowed.find((c) => foldName(c.name) === foldName(name));
    if (found) return found.name;
  }
  return (systemCategory(allowed) ?? allowed[0])?.name ?? "Outros";
}

/** Monta o lançamento a ser criado para um item que só existe no banco. */
export function entryToTransaction(
  entry: BankEntry,
  scope: Scope,
  form: { description: string; category: string; source: string },
  data: { cards: FinanceCard[]; transactions: FinanceTransaction[] },
): NewTransaction {
  const card = scope.type === "card" ? data.cards.find((c) => c.id === scope.cardId) : undefined;
  if (scope.type === "card" && !card) throw new Error("Selecione um cartão válido.");
  const description = form.description.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!description) throw new Error("Informe a descrição dos itens selecionados.");
  const dueDate = card
    ? invoiceDueDate(entry.effectiveDate, card.closing_day, card.due_day)
    : entry.effectiveDate;
  // se a fatura já foi paga no app, a compra esquecida também está paga
  const invoice = card
    ? data.transactions.filter(
        (t) => t.card_id === card.id && t.due_date.slice(0, 7) === dueDate.slice(0, 7),
      )
    : [];
  const paid = card ? invoice.length > 0 && invoice.every((t) => t.status === "paid") : true;
  return {
    description,
    amount: entry.amount,
    transaction_type: entry.direction === "in" ? "income" : "expense",
    card_id: card?.id ?? null,
    issue_date: entry.effectiveDate,
    due_date: dueDate,
    payment_method: card ? "credit" : /\bpix\b/.test(foldName(entry.memo)) ? "pix" : "debit",
    payment_source: (card?.name ?? form.source).slice(0, 80) || "Conta principal",
    category: form.category,
    status: paid ? "paid" : "pending",
    installment_count: 1,
    recurrence: "none",
    recurrence_months: null,
    recipient: describeEntry(entry).recipient,
  };
}
