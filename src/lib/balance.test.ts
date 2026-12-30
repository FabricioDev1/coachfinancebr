import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  currentBalance,
  latestSnapshot,
  parseBalance,
  spendable,
  stampPayment,
  stampReceipt,
  type BalanceSnapshot,
} from "./balance";
import type { FinanceIncome, FinanceTransaction } from "./finance-data";

const snap = (extra: Partial<BalanceSnapshot> = {}): BalanceSnapshot => ({
  id: "s",
  amount: 1000,
  calculated: null,
  balance_date: "2026-12-29",
  created_at: "2026-12-29T15:00:00+00:00",
  ...extra,
});
const tx = (extra: Partial<FinanceTransaction>): FinanceTransaction => ({
  id: "x",
  parent_id: null,
  card_id: null,
  description: "x",
  amount: 10,
  transaction_type: "expense",
  issue_date: "2026-12-20",
  due_date: "2026-12-20",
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
const inc = (extra: Partial<FinanceIncome>): FinanceIncome => ({
  id: "i",
  description: "i",
  amount: 100,
  reference_month: "2026-12-01",
  received_date: null,
  status: "received",
  is_reserve: false,
  ...extra,
});
const later = "2026-12-29T18:00:00.5+00:00";
const before = "2026-12-29T14:00:00+00:00";

test("no balance informed yet", () => assert.equal(currentBalance([], [tx({})], []), null));
test("only what was paid after the adjustment changes the balance", () => {
  const b = (t: FinanceTransaction[], i: FinanceIncome[] = []) => currentBalance([snap()], t, i);
  assert.equal(b([tx({ paid_on: "2026-12-20", settled_at: before })]), 1000);
  assert.equal(b([tx({ paid_on: "2026-12-29", settled_at: before })]), 1000);
  assert.equal(b([tx({ paid_on: "2026-12-29", settled_at: later })]), 990);
  assert.equal(b([tx({ due_date: "2026-12-01", paid_on: "2026-12-30", settled_at: later })]), 990);
  // esquecido: lançado depois, mas pago antes do ajuste
  assert.equal(b([tx({ paid_on: "2026-12-27", settled_at: later })]), 1000);
  assert.equal(b([tx({ status: "pending", paid_on: null })]), 1000);
  assert.equal(
    b([
      tx({ transaction_type: "income", amount: 0.1, paid_on: "2026-12-30" }),
      tx({ transaction_type: "income", amount: 0.2, paid_on: "2026-12-30" }),
    ]),
    1000.3,
  );
  assert.equal(
    b(
      [],
      [
        inc({ received_date: "2026-12-30" }),
        inc({ received_date: "2026-12-05", settled_at: before }),
        inc({ received_date: "2026-12-30", is_reserve: true }),
        inc({ status: "expected" }),
      ],
    ),
    1100,
  );
});
test("latest adjustment wins; undo returns to the previous one", () => {
  const old = snap({
    id: "a",
    amount: 50,
    balance_date: "2026-12-01",
    created_at: "2026-12-01T12:00:00Z",
  });
  const paid = [tx({ paid_on: "2026-12-10", settled_at: "2026-12-10T12:00:00Z" })];
  assert.equal(latestSnapshot([snap(), old])?.id, "s");
  assert.equal(currentBalance([snap({ amount: 0 }), old], paid, []), 0);
  assert.equal(currentBalance([old], paid, []), 40);
});
test("what is left until the end of the month includes overdue bills", () => {
  const open = (due_date: string, amount: number) => tx({ status: "pending", due_date, amount });
  assert.equal(
    spendable(
      1000,
      [
        open("2026-11-10", 100),
        open("2026-12-31", 200),
        open("2027-01-01", 400),
        tx({ amount: 999 }),
      ],
      [
        inc({ status: "expected", amount: 50 }),
        inc({ status: "expected", amount: 70, is_reserve: true }),
      ],
      "2026-12",
    ),
    750,
  );
});
test("typed values", () => {
  for (const [text, value] of [
    ["1.250,00", 1250],
    ["1250,5", 1250.5],
    ["1250.55", 1250.55],
    ["R$ 1.234.567,89", 1234567.89],
    ["-30", -30],
    ["0", 0],
    ["1.250", 1250],
    ["", null],
    ["abc", null],
    ["1,2,3", null],
    ["12.34.5", null],
  ] as const)
    assert.equal(parseBalance(text), value, text);
});
test("demo stamps follow the database rule", () => {
  const stamp = (n: FinanceTransaction, p?: FinanceTransaction) =>
    stampPayment(n, p, "2026-12-29", later);
  assert.equal(stamp(tx({ due_date: "2099-01-01" })).paid_on, "2026-12-29");
  assert.equal(stamp(tx({})).paid_on, "2026-12-20");
  assert.equal(stamp(tx({}), tx({ status: "pending" })).paid_on, "2026-12-29");
  const edited = stamp(
    tx({ paid_on: "2026-12-02" }),
    tx({ paid_on: "2026-12-01", settled_at: before }),
  );
  assert.deepEqual([edited.paid_on, edited.settled_at], ["2026-12-02", before]);
  assert.equal(stamp(tx({ status: "pending", paid_on: "2026-12-01" })).paid_on, null);
  assert.equal(stampReceipt(inc({}), inc({ settled_at: before }), later).settled_at, before);
});
