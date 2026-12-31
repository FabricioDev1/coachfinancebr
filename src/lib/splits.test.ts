import { test } from "node:test";
import { strict as assert } from "node:assert";
import { currentBalance } from "./balance";
import { cardSummary, monthSummary, sumMoney } from "./finance-calc";
import type { FinanceTransaction, Split } from "./finance-data";
import { billsReport, dailyReport, monthReport } from "./reports";
import {
  allocateSplits,
  chargeMessage,
  equalPart,
  markReceived,
  ownShare,
  readSplits,
  receivablesReport,
  scaleSplits,
  splitProblem,
} from "./splits";
import { extendIndefinite, transactionRows } from "./transaction-series";

const part = (person: string, amount: number, received_on: string | null = null): Split => ({
  person,
  amount,
  received_on,
  received_at: received_on ? `${received_on}T15:00:00Z` : null,
});
const tx = (extra: Partial<FinanceTransaction>): FinanceTransaction => ({
  id: "x",
  parent_id: null,
  card_id: null,
  description: "Mercado",
  amount: 200,
  transaction_type: "expense",
  issue_date: "2026-12-10",
  due_date: "2026-12-10",
  payment_method: "pix",
  payment_source: "Conta principal",
  category: "Alimentação",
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
  name: "C",
  credit_limit: 1000,
  closing_day: 8,
  due_day: 17,
  color: "brand",
};

test("spending counts only the user's share; card, bills and cash use the full amount", () => {
  const t = tx({
    card_id: "c",
    payment_method: "credit",
    status: "pending",
    splits: [part("João", 100)],
  });
  const s = monthSummary([], [t], "2026-12", "2026-12-05");
  assert.equal(s.expenses, 100);
  assert.deepEqual(s.byCategory, [{ category: "Alimentação", value: 100 }]);
  assert.equal(s.canSpend, -200);
  assert.equal(cardSummary(card, [t], "2026-12").invoiceTotal, 200);
  assert.equal(cardSummary(card, [t], "2026-12").usedLimit, 200);
  assert.equal(billsReport([t], [card], "2026-12-05").week[0]?.total, 200);
  assert.equal(monthReport([t], [card], "2026-12").total, 100);
  assert.equal(dailyReport([t], [], "2026-12-10").monthTotal, 100);
});

test("money returned goes back to what is available, never to income", () => {
  const t = tx({ splits: [part("João", 100, "2026-12-20")] });
  const s = monthSummary([], [t], "2026-12", "2026-12-28");
  assert.equal(s.receivedIncome, 0);
  assert.equal(s.expenses, 100);
  assert.equal(s.availableNow, -100);
  assert.equal(s.canSpend, -100);
});

test("balance: only what was returned after the adjustment counts", () => {
  const snapshot = {
    id: "s",
    amount: 1000,
    calculated: null,
    balance_date: "2026-12-15",
    created_at: "2026-12-15T12:00:00Z",
  };
  const balance = (splits: Split[]) =>
    currentBalance([snapshot], [tx({ paid_on: "2026-12-10", splits })], []);
  assert.equal(balance([part("João", 100)]), 1000);
  assert.equal(balance([part("João", 100, "2026-12-20")]), 1100);
  assert.equal(balance([part("João", 100, "2026-12-14")]), 1000);
  assert.equal(balance([part("João", 100, "2026-12-15")]), 1100);
});

test("installments share the split and every installment closes", () => {
  const rows = transactionRows(
    tx({ amount: 300, installment_count: 3, status: "pending", splits: [part("João", 150)] }),
    [],
  );
  assert.deepEqual(
    rows.map((r) => r.splits?.[0]?.amount),
    [50, 50, 50],
  );
  for (const [amount, people] of [
    [100, [33.33, 33.33]],
    [3, [2.99]],
    [100.01, [100.01]],
    [0.05, [0.01, 0.02]],
    [999.99, [1, 333.33, 500]],
  ] as const) {
    for (const n of [2, 3, 7, 12]) {
      const cents = Math.round(amount * 100);
      const base = Math.floor(cents / n);
      const amounts = Array.from(
        { length: n },
        (_, i) => (base + (i === n - 1 ? cents - base * n : 0)) / 100,
      );
      const result = allocateSplits(
        people.map((p, i) => part(`P${i}`, p)),
        amounts,
      );
      result.forEach((splits, i) =>
        assert.ok(sumMoney(splits ?? []) <= amounts[i]!, `${amount}/${n}`),
      );
      people.forEach((p, i) =>
        assert.equal(
          sumMoney(result.flatMap((s) => s ?? []).filter((s) => s.person === `P${i}`)),
          p,
        ),
      );
    }
  }
});

test("recurring: each month repeats the split, without copying the receipt", () => {
  const rows = transactionRows(
    tx({ recurrence: "monthly", recurrence_months: 3, splits: [part("Ana", 80, "2026-12-11")] }),
    [],
  );
  assert.deepEqual(
    rows.map((r) => [r.splits?.[0]?.amount, r.splits?.[0]?.received_on]),
    [
      [80, "2026-12-11"],
      [80, null],
      [80, null],
    ],
  );
  const old = transactionRows(
    tx({
      recurrence: "indefinite",
      issue_date: "2026-01-10",
      due_date: "2026-01-10",
      splits: [part("Ana", 80, "2026-01-11")],
    }),
    [],
  );
  const added = extendIndefinite(old, "2026-12-31").flat();
  assert.ok(added.length > 0);
  assert.ok(added.every((r) => r.splits?.[0]?.amount === 80 && !r.splits[0].received_on));
});

test("validation, equal parts and scaling", () => {
  assert.equal(equalPart(100, 2), 33.33);
  assert.equal(ownShare(tx({ amount: 100, splits: [part("A", 33.33), part("B", 33.33)] })), 33.34);
  assert.equal(ownShare(tx({ transaction_type: "income", splits: [part("A", 10)] })), 200);
  assert.throws(() => transactionRows(tx({ splits: [part("A", 200.01)] }), []));
  assert.ok(splitProblem(tx({ amount: 50, splits: [part("A", 100)] })));
  assert.equal(splitProblem(tx({ splits: [part("A", 200)] })), "");
  assert.equal(scaleSplits([part("A", 50, "2026-12-01")], 100, 200)?.[0]?.amount, 100);
  assert.equal(scaleSplits([part("A", 50, "2026-12-01")], 100, 100)?.[0]?.received_on, null);
  assert.equal(
    readSplits([
      { person: "", amount: 1 },
      { person: "A", amount: "x" },
    ]),
    null,
  );
  assert.equal(readSplits({}), null);
});

test("receivables: groups by person and by due date; undo returns it", () => {
  const rows = [
    tx({ id: "1", splits: [part("João", 100), part("Ana", 20)] }),
    tx({ id: "2", due_date: "2026-12-31", splits: [part("joao", 30)] }),
    tx({
      id: "3",
      due_date: "2027-01-17",
      installment_number: 2,
      installment_count: 3,
      splits: [part("João", 50)],
    }),
    tx({ id: "4", splits: [part("Ana", 10, "2026-12-12")] }),
  ];
  const r = receivablesReport(rows, "2026-12-31");
  assert.deepEqual([r.total, r.overdue, r.month, r.future], [200, 120, 30, 50]);
  assert.deepEqual(
    r.people.map((p) => [p.name, p.total, p.now]),
    [
      ["João", 180, 130],
      ["Ana", 20, 20],
    ],
  );
  assert.equal(r.received.length, 1);
  const text = chargeMessage(r.people[0]!, (v) => `R$ ${v}`);
  assert.ok(text.includes("• Mercado: R$ 100 (venceu em 10/12/2026)"));
  assert.ok(text.includes("• Mercado: R$ 30 (vence em 31/12/2026)"));
  assert.ok(text.includes("• Mercado: parcela 2/3 de R$ 50 (vence em 17/01/2027)"));
  assert.ok(text.endsWith("*Total: R$ 180*"));
  const paid = markReceived(rows[0]!.splits, "joão", "2026-12-31", "2026-12-31T12:00:00Z");
  assert.deepEqual(
    paid.map((s) => s.received_on),
    ["2026-12-31", null],
  );
  assert.deepEqual(
    markReceived(paid, "João", null, "").map((s) => s.received_at),
    [null, null],
  );
});

test("charge message: one line per purchase, with future installments and the next monthly bill", () => {
  const row = (series: string, n: number, due_date: string, extra: Partial<FinanceTransaction>) =>
    tx({ id: `${series}${n}`, parent_id: `${series}1`, description: series, due_date, ...extra });
  const installment = (series: string, n: number, due: string, amount: number, paid?: string) =>
    row(series, n, due, {
      installment_number: n,
      installment_count: 3,
      splits: [part("João", amount, paid ?? null)],
    });
  const monthly = (series: string, n: number, due: string) =>
    row(series, n, due, { recurrence: "indefinite", splits: [part("João", 20)] });
  const rows = [
    installment("TV", 1, "2026-11-17", 10),
    installment("TV", 2, "2026-12-17", 10),
    installment("TV", 3, "2027-01-17", 10.01),
    monthly("Luz", 1, "2026-12-20"),
    monthly("Luz", 2, "2027-01-20"),
    monthly("Luz", 3, "2027-02-20"),
    monthly("Gás", 1, "2026-12-31"),
    monthly("Gás", 2, "2027-01-31"),
    installment("Geladeira", 1, "2026-12-18", 50, "2026-12-18"),
    installment("Geladeira", 2, "2027-01-18", 50),
    installment("Geladeira", 3, "2027-02-18", 50),
    monthly("Netflix", 1, "2027-01-21"),
    monthly("Netflix", 2, "2027-02-21"),
  ];
  const [joao] = receivablesReport(rows, "2026-12-31").people;
  assert.equal(
    chargeMessage(joao!, (v) => `R$ ${v}`),
    [
      "Oi, João! Segue a sua parte das despesas que dividimos:",
      "",
      "• TV: faltam 3 de 3 parcelas = R$ 30.01 (atraso desde 17/11/2026, próxima em 17/01/2027)",
      "• Luz: 2 meses de R$ 20 = R$ 40 (atraso desde 20/12/2026, próxima em 20/01/2027)",
      "• Gás: R$ 20 por mês (próxima em 31/12/2026)",
      "• Geladeira: faltam 2 de 3 parcelas de R$ 50 = R$ 100 (próxima em 18/01/2027)",
      "• Netflix: R$ 20 por mês (próxima em 21/01/2027)",
      "",
      "*Total: R$ 210.01*",
    ].join("\n"),
  );
});
