import { test } from "node:test";
import { strict as assert } from "node:assert";
import { toCSV, transactionCode } from "./csv";
import { decodeCsv, parseSheet, parseSheetDate, planImport } from "./csv-import";
import {
  demoCards,
  demoCategories,
  demoTransactions,
  type FinanceTransaction,
} from "./finance-data";

const base: FinanceTransaction = {
  id: "3f9a1c20-b7e4-4d11-8a00-000000000001",
  parent_id: null,
  card_id: null,
  description: "Internet; casa",
  amount: 1234.5,
  transaction_type: "expense",
  issue_date: "2026-12-01",
  due_date: "2026-12-05",
  payment_method: "pix",
  payment_source: "Conta Inter",
  category: "Moradia",
  status: "paid",
  paid_on: "2026-12-04",
  installment_number: 1,
  installment_count: 1,
  recurrence: "none",
  recurrence_months: null,
  recipient: "Vivo",
};
const second = { ...base, id: "aaaaaaaa-bbbb-4ccc-8ddd-000000000002", due_date: "2027-01-05" };
const card = {
  ...base,
  id: "cccccccc-bbbb-4ccc-8ddd-000000000003",
  description: "Mercado",
  card_id: "inter",
  payment_method: "credit",
  payment_source: "Inter",
  issue_date: "2026-12-01",
  due_date: "2026-12-17",
  status: "pending",
  paid_on: null,
};
const all = [base, second, card];
const run = (csv: string, transactions = all) =>
  planImport(parseSheet(csv), {
    transactions,
    cards: demoCards,
    categories: demoCategories,
    paidOnReady: true,
  });
const csv = toCSV(all, demoCards);

test("exportar e importar sem editar não muda nada", () => {
  for (const rows of [all, demoTransactions]) {
    const plan = run(toCSV(rows, demoCards), rows);
    assert.deepEqual(
      [plan.updates.length, plan.creates.length, plan.problems, plan.unchanged],
      [0, 0, [], rows.length],
    );
  }
});

test("descrições repetidas: só o código editado muda, inclusive a descrição e a data", () => {
  const lines = csv.split("\r\n");
  lines[2] = lines[2]!.replace('"Internet; casa"', "Fibra").replace("05/01/2027", "10/01/2027");
  const plan = run(lines.join("\r\n"));
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0]!.after.id, second.id);
  assert.deepEqual(
    plan.updates[0]!.changes.map((c) => c.label),
    ["Descrição", "Vencimento"],
  );
});

test("arquivo salvo em Windows-1252 ou separado por vírgula", () => {
  const latin = Uint8Array.from(csv.slice(1), (c) => c.charCodeAt(0));
  assert.equal(run(decodeCsv(latin.buffer)).unchanged, 3);
  const comma = `Código,Descrição,Valor\n${transactionCode(base.id)},Internet; casa,"1.300,00"`;
  assert.equal(run(comma).updates[0]!.after.amount, 1300);
  assert.throws(() => decodeCsv(Uint8Array.from([0x50, 0x4b, 3, 4]).buffer), /xlsx/);
});

test("sem coluna Código é recusado; código repetido ou desconhecido vira erro", () => {
  assert.throws(() => parseSheet("Descrição;Valor\nA;1"), /Código/);
  const line = csv.split("\r\n")[1]!;
  assert.equal(run(`${csv}\r\n${line}`).problems.length, 2);
  assert.equal(run(csv, [second, card]).problems.length, 1);
});

test("cartão: vencimento segue a fatura", () => {
  const moved = run(csv.replace("01/12/2026;17/12/2026", "10/12/2026;17/12/2026"));
  assert.equal(moved.updates[0]!.after.due_date, "2027-01-17");
  assert.match(run(csv.replace("17/12/2026", "20/12/2026")).problems[0]!.message, /fatura/);
  const other = run(csv.replace(";Cartão;Inter;", ";Cartão;nubank;"));
  assert.equal(other.updates[0]!.after.card_id, "nubank");
});

test("voltar para pendente limpa a data de pagamento", () => {
  const plan = run(csv.replace(";Pago;04/12/2026", ";Pendente;04/12/2026"));
  assert.equal(plan.updates[0]!.after.paid_on, null);
});

test("código vazio cria; igual a um existente é sinalizado", () => {
  const add = ";Padaria;12,50;Despesa;Alimentação;Pix;;;30/12/2026;;;;";
  const plan = run(`${csv}\r\n${add}\r\n${add}`);
  assert.deepEqual(
    plan.creates.map((c) => c.duplicate),
    [false, true],
  );
  assert.equal(plan.creates[0]!.value.due_date, "2026-12-30");
  assert.equal(plan.creates[0]!.value.payment_source, "Conta principal");
});

test("valores inválidos não são importados", () => {
  assert.match(run(csv.replace("Moradia", "Xyz")).problems[0]!.message, /não existe/);
  assert.match(run(csv.replace("Moradia", "Salário")).problems[0]!.message, /despesa/);
  assert.match(run(csv.replace("1234,50", "-5")).problems[0]!.message, /Valor/);
  assert.equal(parseSheetDate("31/02/2026"), null);
  assert.equal(parseSheetDate("1/2/26"), "2026-02-01");
});

test("recorrência indefinida não aceita dois vencimentos iguais", () => {
  const rows = [base, second].map((t) => ({
    ...t,
    parent_id: base.id,
    recurrence: "indefinite",
  }));
  const plan = run(toCSV(rows, demoCards).replace("05/01/2027", "05/12/2026"), rows);
  assert.match(plan.problems[0]!.message, /recorrência/);
});
