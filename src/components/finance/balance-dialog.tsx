import { useEffect, useState, type FormEvent } from "react";
import { Undo2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { parseBalance } from "@/lib/balance";
import { formatDateBR } from "@/lib/dates";
import { useFinance } from "./finance-provider";

export function BalanceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { snapshots, balance, setBalance, removeSnapshot, money, hideValues } = useFinance();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState(false);
  useEffect(() => {
    if (!open) return;
    setText("");
    setAmount(null);
    setError("");
    setUndoing(false);
  }, [open]);
  const history = [...snapshots].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );

  function review(event: FormEvent) {
    event.preventDefault();
    const value = parseBalance(text);
    setError(value === null ? "Informe um valor como 1.250,00." : "");
    setAmount(value);
  }

  async function run(action: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      toast.success(message);
      onOpenChange(false);
    } catch {
      setError("Não foi possível salvar agora. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-auto border-glass-border bg-background/95 p-4 text-foreground backdrop-blur-2xl sm:max-w-md sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Ajustar saldo</DialogTitle>
          <DialogDescription>
            Informe quanto você tem hoje, somando contas e dinheiro, sem a reserva de emergência.
            Seus lançamentos não são alterados.
          </DialogDescription>
        </DialogHeader>
        {amount === null ? (
          <form onSubmit={review} noValidate className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="balance-amount">Saldo de hoje</Label>
              <Input
                id="balance-amount"
                className="h-11"
                type={hideValues ? "password" : "text"}
                autoComplete="off"
                placeholder="Ex.: 1.250,00"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Para zerar, informe 0. Se estiver no negativo, use o sinal de menos.
              </p>
            </div>
            <Button className="min-h-11 w-full">Continuar</Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-glass-border bg-glass p-4">
              <p className="text-xs text-muted-foreground">Novo saldo</p>
              <p className="mt-1 break-words font-display text-2xl font-bold">{money(amount)}</p>
              {balance !== null && (
                <p className="mt-2 text-sm text-muted-foreground">
                  O app calculava {money(balance)}
                  {balance === amount
                    ? ": está igual."
                    : `: diferença de ${money(Math.abs(amount - balance))}.`}
                </p>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              A partir de agora, o saldo muda com o que você marcar como pago ou recebido. O que já
              está pago até este momento não é descontado de novo.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                className="min-h-11"
                variant="glass"
                disabled={busy}
                onClick={() => setAmount(null)}
              >
                Voltar
              </Button>
              <Button
                className="min-h-11"
                disabled={busy}
                onClick={() => void run(() => setBalance(amount), "Saldo ajustado.")}
              >
                {busy ? "Salvando..." : "Confirmar"}
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {history.length > 0 && amount === null && (
          <section className="border-t border-border pt-4">
            <h3 className="text-sm font-medium">Ajustes anteriores</h3>
            <ul className="mt-1 divide-y divide-border">
              {history.slice(0, 10).map((s, i) => (
                <li key={s.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span>
                      <strong className="font-display">{money(s.amount)}</strong>
                      <span className="block text-xs text-muted-foreground">
                        {formatDateBR(s.balance_date)}
                        {s.calculated !== null && ` · o app calculava ${money(s.calculated)}`}
                      </span>
                    </span>
                    {i === 0 && !undoing && (
                      <Button
                        className="min-h-10"
                        size="sm"
                        variant="glass"
                        onClick={() => setUndoing(true)}
                      >
                        <Undo2 />
                        Desfazer
                      </Button>
                    )}
                  </div>
                  {i === 0 && undoing && (
                    <div className="mt-3 space-y-3">
                      <p className="text-muted-foreground">
                        {history.length > 1
                          ? "O saldo volta a ser calculado a partir do ajuste anterior."
                          : "O saldo volta a mostrar só as receitas menos os gastos pagos do mês."}
                      </p>
                      <div className="flex gap-2">
                        <Button
                          className="min-h-10"
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void run(() => removeSnapshot(s.id), "Ajuste desfeito.")}
                        >
                          Desfazer ajuste
                        </Button>
                        <Button
                          className="min-h-10"
                          size="sm"
                          variant="glass"
                          disabled={busy}
                          onClick={() => setUndoing(false)}
                        >
                          Manter
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
