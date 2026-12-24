import { test } from "node:test";
import { strict as assert } from "node:assert";
import { decodeOfx, parseOfx, parseOfxAmount, parseOfxDate } from "./ofx";
import {
  describeEntry,
  entryToTransaction,
  installmentOf,
  noDecisions,
  reconcile,
  suggestCategory,
  type Scope,
} from "./reconcile";
import { transactionRows } from "./transaction-series";
import { demoCategories, type FinanceIncome, type FinanceTransaction } from "./finance-data";

const row = (date: string, amount: string, memo: string, type = "OTHER") =>
  `<STMTTRN>\n<TRNTYPE>${type}\n<DTPOSTED>${date}100000[-3:BRT]\n<TRNAMT>${amount}\n<FITID>1\n<MEMO>${memo}\n</STMTTRN>`;
const ofx = (rows: string[], card = false) => {
  const t = card ? "CCSTMTRS" : "STMTRS";
  return `OFXHEADER:100\nCHARSET:1252\n\n<OFX><SONRS><FI><ORG>Banco Inter\n</FI></SONRS><${t}><ACCTID>0012345-6\n<BANKTRANLIST><DTSTART>20261201\n<DTEND>20261220\n${rows.join("\n")}\n</BANKTRANLIST><LEDGERBAL><BALAMT>1500.25\n</LEDGERBAL></${t}></OFX>`;
};
const tx = (extra: Partial<FinanceTransaction>): FinanceTransaction => ({
  id: "x",
  parent_id: null,
  card_id: null,
  description: "x",
  amount: 100,
  transaction_type: "expense",
  issue_date: "2026-12-05",
  due_date: "2026-12-05",
  payment_method: "pix",
  payment_source: "Conta Inter",
  category: "Outros",
  status: "paid",
  installment_number: 1,
  installment_count: 1,
  recurrence: "none",
  recurrence_months: null,
  recipient: null,
  ...extra,
});
const card = {
  id: "c",
  name: "Inter",
  credit_limit: 1000,
  closing_day: 8,
  due_day: 17,
  color: "brand",
};
const account: Scope = { type: "account", source: null };
const onCard: Scope = { type: "card", cardId: "c" };
const run = (
  rows: string[],
  transactions: FinanceTransaction[],
  scope: Scope = account,
  incomes: FinanceIncome[] = [],
  decisions = noDecisions,
) =>
  reconcile(
    parseOfx(ofx(rows, scope.type === "card"))[0]!,
    scope,
    { cards: [card], transactions, incomes },
    decisions,
  );

