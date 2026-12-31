import { Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { useFinance } from "./finance-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { foldName } from "@/lib/categories";
import type { Split } from "@/lib/finance-data";
import { equalPart, MAX_PEOPLE, PERSON_MAX, splitPeople } from "@/lib/splits";

type PersonDraft = {
  person: string;
  amount: string;
  received_on: string | null;
  received_at: string | null;
};
export type SplitDraft = { equal: boolean; people: PersonDraft[] };

const blank = (): PersonDraft => ({ person: "", amount: "", received_on: null, received_at: null });
const cents = (value: number) => Math.round(value * 100);

export function draftFrom(splits: Split[] | null | undefined, total: number): SplitDraft | null {
  if (!splits?.length) return null;
  const part = equalPart(total, splits.length);
  return {
    equal: splits.every((s) => cents(s.amount) === cents(part) && !s.received_on),
    people: splits.map((s) => ({ ...s, amount: String(s.amount) })),
  };
}

const amountOf = (draft: SplitDraft, person: PersonDraft, total: number) =>
  draft.equal ? equalPart(total, draft.people.length) : Number(person.amount);

/** Confere a divisão e devolve o que será salvo, ou a mensagem para corrigir. */
export function resolveSplit(
  draft: SplitDraft | null,
  total: number,
): { splits: Split[] | null; error: string } {
  if (!draft) return { splits: null, error: "" };
  const fail = (error: string) => ({ splits: null, error });
  const splits: Split[] = [];
  const names = new Set<string>();
  for (const p of draft.people) {
    const person = p.person.replace(/\s+/g, " ").trim();
    if (!person) return fail("Informe o nome de quem vai dividir.");
    if (names.has(foldName(person))) return fail(`${person} aparece duas vezes na divisão.`);
    names.add(foldName(person));
    const amount = cents(amountOf(draft, p, total)) / 100;
    if (!Number.isFinite(amount) || amount <= 0) return fail(`Informe a parte de ${person}.`);
    splits.push({ person, amount, received_on: p.received_on, received_at: p.received_at });
  }
  if (splits.reduce((sum, s) => sum + cents(s.amount), 0) > cents(total))
    return fail("A soma das partes passa do valor do lançamento.");
  return { splits, error: "" };
}

export function SplitEditor({
  draft,
  onChange,
  total,
  installments,
  nextCount,
  applyNext,
  onApplyNext,
}: {
  draft: SplitDraft | null;
  onChange: (draft: SplitDraft | null) => void;
  total: number;
  installments: number;
  nextCount: number;
  applyNext: boolean;
  onApplyNext: (value: boolean) => void;
}) {
  const { transactions, money, hideValues } = useFinance();
  const known = useMemo(() => splitPeople(transactions), [transactions]);
  const locked = !!draft?.people.some((p) => p.received_on);
  const others = draft
    ? draft.people.reduce((sum, p) => sum + (cents(amountOf(draft, p, total)) || 0), 0) / 100
    : 0;
  const own = (cents(total) - cents(others)) / 100;
  const edit = (index: number, change: Partial<PersonDraft>) =>
    draft &&
    onChange({
      ...draft,
      people: draft.people.map((p, i) => (i === index ? { ...p, ...change } : p)),
    });
  const setEqual = (equal: boolean) =>
    draft &&
    onChange({
      equal,
      // ao passar para valor livre, começa pelo que estava na tela
      people: draft.people.map((p) => ({
        ...p,
        amount: total > 0 ? String(amountOf(draft, p, total) || "") : p.amount,
      })),
    });

  return (
    <div className="rounded-2xl border border-glass-border bg-glass p-3 sm:p-4">
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="text-sm font-medium">
          Dividir com alguém
          <span className="block text-xs font-normal text-muted-foreground">
            Você paga e cobra a parte das outras pessoas
          </span>
        </span>
        <Switch
          aria-label="Dividir com alguém"
          checked={!!draft}
          disabled={locked}
          onCheckedChange={(on) => onChange(on ? { equal: true, people: [blank()] } : null)}
        />
      </label>
      {draft && (
        <div className="mt-3 space-y-3">
          {!locked && (
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={draft.equal ? "default" : "glass"}
                aria-pressed={draft.equal}
                onClick={() => setEqual(true)}
              >
                Partes iguais
              </Button>
              <Button
                type="button"
                variant={draft.equal ? "glass" : "default"}
                aria-pressed={!draft.equal}
                onClick={() => setEqual(false)}
              >
                Definir valores
              </Button>
            </div>
          )}
          {draft.people.map((p, i) => (
            <div key={i}>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-2">
                <Input
                  aria-label={`Pessoa ${i + 1}`}
                  placeholder="Nome"
                  list="split-people"
                  autoComplete="off"
                  maxLength={PERSON_MAX}
                  value={p.person}
                  disabled={!!p.received_on}
                  onChange={(e) => edit(i, { person: e.target.value })}
                />
                {draft.equal ? (
                  <span className="text-right text-sm tabular-nums">
                    {money(total > 0 ? amountOf(draft, p, total) : 0)}
                  </span>
                ) : (
                  <Input
                    aria-label={`Parte da pessoa ${i + 1}`}
                    placeholder="0,00"
                    type={hideValues ? "password" : "number"}
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    value={p.amount}
                    disabled={!!p.received_on}
                    onChange={(e) => edit(i, { amount: e.target.value })}
                  />
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="glass"
                  className="size-9"
                  aria-label={`Remover pessoa ${i + 1}`}
                  disabled={!!p.received_on || draft.people.length === 1}
                  onClick={() =>
                    onChange({ ...draft, people: draft.people.filter((_, x) => x !== i) })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              {p.received_on && (
                <p className="mt-1 text-xs text-success">
                  Já recebido. Para alterar, desfaça em Relatórios, A receber.
                </p>
              )}
            </div>
          ))}
          <datalist id="split-people">
            {known.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {draft.people.length < MAX_PEOPLE && (
            <Button
              type="button"
              variant="glass"
              size="sm"
              className="min-h-10"
              onClick={() => onChange({ ...draft, people: [...draft.people, blank()] })}
            >
              <Plus />
              Adicionar pessoa
            </Button>
          )}
          {total > 0 && (
            <p className={`text-sm ${own < 0 ? "text-danger" : "text-muted-foreground"}`}>
              {own < 0 ? (
                "A soma das partes passa do valor do lançamento."
              ) : (
                <>
                  Sua parte: <strong className="text-foreground">{money(own)}</strong> · A receber:{" "}
                  <strong className="text-foreground">{money(others)}</strong>
                  {installments > 1 && `, em ${installments} parcelas`}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {nextCount > 0 && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-4 shrink-0"
            checked={applyNext}
            onChange={(e) => onApplyNext(e.target.checked)}
          />
          {draft
            ? `Dividir igual nos próximos ${nextCount} da série`
            : `Tirar a divisão também dos próximos ${nextCount} da série`}
        </label>
      )}
    </div>
  );
}
