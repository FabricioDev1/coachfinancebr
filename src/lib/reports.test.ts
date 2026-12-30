import { test } from "node:test";
import { strict as assert } from "node:assert";
import { monthSummary } from "./finance-calc";
import type { FinanceIncome, FinanceTransaction } from "./finance-data";
import {
  billsReport,
  change,
  commitmentsReport,
  dailyReport,
  historyReport,
  monthReport,
} from "./reports";

let n = 0;
const tx = (extra: Partial<FinanceTransaction>): FinanceTransaction => ({
  id: `t${n++}`,
  parent_id: null,
  card_id: null,
  description: "x",
  amount: 10,
  transaction_type: "expense",
  issue_date: "2026-12-29",
  due_date: "2026-12-29",
  payment_method: "pix",
  payment_source: "Conta",
  category: "Outros",
  status: "paid",
  installment_number: 1,
  installment_count: 1,
  recurrence: "none",
  recurrence_months: null,
  recipient: null,
  ...extra,
});
const income: FinanceIncome = {
  id: "i",
  description: "Salário",
  amount: 1000,
  reference_month: "2026-12-01",
  received_date: null,
  status: "expected",
  is_reserve: false,
};
const card = {
  id: "c",
  name: "Inter",
  credit_limit: 1000,
  closing_day: 8,
  due_day: 17,
  color: "brand",
};
const on = (issue_date: string, amount: number, extra: Partial<FinanceTransaction> = {}) =>
  tx({ issue_date, due_date: issue_date, amount, ...extra });

test("day, week and month use the purchase date and ignore the future", () => {
  const r = dailyReport(
    [
      on("2026-12-29", 10),
      on("2026-12-23", 20),
      on("2026-12-22", 5),
      on("2026-12-30", 99),
      on("2026-11-29", 7),
      on("2026-11-30", 50),
      on("2026-12-29", 500, { transaction_type: "income" }),
    ],
    [income],
    "2026-12-29",
  );
  assert.deepEqual(
    [r.today.length, r.weekTotal, r.previousWeekTotal, r.monthTotal, r.lastMonthTotal],
    [1, 30, 5, 35, 7],
  );
  assert.deepEqual([r.days.length, r.days[0]?.total, r.days[6]?.total], [7, 20, 10]);
});
test("per day never exceeds what is left, and is zero when over budget", () => {
  const r = dailyReport([on("2026-12-01", 900)], [income], "2026-12-29");
  assert.deepEqual([r.canSpend, r.daysLeft, r.perDay], [100, 3, 33.33]);
  assert.equal(dailyReport([on("2026-12-01", 1200)], [income], "2026-12-31").perDay, 0);
});
test("last day of a long month compares with the whole shorter month", () => {
  assert.equal(dailyReport([on("2026-11-30", 7)], [], "2026-12-31").lastMonthTotal, 7);
});
test("month groups add up to the overview total", () => {
  const all = [
    on("2026-12-02", 33.33, { category: "Lazer" }),
    on("2026-12-03", 0.1, { category: "Saúde", recipient: "Panvel" }),
    on("2026-12-04", 0.2, { category: "Saúde", recipient: "PANVEL" }),
    on("2026-11-04", 10, { category: "Saúde" }),
    tx({
      card_id: "c",
      payment_method: "credit",
      issue_date: "2026-11-20",
      due_date: "2026-12-17",
      amount: 40,
    }),
  ];
  const r = monthReport(all, [card], "2026-12");
  const expected = monthSummary([], all, "2026-12", "2026-12-29").expenses;
  for (const groups of [r.categories, r.places, r.methods])
    assert.equal(Math.round(groups.reduce((s, g) => s + g.total * 100, 0)) / 100, expected);
  assert.equal(r.places.find((p) => p.name === "Panvel")?.total, 0.3);
  assert.equal(r.methods[0]?.name, "Cartão Inter");
  assert.deepEqual(r.biggestRise, { name: "Outros", value: 40 });
  assert.equal(monthReport(all, [card], "2026-11").biggestRise, null);
});
test("open bills: card purchases become one invoice; paid ones leave", () => {
  const buy = { card_id: "c", payment_method: "credit", due_date: "2027-01-05", status: "pending" };
  const r = billsReport(
    [
      tx({ ...buy, amount: 10 }),
      tx({ ...buy, amount: 15 }),
      tx({ due_date: "2026-12-20", status: "pending" }),
      tx({ due_date: "2027-01-28", status: "pending" }),
      tx({ due_date: "2027-02-28", status: "pending" }),
      tx({}),
    ],
    [card],
    "2026-12-29",
  );
  assert.deepEqual(
    r.week.map((b) => [b.name, b.total]),
    [["Fatura Inter", 25]],
  );
  assert.deepEqual([r.overdue.length, r.month.length], [1, 1]);
});
test("installments left and recurring bills", () => {
  const part = (i: number, status: string) =>
    tx({
      parent_id: "p",
      installment_number: i,
      installment_count: 3,
      due_date: `2026-1${i - 1}-10`,
      status,
      amount: 50,
    });
  const r = commitmentsReport(
    [
      part(1, "paid"),
      part(2, "pending"),
      part(3, "pending"),
      tx({ recurrence: "monthly", amount: 30 }),
      tx({ recurrence: "monthly", amount: 30, due_date: "2027-01-29" }),
    ],
    "2026-12",
  );
  assert.deepEqual(
    [r.plans.length, r.plans[0]?.left, r.plansTotal, r.plans[0]?.lastDate],
    [1, 2, 100, "2026-12-10"],
  );
  assert.equal(r.recurringTotal, 30);
});
test("history starts at the first month with data", () => {
  const r = historyReport([on("2026-11-02", 5)], [income], "2026-12", "2026-12-29");
  assert.deepEqual(
    r.map((m) => [m.month, m.left]),
    [
      ["2026-11", -5],
      ["2026-12", 1000],
    ],
  );
  assert.deepEqual([change(150, 100), change(10, 0)], [50, null]);
});
