import { useMemo, useRef, useState, type ReactNode } from "react";
import { FileUp, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { categoriesFor } from "@/lib/categories";
import { formatDateBR } from "@/lib/dates";
import { decodeOfx, OFX_MAX_BYTES, parseOfx, type OfxStatement } from "@/lib/ofx";
import {
  describeEntry,
  entryToTransaction,
  keywords,
  looksNeutral,
  noDecisions,
  reconcile,
  sharedWords,
  suggestCategory,
  type AppRow,
  type BankEntry,
  type Decisions,
  type Pair,
  type Scope,
} from "@/lib/reconcile";
import { useFinance } from "./finance-provider";

type View = "missing" | "possible" | "appOnly" | "matched" | "other";
type Edit = { checked?: boolean; description?: string; category?: string };

const selectClass =
  "h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm";
const rowClass = "rounded-xl border border-glass-border bg-glass p-3 text-sm";

export function OfxImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [file, setFile] = useState<{ name: string; statements: OfxStatement[] } | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const statement = file?.statements[index];

  async function read(selected: File | undefined) {
    if (!selected) return;
    setError("");
    try {
      if (selected.size > OFX_MAX_BYTES) throw new Error("O arquivo passa de 5 MB.");
      const statements = parseOfx(decodeOfx(await selected.arrayBuffer()));
      setFile({ name: selected.name, statements });
      setIndex(0);
    } catch (e) {
      setFile(null);
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] flex-col gap-4 overflow-y-auto overscroll-contain border-glass-border bg-background/95 p-4 text-foreground backdrop-blur-2xl sm:max-w-3xl sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Conferir com o extrato</DialogTitle>
          <DialogDescription>
            Compare o arquivo OFX do banco com seus lançamentos. Nada é salvo sem você confirmar.
          </DialogDescription>
        </DialogHeader>
        {/* sem "accept": o iPhone desabilita arquivos .ofx quando há filtro de tipo */}
        <input
          ref={input}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-label="Arquivo OFX"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            className="min-h-11"
            variant={file ? "glass" : "default"}
            onClick={() => input.current?.click()}
          >
            <FileUp />
            {file ? "Trocar arquivo" : "Escolher arquivo OFX"}
          </Button>
          {file && (
            <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{file.name}</p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {!file && (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>
              No app ou site do seu banco, abra o extrato ou a fatura e procure a opção de exportar
              em OFX (às vezes chamada de “Money” ou “gerenciador financeiro”).
            </p>
            <p className="flex gap-2">
              <ShieldCheck className="size-4 shrink-0 text-success" />O arquivo é lido somente neste
              aparelho e não é enviado nem guardado.
            </p>
          </div>
        )}
        {file && file.statements.length > 1 && (
          <label className="space-y-1 text-xs text-muted-foreground">
            Extrato dentro do arquivo
            <select
              className={selectClass}
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {file.statements.map((s, i) => (
                <option className="bg-background" key={i} value={i}>
                  {s.kind === "card" ? "Cartão" : "Conta"} {s.org}
                  {s.accountEnd ? ` final ${s.accountEnd}` : ""} ({s.entries.length} itens)
                </option>
              ))}
            </select>
          </label>
        )}
        {file && statement && (
          <StatementReview key={`${file.name}-${index}`} statement={statement} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StatementReview({ statement }: { statement: OfxStatement }) {
  const finance = useFinance();
  const { cards, transactions, incomes, categories, money } = finance;
  const sources = useMemo(
    () =>
      [
        ...new Set(
          transactions
            .filter((t) => !t.card_id && t.payment_method !== "cash")
            .map((t) => t.payment_source),
        ),
      ].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [transactions],
  );
  const orgWords = keywords(statement.org);
  const [scopeKey, setScopeKey] = useState(() => {
    if (statement.kind === "account") return "account:";
    const guess =
      cards.find((c) => sharedWords(keywords(c.name), orgWords) > 0) ??
      (cards.length === 1 ? cards[0] : undefined);
    return guess ? `card:${guess.id}` : "";
  });
  const [decisions, setDecisions] = useState<Decisions>(noDecisions);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [view, setView] = useState<View>("missing");
  const [busy, setBusy] = useState(false);

  const scope = useMemo<Scope | null>(() => {
    if (scopeKey.startsWith("card:")) return { type: "card", cardId: scopeKey.slice(5) };
    if (scopeKey.startsWith("account:"))
      return { type: "account", source: scopeKey.slice(8) || null };
    return null;
  }, [scopeKey]);
  const result = useMemo(
    () => scope && reconcile(statement, scope, { cards, transactions, incomes }, decisions),
    [statement, scope, cards, transactions, incomes, decisions],
  );
  const defaults = useMemo(
    () =>
      new Map(
        statement.entries.map((e) => [
          e.id,
          {
            checked: !looksNeutral(e.memo),
            description: describeEntry(e).description,
            category: suggestCategory(e, transactions, categories),
          },
        ]),
      ),
    // as sugestões não mudam enquanto a pessoa revisa
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [statement],
  );
  const formOf = (id: string) => ({
    checked: false,
    description: "",
    category: "Outros",
    ...defaults.get(id),
    ...edits[id],
  });
  const edit = (id: string, value: Edit) =>
    setEdits((all) => ({ ...all, [id]: { ...all[id], ...value } }));

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    try {
      toast.success(await action());
    } catch (e) {
      const known = e instanceof Error && /^(Informe|Selecione|Aguarde)/.test(e.message);
      toast.error(known ? (e as Error).message : "Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const picker = (
    <label className="block space-y-1 text-xs text-muted-foreground">
      Comparar com
      <select
        className={selectClass}
        value={scopeKey}
        onChange={(e) => {
          setScopeKey(e.target.value);
          setDecisions(noDecisions);
        }}
      >
        {!scopeKey && (
          <option className="bg-background" value="">
            Selecione o cartão
          </option>
        )}
        <option className="bg-background" value="account:">
          Todas as contas (Pix e débito)
        </option>
        {sources.map((s) => (
          <option className="bg-background" key={s} value={`account:${s}`}>
            Só a conta: {s}
          </option>
        ))}
        {cards.map((c) => (
          <option className="bg-background" key={c.id} value={`card:${c.id}`}>
            Cartão: {c.name}
          </option>
        ))}
      </select>
    </label>
  );
  if (!scope || !result)
    return (
      <div className="space-y-3">
        {picker}
        <p className="text-sm text-muted-foreground">
          {cards.length
            ? "Este arquivo é de um cartão. Escolha qual para comparar."
            : "Este arquivo é de um cartão. Cadastre o cartão na tela Cartões para comparar."}
        </p>
      </div>
    );

  const { matched, possible, missing, invoices, cardCredits, appOnly, period } = result;
  const selected = missing.filter((e) => formOf(e.id).checked);
  const selectedTotal = (direction: string) =>
    selected.filter((e) => e.direction === direction).reduce((s, e) => s + e.amount * 100, 0) / 100;
  const pendingPairs = scope.type === "account" ? matched.filter((p) => p.row.pending) : [];
  const accountSource =
    (scope.type === "account" && scope.source) ||
    sources.find((s) => sharedWords(keywords(s), orgWords) > 0) ||
    "Conta principal";
  const views: { key: View; label: string; count: number }[] = [
    { key: "missing", label: "Só no banco", count: missing.length },
    { key: "possible", label: "Para decidir", count: possible.length },
    { key: "appOnly", label: "Só no app", count: appOnly.length },
    { key: "matched", label: "Conferidos", count: matched.length },
    ...(invoices.length + cardCredits.length
      ? [
          {
            key: "other" as const,
            label: scope.type === "card" ? "Créditos" : "Faturas",
            count: invoices.length + cardCredits.length,
          },
        ]
      : []),
  ];
  const current = views.some((v) => v.key === view) ? view : "missing";

  const saveSelected = () =>
    run(async () => {
      const count = selected.length;
      await finance.addTransactions(
        selected.map((entry) =>
          entryToTransaction(
            entry,
            scope,
            { ...formOf(entry.id), source: accountSource },
            { cards, transactions },
          ),
        ),
      );
      return count === 1 ? "1 lançamento criado." : `${count} lançamentos criados.`;
    });

  const settle = () =>
    run(async () => {
      const count = pendingPairs.length;
      // cada item leva a data em que passou no banco
      const byDate = new Map<string, string[]>();
      for (const { row, entry } of pendingPairs) {
        if (row.kind === "transaction")
          byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), row.id]);
      }
      for (const [date, ids] of byDate) await finance.markManyPaid(ids, date);
      for (const { row, entry } of pendingPairs) {
        const income = row.kind === "income" && incomes.find((i) => i.id === row.id);
        if (!income) continue;
        const { id, ...value } = income;
        await finance.updateIncome(id, { ...value, status: "received", received_date: entry.date });
      }
      return count === 1 ? "Baixa feita em 1 item." : `Baixa feita em ${count} itens.`;
    });

  const accept = ({ entry, row }: Pair, fixAmount: boolean) =>
    run(async () => {
      if (fixAmount) {
        const item = transactions.find((t) => t.id === row.id);
        const income = incomes.find((i) => i.id === row.id);
        if (row.kind === "transaction" && item) {
          const { id, parent_id: _parent, installment_number: _number, ...value } = item;
          await finance.updateTransaction(id, { ...value, amount: entry.amount });
        } else if (row.kind === "income" && income) {
          const { id, ...value } = income;
          await finance.updateIncome(id, { ...value, amount: entry.amount });
        }
      }
      setDecisions((d) => ({ ...d, same: { ...d.same, [entry.id]: row.key } }));
      return fixAmount ? "Valor corrigido e item conferido." : "Item conferido.";
    });

  const empty: Record<View, string> = {
    missing: "Tudo que está no extrato já foi lançado.",
    possible: "Nenhuma dúvida para resolver.",
    appOnly: "Nenhum lançamento do período ficou fora do extrato.",
    matched: "Nenhum item conferido ainda.",
    other: "",
  };
  const count = views.find((v) => v.key === current)?.count ?? 0;

  return (
    <div className="space-y-4">
      {picker}
      <p className="text-xs text-muted-foreground">
        {statement.org && `${statement.org} · `}
        {period.start && `${formatDateBR(period.start)} a ${formatDateBR(period.end)} · `}
        {statement.entries.length} movimentações
        {statement.kind === "account" &&
          statement.balance !== null &&
          ` · Saldo no banco: ${money(statement.balance)}`}
      </p>
      {statement.unreadable > 0 && (
        <p className="text-xs text-warning">
          {statement.unreadable} linha(s) do arquivo sem data ou valor válido não foram comparadas.
        </p>
      )}
      <div role="group" aria-label="Resultado" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {views.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={v.key === current}
            onClick={() => setView(v.key)}
            className={`min-h-14 rounded-xl border px-3 py-2 text-left transition-colors ${v.key === current ? "border-accent/50 bg-glass-strong" : "border-glass-border bg-glass hover:bg-glass-strong"}`}
          >
            <strong className="block font-display text-lg leading-tight">{v.count}</strong>
            <span className="text-xs text-muted-foreground">{v.label}</span>
          </button>
        ))}
      </div>

      {count === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">{empty[current]}</p>
      )}

      {current === "missing" && missing.length > 0 && (
        <>
          <Hint>
            Estão no banco e não no app. Ajuste e marque o que deseja lançar. Investimentos e
            transferências entre contas vêm desmarcados.
          </Hint>
          <div className="flex gap-2">
            {[true, false].map((checked) => (
              <Button
                key={String(checked)}
                size="sm"
                variant="glass"
                onClick={() => missing.forEach((e) => edit(e.id, { checked }))}
              >
                {checked ? "Marcar todos" : "Desmarcar todos"}
              </Button>
            ))}
          </div>
          <ul className="space-y-2">
            {missing.map((entry) => {
              const form = formOf(entry.id);
              const kind = entry.direction === "in" ? "income" : "expense";
              return (
                <li key={entry.id} className={rowClass}>
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0"
                      checked={form.checked}
                      onChange={(e) => edit(entry.id, { checked: e.target.checked })}
                    />
                    <EntryText entry={entry} />
                  </label>
                  {form.checked && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Input
                        className="h-10"
                        aria-label={`Descrição de ${entry.memo}`}
                        maxLength={120}
                        value={form.description}
                        onChange={(e) => edit(entry.id, { description: e.target.value })}
                      />
                      <select
                        className={selectClass}
                        aria-label={`Categoria de ${entry.memo}`}
                        value={form.category}
                        onChange={(e) => edit(entry.id, { category: e.target.value })}
                      >
                        {categoriesFor(kind, categories).map((c) => (
                          <option className="bg-background" key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="sticky -bottom-4 -mx-4 border-t border-border bg-background px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:px-6">
            <Button
              className="min-h-11 w-full"
              disabled={busy || !selected.length}
              onClick={() => void saveSelected()}
            >
              {busy ? "Salvando..." : `Lançar selecionados (${selected.length})`}
            </Button>
            {selected.length > 0 && (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                Despesas {money(selectedTotal("out"))}
                {selectedTotal("in") > 0 && ` · Receitas ${money(selectedTotal("in"))}`}
              </p>
            )}
          </div>
        </>
      )}

      {current === "possible" && possible.length > 0 && (
        <>
          <Hint>Parecidos, mas com data ou valor diferente. Diga se são o mesmo lançamento.</Hint>
          <ul className="space-y-2">
            {possible.map((pair) => {
              const { entry, row } = pair;
              const sameAmount = Math.round(entry.amount * 100) === Math.round(row.amount * 100);
              return (
                <li key={entry.id} className={`${rowClass} space-y-3`}>
                  <PairText entry={entry} row={row} />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className="min-h-10"
                      disabled={busy}
                      onClick={() => void accept(pair, !sameAmount)}
                    >
                      {sameAmount ? "É o mesmo" : `É o mesmo, corrigir para ${money(entry.amount)}`}
                    </Button>
                    <Button
                      size="sm"
                      variant="glass"
                      className="min-h-10"
                      disabled={busy}
                      onClick={() =>
                        setDecisions((d) => ({
                          ...d,
                          different: { ...d.different, [`${entry.id}|${row.key}`]: true },
                        }))
                      }
                    >
                      São diferentes
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {current === "appOnly" && appOnly.length > 0 && (
        <>
          <Hint>
            Estão no app e não neste extrato. Pode ser algo ainda não pago, lançado em duplicidade
            ou pago por outra conta.
          </Hint>
          <ul className="space-y-2">
            {appOnly.map((row) => (
              <li key={row.key} className={rowClass}>
                <RowText row={row} />
              </li>
            ))}
          </ul>
        </>
      )}

      {current === "matched" && matched.length > 0 && (
        <>
          {pendingPairs.length > 0 && (
            <div className={`${rowClass} space-y-3`}>
              <p>
                {pendingPairs.length === 1
                  ? "1 item já passou no banco, mas continua pendente no app."
                  : `${pendingPairs.length} itens já passaram no banco, mas continuam pendentes no app.`}
              </p>
              <Button size="sm" className="min-h-10" disabled={busy} onClick={() => void settle()}>
                Marcar como pago ou recebido
              </Button>
            </div>
          )}
          <ul className="space-y-2">
            {matched.map(({ entry, row }) => (
              <li key={entry.id} className={rowClass}>
                <PairText entry={entry} row={row} />
              </li>
            ))}
          </ul>
        </>
      )}

      {current === "other" && (
        <>
          <Hint>
            {scope.type === "card"
              ? "Pagamentos e estornos do cartão não viram lançamento. Se houve estorno, ajuste ou exclua a compra original."
              : "O pagamento da fatura não vira despesa, porque as compras do cartão já estão lançadas uma a uma."}
          </Hint>
          <ul className="space-y-2">
            {invoices.map((item) => (
              <li key={item.entry.id} className={`${rowClass} space-y-3`}>
                <EntryText entry={item.entry} />
                <p className={item.exact ? "text-success" : "text-warning"}>
                  {item.exact && item.card
                    ? `Confere com a fatura ${item.card.name} de ${formatDateBR(item.dueDate ?? "")}.`
                    : item.card && item.total !== null
                      ? `No app, a fatura ${item.card.name} de ${formatDateBR(item.dueDate ?? "")} soma ${money(item.total)}: diferença de ${money(Math.abs(item.entry.amount - item.total))}. Importe o OFX do cartão para achar o que falta.`
                      : "Não encontrei a fatura correspondente no app."}
                </p>
                <div className="flex flex-wrap gap-2">
                  {item.pendingIds.length > 0 && (
                    <Button
                      size="sm"
                      className="min-h-10"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await finance.markManyPaid(item.pendingIds, item.entry.date);
                          return "Fatura marcada como paga.";
                        })
                      }
                    >
                      Marcar fatura como paga
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="glass"
                    className="min-h-10"
                    onClick={() =>
                      setDecisions((d) => ({
                        ...d,
                        notInvoice: { ...d.notInvoice, [item.entry.id]: true },
                      }))
                    }
                  >
                    Não é fatura
                  </Button>
                </div>
              </li>
            ))}
            {cardCredits.map((entry) => (
              <li key={entry.id} className={rowClass}>
                <EntryText entry={entry} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function Line({
  label,
  title,
  detail,
  amount,
  income,
}: {
  label?: string;
  title: string;
  detail: string;
  amount: number;
  income: boolean;
}) {
  const { money } = useFinance();
  return (
    <span className="flex min-w-0 flex-1 items-start justify-between gap-3">
      <span className="min-w-0">
        {label && <span className="block text-xs text-muted-foreground">{label}</span>}
        <span className="block break-words font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <strong className={`shrink-0 font-display ${income ? "text-success" : ""}`}>
        {income ? "+ " : ""}
        {money(amount)}
      </strong>
    </span>
  );
}

function EntryText({ entry, label }: { entry: BankEntry; label?: string }) {
  return (
    <Line
      {...(label ? { label } : {})}
      title={entry.memo}
      detail={formatDateBR(entry.effectiveDate)}
      amount={entry.amount}
      income={entry.direction === "in"}
    />
  );
}

function RowText({ row, label }: { row: AppRow; label?: string }) {
  const when = row.dates[0]
    ? formatDateBR(row.dates[0])
    : row.month
      ? row.month.split("-").reverse().join("/")
      : "";
  return (
    <Line
      {...(label ? { label } : {})}
      title={row.description}
      detail={[when, row.detail, row.pending ? "Pendente" : ""].filter(Boolean).join(" · ")}
      amount={row.amount}
      income={row.direction === "in"}
    />
  );
}

function PairText({ entry, row }: Pair) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 sm:gap-6">
      <EntryText entry={entry} label="No banco" />
      <RowText row={row} label="No app" />
    </div>
  );
}
