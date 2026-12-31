import { Check, Copy, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useFinance } from "./finance-provider";
import { Button } from "@/components/ui/button";
import { formatDateBR, todayISO } from "@/lib/dates";
import { brl } from "@/lib/finance-data";
import {
  chargeMessage,
  installmentLabel,
  receivablesReport,
  type Debtor,
  type Receivable,
} from "@/lib/splits";

const panel = "glass-panel min-w-0 rounded-[24px] p-4 sm:rounded-[28px] sm:p-5";

export function ReceivablesReport() {
  const { transactions, money, setReceived, splitsReady } = useFinance();
  const [saving, setSaving] = useState(false);
  const today = todayISO();
  const r = useMemo(() => receivablesReport(transactions, today), [transactions, today]);

  async function save(items: Receivable[], date: string | null) {
    if (saving) return;
    setSaving(true);
    try {
      await setReceived(
        items.map((i) => ({ id: i.transaction.id, person: i.person })),
        date,
      );
      toast.success(date ? "Recebimento registrado." : "Recebimento desfeito.");
    } catch {
      toast.error("Não foi possível salvar agora. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  const actions = { saving, onReceive: (i: Receivable) => void save([i], today) };

  async function copy(debtor: Debtor) {
    try {
      await navigator.clipboard.writeText(chargeMessage(debtor, (v) => brl.format(v)));
      toast.success("Cobrança copiada. É só colar na conversa.");
    } catch {
      toast.error("Não foi possível copiar neste navegador.");
    }
  }

  if (!splitsReady)
    return (
      <section className={panel}>
        <h2 className="font-display font-semibold">A receber</h2>
        <p className="mt-4 text-sm text-muted-foreground">
          A divisão de lançamentos ainda não está disponível.
        </p>
      </section>
    );

  return (
    <>
      <section className={panel}>
        <h2 className="font-display font-semibold">A receber</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          A parte das outras pessoas no que você pagou
        </p>
        <p className="mt-3 break-words font-display text-3xl font-bold leading-none">
          {money(r.total)}
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
          {(
            [
              ["Atrasado", r.overdue, "text-danger"],
              ["Neste mês", r.month, "text-warning"],
              ["Futuro", r.future, ""],
            ] as const
          ).map(([label, value, tone]) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={`break-words font-display text-sm font-semibold tabular-nums ${tone}`}>
                {money(value)}
              </dd>
            </div>
          ))}
        </dl>
        {!r.people.length && (
          <p className="mt-4 text-sm text-muted-foreground">
            Ninguém está devendo. Para cobrar alguém, marque “Dividir com alguém” em um lançamento.
          </p>
        )}
      </section>
      {r.people.map((p) => {
        const due = [...p.overdue, ...p.month];
        return (
          <section key={p.name} className={panel} aria-label={`Valores de ${p.name}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="min-w-0 break-words font-display font-semibold">{p.name}</h2>
              <strong className="shrink-0 font-display text-lg tabular-nums">
                {money(p.total)}
              </strong>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="glass"
                size="sm"
                className="min-h-10"
                onClick={() => void copy(p)}
                aria-label={`Copiar cobrança de ${p.name}`}
              >
                <Copy />
                Copiar cobrança
              </Button>
              {due.length > 1 && (
                <Button
                  variant="glass"
                  size="sm"
                  className="min-h-10"
                  disabled={saving}
                  onClick={() => void save(due, today)}
                >
                  <Check />
                  Recebi {money(p.now)}
                </Button>
              )}
            </div>
            <Group label="Atrasado" tone="text-danger" items={p.overdue} {...actions} />
            <Group label="Neste mês" tone="text-warning" items={p.month} {...actions} />
            <Group label="Futuro" tone="text-muted-foreground" items={p.future} {...actions} />
          </section>
        );
      })}
      {r.received.length > 0 && (
        <section className={panel}>
          <h2 className="font-display font-semibold">Já recebidos</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Últimos 20</p>
          <ul className="mt-2 divide-y divide-border">
            {r.received.slice(0, 20).map((i) => (
              <Row
                key={i.key}
                item={i}
                detail={`${i.person} · recebido em ${formatDateBR(i.receivedOn!)}`}
              >
                <Button
                  variant="glass"
                  size="icon"
                  className="size-11"
                  disabled={saving}
                  onClick={() => void save([i], null)}
                  title="Desfazer"
                  aria-label={`Desfazer recebimento de ${i.person}: ${i.transaction.description}`}
                >
                  <Undo2 />
                </Button>
              </Row>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Group({
  label,
  tone,
  items,
  saving,
  onReceive,
}: {
  label: string;
  tone: string;
  items: Receivable[];
  saving: boolean;
  onReceive: (item: Receivable) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="mt-4">
      <h3 className={`text-sm font-medium ${tone}`}>{label}</h3>
      <ul className="divide-y divide-border">
        {items.map((i) => (
          <Row key={i.key} item={i} detail={`Vence ${formatDateBR(i.dueDate)}`}>
            <Button
              variant="glass"
              size="sm"
              className="min-h-11"
              disabled={saving}
              onClick={() => onReceive(i)}
              aria-label={`Recebi de ${i.person}: ${i.transaction.description}`}
            >
              Recebi
            </Button>
          </Row>
        ))}
      </ul>
    </div>
  );
}

function Row({
  item,
  detail,
  children,
}: {
  item: Receivable;
  detail: string;
  children: React.ReactNode;
}) {
  const { money } = useFinance();
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="min-w-0">
        <span className="block break-words font-medium">
          {item.transaction.description}
          {installmentLabel(item.transaction)}
        </span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <strong className="font-display tabular-nums">{money(item.amount)}</strong>
        {children}
      </span>
    </li>
  );
}
