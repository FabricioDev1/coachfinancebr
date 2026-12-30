import { useMemo, useRef, useState, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CSV_MAX_BYTES,
  decodeCsv,
  IMPORT_MAX_ROWS,
  parseSheet,
  planImport,
  type FieldChange,
  type SheetRow,
} from "@/lib/csv-import";
import { formatDateBR } from "@/lib/dates";
import { useFinance } from "./finance-provider";

type View = "updates" | "creates" | "problems";
const rowClass = "rounded-xl border border-glass-border bg-glass p-3 text-sm";

export function CsvImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { transactions, cards, categories, balanceReady, money, saveImport } = useFinance();
  const [file, setFile] = useState<{ name: string; rows: SheetRow[] } | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [chosenView, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const plan = useMemo(
    () =>
      file && planImport(file.rows, { transactions, cards, categories, paidOnReady: balanceReady }),
    [file, transactions, cards, categories, balanceReady],
  );

  function reset() {
    setFile(null);
    setPicked({});
    setView(null);
    setError("");
  }
  function changeOpen(next: boolean) {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  }
  async function read(selected: File | undefined) {
    if (!selected) return;
    reset();
    try {
      if (selected.size > CSV_MAX_BYTES) throw new Error("O arquivo passa de 5 MB.");
      const rows = parseSheet(decodeCsv(await selected.arrayBuffer()));
      if (!rows.length) throw new Error("A planilha não tem nenhum lançamento.");
      setFile({ name: selected.name, rows });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    }
  }

  const isPicked = (key: string, initial = true) => picked[key] ?? initial;
  const updates = plan?.updates.filter((u) => isPicked(u.key)) ?? [];
  const creates = plan?.creates.filter((c) => isPicked(c.key, !c.duplicate)) ?? [];
  const total = updates.length + creates.length;

  async function save() {
    if (busy || !total) return;
    setBusy(true);
    setError("");
    try {
      await saveImport(
        updates.map((u) => u.after),
        creates.map((c) => c.value),
      );
      toast.success(
        [
          updates.length && `${updates.length} alterado(s)`,
          creates.length && `${creates.length} criado(s)`,
        ]
          .filter(Boolean)
          .join(" e ") + ".",
      );
      reset();
      onOpenChange(false);
    } catch (e) {
      const known = e instanceof Error && /^(Aguarde|Algum)/.test(e.message);
      setError(
        known
          ? (e as Error).message
          : "Não foi possível importar. Nenhum lançamento foi alterado. Tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }

  const views: { key: View; label: string; count: number }[] = plan
    ? [
        { key: "updates", label: "Para alterar", count: plan.updates.length },
        { key: "creates", label: "Novos", count: plan.creates.length },
        { key: "problems", label: "Com erro", count: plan.problems.length },
      ]
    : [];
  const view = chosenView ?? views.find((v) => v.count)?.key ?? "updates";
  const show = (change: FieldChange, value: string) =>
    change.money ? money(Number(value)) : value || "vazio";
  const toggleAll = (checked: boolean) =>
    setPicked((all) => ({
      ...all,
      ...Object.fromEntries(
        (view === "updates" ? plan?.updates : plan?.creates)?.map((i) => [i.key, checked]) ?? [],
      ),
    }));

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] flex-col gap-4 overflow-y-auto overscroll-contain border-glass-border bg-background/95 p-4 text-foreground backdrop-blur-2xl sm:max-w-3xl sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Importar planilha</DialogTitle>
          <DialogDescription>
            Altere vários lançamentos de uma vez. Você confere tudo antes de salvar.
          </DialogDescription>
        </DialogHeader>
        {/* sem "accept": o iPhone pode desabilitar arquivos .csv quando há filtro de tipo */}
        <input
          ref={input}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-label="Arquivo CSV"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            className="min-h-11"
            variant={file ? "glass" : "default"}
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp />
            {file ? "Trocar arquivo" : "Escolher arquivo CSV"}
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
        {!plan && (
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Filtre os lançamentos que quer alterar e toque em “Exportar CSV”.</li>
            <li>
              Edite no Excel ou no Google Planilhas, sem mexer na coluna Código: é ela que
              identifica cada lançamento.
            </li>
            <li>Salve como CSV e escolha o arquivo aqui.</li>
            <li>
              Para criar um lançamento, adicione uma linha com o Código vazio. Apagar uma linha não
              exclui o lançamento.
            </li>
          </ol>
        )}
        {plan && (
          <>
            <div role="group" aria-label="Resultado" className="grid grid-cols-3 gap-2">
              {views.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  aria-pressed={v.key === view}
                  onClick={() => setView(v.key)}
                  className={`min-h-14 rounded-xl border px-3 py-2 text-left transition-colors ${v.key === view ? "border-accent/50 bg-glass-strong" : "border-glass-border bg-glass hover:bg-glass-strong"}`}
                >
                  <strong className="block font-display text-lg leading-tight">{v.count}</strong>
                  <span className="text-xs text-muted-foreground">{v.label}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {plan.unchanged} sem alteração. Em parcelas e recorrências, muda somente a linha
              editada.
            </p>
            {view !== "problems" && views.some((v) => v.key === view && v.count > 0) && (
              <div className="flex gap-2">
                <Button size="sm" variant="glass" onClick={() => toggleAll(true)}>
                  Marcar todos
                </Button>
                <Button size="sm" variant="glass" onClick={() => toggleAll(false)}>
                  Desmarcar todos
                </Button>
              </div>
            )}
            {views.some((v) => v.key === view && !v.count) && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nenhuma linha nesta lista.
              </p>
            )}
            <ul className="space-y-2">
              {view === "updates" &&
                plan.updates.map((u) => (
                  <PickRow
                    key={u.key}
                    checked={isPicked(u.key)}
                    onChange={(v) => setPicked((all) => ({ ...all, [u.key]: v }))}
                  >
                    <span className="block break-words font-medium">
                      {u.before.description}
                      {u.before.installment_count > 1 &&
                        ` · ${u.before.installment_number}/${u.before.installment_count}`}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Venc. {formatDateBR(u.before.due_date)}
                    </span>
                    {u.changes.map((c) => (
                      <span key={c.label} className="mt-1 block break-words">
                        <span className="text-muted-foreground">
                          {c.label}: {show(c, c.from)} →{" "}
                        </span>
                        {show(c, c.to)}
                      </span>
                    ))}
                  </PickRow>
                ))}
              {view === "creates" &&
                plan.creates.map((c) => (
                  <PickRow
                    key={c.key}
                    checked={isPicked(c.key, !c.duplicate)}
                    onChange={(v) => setPicked((all) => ({ ...all, [c.key]: v }))}
                  >
                    <span className="flex justify-between gap-3">
                      <span className="min-w-0 break-words font-medium">{c.value.description}</span>
                      <strong className="shrink-0 font-display">
                        {c.value.transaction_type === "income" ? "+ " : ""}
                        {money(c.value.amount)}
                      </strong>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {c.value.category} · {c.value.payment_source} · Venc.{" "}
                      {formatDateBR(c.value.due_date)}
                    </span>
                    {c.duplicate && (
                      <span className="mt-1 block text-xs text-warning">
                        Já existe um igual. Marque só se quiser repetir.
                      </span>
                    )}
                  </PickRow>
                ))}
              {view === "problems" &&
                plan.problems.map((p) => (
                  <li key={p.line} className={rowClass}>
                    <span className="block break-words font-medium">
                      Linha {p.line}: {p.title}
                    </span>
                    <span className="text-danger">{p.message}</span>
                  </li>
                ))}
            </ul>
            <div className="sticky -bottom-4 -mx-4 border-t border-border bg-background px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:px-6">
              <Button
                className="min-h-11 w-full"
                disabled={busy || !total || total > IMPORT_MAX_ROWS}
                onClick={() => void save()}
              >
                {busy ? "Importando..." : `Importar selecionados (${total})`}
              </Button>
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {total > IMPORT_MAX_ROWS
                  ? `Importe até ${IMPORT_MAX_ROWS} por vez. Desmarque alguns.`
                  : `${updates.length} alterações · ${creates.length} novos${plan.problems.length ? ` · ${plan.problems.length} com erro ficam de fora` : ""}`}
              </p>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PickRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <li className={rowClass}>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="min-w-0 flex-1">{children}</span>
      </label>
    </li>
  );
}