test("amounts and dates in the formats banks use", () => {
  for (const [text, value] of [
    ["-1234.56", -1234.56],
    ["-1234,56", -1234.56],
    ["1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["1.234.567,89", 1234567.89],
    ["R$ -10", -10],
    ["abc", null],
  ] as const)
    assert.equal(parseOfxAmount(text), value);
  assert.equal(parseOfxDate("20261231235959[-3:BRT]"), "2026-12-31");
  assert.equal(parseOfxDate("20260231"), null);
});
test("SGML statement: signs, balance lines, entities and masked account", () => {
  const [s] = parseOfx(
    ofx([
      row("20261205", "-10.00", "A &amp; B"),
      row("20261206", "20.00", "Pix"),
      row("20261207", "30.00", "Compra", "DEBIT"),
      row("20261207", "99.00", "SALDO DO DIA"),
      row("2026", "1", "ruim"),
    ]),
  );
  assert.deepEqual(
    s!.entries.map((e) => [e.direction, e.amount, e.memo]),
    [
      ["out", 10, "A & B"],
      ["in", 20, "Pix"],
      ["out", 30, "Compra"],
    ],
  );
  assert.equal(s!.accountEnd, "3456");
  assert.equal(s!.balance, 1500.25);
  assert.equal(s!.unreadable, 1);
});
test("XML on one line, several statements, and invalid files", () => {
  const one =
    "<STMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>20261201</DTPOSTED><TRNAMT>-5</TRNAMT><NAME>Loja</NAME><MEMO>Centro</MEMO></STMTTRN></BANKTRANLIST></STMTRS>";
  const all = parseOfx(
    `<?xml version="1.0"?><OFX>${one}${one.replaceAll("STMTRS", "CCSTMTRS")}</OFX>`,
  );
  assert.deepEqual(
    all.map((s) => [s.kind, s.entries.length, s.entries[0]?.memo]),
    [
      ["account", 1, "Loja - Centro"],
      ["card", 1, "Loja - Centro"],
    ],
  );
  assert.throws(() => parseOfx("a;b;c"), /não parece/);
  assert.throws(() => parseOfx("<OFX></OFX>"), /Não encontrei/);
});
test("decodes Windows-1252 and UTF-8", () => {
  assert.equal(decodeOfx(new Uint8Array([0x50, 0xe3, 0x6f])), "Pão");
  assert.equal(decodeOfx(new TextEncoder().encode("Pão")), "Pão");
});
test("matches, missing, app only and pending", () => {
  const r = run(
    [row("20261205", "-99.90", "PAGAMENTO VIVO"), row("20261207", "-50.00", "PADARIA")],
    [
      tx({
        id: "a",
        amount: 99.9,
        description: "Internet",
        recipient: "Vivo",
        due_date: "2026-12-09",
        status: "pending",
      }),
      tx({ id: "b", amount: 70, due_date: "2026-12-10" }),
      tx({ id: "c", amount: 50, payment_method: "cash" }),
    ],
  );
  assert.deepEqual(
    r.matched.map((p) => [p.row.id, p.row.pending]),
    [["a", true]],
  );
  assert.deepEqual(
    r.missing.map((e) => e.memo),
    ["PADARIA"],
  );
  assert.deepEqual(
    r.appOnly.map((a) => a.id),
    ["b"],
  );
});
test("two equal purchases never share one entry", () => {
  const r = run(
    [row("20261205", "-20", "UBER"), row("20261205", "-20", "UBER")],
    [tx({ amount: 20, description: "Uber" })],
  );
  assert.equal(r.matched.length, 1);
  assert.equal(r.missing.length, 1);
});
test("doubts wait for the user and follow the answer", () => {
  const rows = [row("20261205", "-52.90", "PADARIA CENTRAL")];
  const mine = [tx({ id: "p", amount: 59.2, description: "Padaria" })];
  const r = run(rows, mine);
  assert.equal(r.possible.length, 1);
  assert.equal(r.missing.length + r.appOnly.length, 0);
  const id = r.possible[0]!.entry.id;
  assert.equal(
    run(rows, mine, account, [], { ...noDecisions, same: { [id]: "t:p" } }).matched.length,
    1,
  );
  const no = run(rows, mine, account, [], { ...noDecisions, different: { [`${id}|t:p`]: true } });
  assert.deepEqual([no.possible.length, no.missing.length, no.appOnly.length], [0, 1, 1]);
});
test("incomes match by month; reserve matches money leaving the account", () => {
  const income = (id: string, amount: number, is_reserve: boolean): FinanceIncome => ({
    id,
    description: id,
    amount,
    reference_month: "2026-12-01",
    received_date: null,
    status: "expected",
    is_reserve,
  });
  const r = run(
    [row("20261205", "3500", "FOLHA"), row("20261206", "-500", "APLICACAO RDB")],
    [],
    account,
    [income("Salário", 3500, false), income("Reserva", 500, true)],
  );
  assert.equal(r.matched.length, 2);
});
test("invoice payment is recognized and never offered as an expense", () => {
  const mine = [
    tx({
      id: "1",
      card_id: "c",
      payment_method: "credit",
      amount: 60,
      due_date: "2026-12-17",
      status: "pending",
    }),
    tx({
      id: "2",
      card_id: "c",
      payment_method: "credit",
      amount: 40,
      due_date: "2026-12-17",
      status: "pending",
    }),
  ];
  const exact = run([row("20261216", "-100", "PAGAMENTO FATURA INTER")], mine);
  assert.deepEqual(exact.invoices[0]?.pendingIds, ["1", "2"]);
  assert.equal(exact.missing.length, 0);
  const off = run([row("20261216", "-130", "Pagamento de fatura")], mine);
  assert.deepEqual(
    [off.invoices[0]?.exact, off.invoices[0]?.total, off.invoices[0]?.pendingIds.length],
    [false, 100, 0],
  );
  assert.equal(run([row("20261216", "-80", "FATURA VIVO")], mine).missing.length, 1);
});
test("card statement: credits apart, installments use the month of the installment", () => {
  assert.deepEqual(installmentOf("LOJA X - Parcela 3/10"), { number: 3, count: 10 });
  assert.equal(installmentOf("LOJA 24/7"), null);
  const mine = [
    tx({
      id: "n",
      card_id: "c",
      payment_method: "credit",
      description: "Notebook",
      amount: 300,
      issue_date: "2026-12-04",
      due_date: "2026-12-17",
      installment_number: 3,
      installment_count: 10,
    }),
  ];
  const r = run(
    [
      row("20261004", "-300", "NOTEBOOK LOJA PARC 03/10"),
      row("20261206", "-45", "PIZZARIA"),
      row("20261207", "900", "PAGAMENTO RECEBIDO"),
    ],
    mine,
    onCard,
  );
  assert.equal(r.matched[0]?.row.id, "n");
  assert.equal(r.cardCredits.length, 1);
  assert.equal(r.missing.length, 1);
});
test("importing the same file again finds everything already entered", () => {
  for (const scope of [account, onCard]) {
    const rows = [
      row("20261205", "-45,10", "PIZZARIA BELLA"),
      row("20261209", "-45,10", "PIZZARIA BELLA"),
      row("20261210", "-7", "12345"),
    ];
    const first = run(rows, [], scope);
    const saved = first.missing.flatMap((e) =>
      transactionRows(
        entryToTransaction(
          e,
          scope,
          {
            description: describeEntry(e).description,
            category: "Alimentação",
            source: "Conta Inter",
          },
          { cards: [card], transactions: [] },
        ),
        [card],
      ),
    );
    const again = run(rows, saved, scope);
    assert.deepEqual(
      [again.matched.length, again.missing.length, again.possible.length, again.appOnly.length],
      [3, 0, 0, 0],
    );
  }
});
test("new entries: card invoice due date, paid account, no CPF in the description", () => {
  const e = run([row("20261209", "-45", "PIZZARIA")], [], onCard).missing[0]!;
  const t = entryToTransaction(
    e,
    onCard,
    { description: "Pizza", category: "Lazer", source: "" },
    { cards: [card], transactions: [] },
  );
  assert.deepEqual(
    [t.due_date, t.status, t.payment_method, t.payment_source],
    ["2027-01-17", "pending", "credit", "Inter"],
  );
  const memo =
    "Transferência enviada pelo Pix - João Silva - •••.123.456-•• - BCO X Agência: 1 Conta: 2";
  assert.deepEqual(describeEntry({ memo, direction: "out" }), {
    description: "Pix para João Silva",
    recipient: "João Silva",
  });
  assert.equal(
    describeEntry({ memo: "Compra no débito - Padaria Sol", direction: "out" }).description,
    "Padaria Sol",
  );
});
test("category comes from history first, then from common words", () => {
  const history = [tx({ description: "Zaffari", category: "Compras" })];
  assert.equal(
    suggestCategory({ memo: "ZAFFARI CANOAS", direction: "out" }, history, demoCategories),
    "Compras",
  );
  assert.equal(
    suggestCategory({ memo: "SUPERMERCADO BIG", direction: "out" }, [], demoCategories),
    "Alimentação",
  );
  assert.equal(
    suggestCategory({ memo: "MERCADO PAGO *XYZ", direction: "out" }, [], demoCategories),
    "Outros",
  );
  assert.equal(suggestCategory({ memo: "Algo", direction: "in" }, [], demoCategories), "Outros");
});
