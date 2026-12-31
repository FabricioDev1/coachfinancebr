import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { matchesRecipient, normalizeRecipient, recipientNames, summarizeTotals, totalsByRecipient } from "./recipients";

const row = (amount: number, recipient: string | null, transaction_type = "expense") => ({ amount, recipient, transaction_type });

describe("destinatários", () => {
  it("normaliza espaços e vazio vira null", () => {
    assert.equal(normalizeRecipient("  João   da Silva "), "João da Silva");
    assert.equal(normalizeRecipient("   "), null);
    assert.equal(normalizeRecipient(undefined), null);
  });
  it("busca sem acento e sem caixa", () => {
    assert.equal(matchesRecipient("Barbearia do João", "joao"), true);
    assert.equal(matchesRecipient("Barbearia do João", "mercado"), false);
    assert.equal(matchesRecipient(null, "joao"), false);
    assert.equal(matchesRecipient(null, ""), true);
  });
  it("lista nomes sem repetir", () => {
    assert.deepEqual(recipientNames([row(1, "Zaffari"), row(1, "zaffari"), row(1, "Ana"), row(1, null)]), ["Ana", "Zaffari"]);
  });
  it("soma em centavos", () => {
    assert.deepEqual(summarizeTotals([row(0.1, "A"), row(0.2, "A"), row(50, "A", "income")]), { expense: 0.3, income: 50, count: 3 });
  });
  it("agrupa por destinatário, maior despesa primeiro", () => {
    const totals = totalsByRecipient([row(10, "Ana"), row(30, "Zaffari"), row(5, "ana"), row(99, null)]);
    assert.deepEqual(totals.map((t) => [t.name, t.expense, t.count]), [["Zaffari", 30, 1], ["Ana", 15, 2]]);
  });
});
