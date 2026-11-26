import { describe, expect, it } from "bun:test";
import { matchesRecipient, normalizeRecipient, recipientNames, summarizeTotals, totalsByRecipient } from "./recipients";

const row = (amount: number, recipient: string | null, transaction_type = "expense") => ({ amount, recipient, transaction_type });

describe("destinatários", () => {
  it("normaliza espaços e vazio vira null", () => {
    expect(normalizeRecipient("  João   da Silva ")).toBe("João da Silva");
    expect(normalizeRecipient("   ")).toBeNull();
    expect(normalizeRecipient(undefined)).toBeNull();
  });
  it("busca sem acento e sem caixa", () => {
    expect(matchesRecipient("Barbearia do João", "joao")).toBe(true);
    expect(matchesRecipient("Barbearia do João", "mercado")).toBe(false);
    expect(matchesRecipient(null, "joao")).toBe(false);
    expect(matchesRecipient(null, "")).toBe(true);
  });
  it("lista nomes sem repetir", () => {
    expect(recipientNames([row(1, "Zaffari"), row(1, "zaffari"), row(1, "Ana"), row(1, null)])).toEqual(["Ana", "Zaffari"]);
  });
  it("soma em centavos", () => {
    expect(summarizeTotals([row(0.1, "A"), row(0.2, "A"), row(50, "A", "income")])).toEqual({ expense: 0.3, income: 50, count: 3 });
  });
  it("agrupa por destinatário, maior despesa primeiro", () => {
    const totals = totalsByRecipient([row(10, "Ana"), row(30, "Zaffari"), row(5, "ana"), row(99, null)]);
    expect(totals.map((t) => [t.name, t.expense, t.count])).toEqual([["Zaffari", 30, 1], ["Ana", 15, 2]]);
  });
});
