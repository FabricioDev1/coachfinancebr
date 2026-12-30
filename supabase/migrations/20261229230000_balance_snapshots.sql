-- Ajuste de saldo: saldo informado pelo usuário + data real de cada pagamento.
-- Idempotente: pode ser executado mais de uma vez sem efeitos colaterais.
-- Só acrescenta estrutura; nenhum lançamento é apagado e nenhum valor é alterado.
BEGIN;

-- 1. Data real do pagamento (paid_on) e momento em que foi marcado como pago (settled_at).
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS paid_on date;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS settled_at timestamptz;
ALTER TABLE public.incomes ADD COLUMN IF NOT EXISTS settled_at timestamptz;

CREATE OR REPLACE FUNCTION public.stamp_transaction_payment() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NEW.status <> 'paid' THEN
    NEW.paid_on := NULL;
    NEW.settled_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.paid_on := COALESCE(NEW.paid_on, LEAST(NEW.due_date, v_today));
    NEW.settled_at := now();
  ELSIF OLD.status <> 'paid' THEN
    NEW.paid_on := COALESCE(NEW.paid_on, v_today);
    NEW.settled_at := now();
  ELSE
    NEW.paid_on := COALESCE(NEW.paid_on, OLD.paid_on);
    NEW.settled_at := COALESCE(OLD.settled_at, NEW.settled_at);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.stamp_income_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status <> 'received' THEN
    NEW.settled_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.settled_at := now();
  ELSIF OLD.status <> 'received' THEN
    NEW.settled_at := now();
  ELSE
    NEW.settled_at := COALESCE(OLD.settled_at, NEW.settled_at);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stamp_transaction_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stamp_income_receipt() FROM PUBLIC, anon, authenticated;

-- O que já estava pago: usa o vencimento (a melhor data disponível).
UPDATE public.transactions
   SET paid_on = LEAST(due_date, (now() AT TIME ZONE 'America/Sao_Paulo')::date), settled_at = now()
 WHERE status = 'paid' AND settled_at IS NULL;
UPDATE public.incomes SET settled_at = now() WHERE status = 'received' AND settled_at IS NULL;

DROP TRIGGER IF EXISTS transactions_stamp_payment ON public.transactions;
CREATE TRIGGER transactions_stamp_payment BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.stamp_transaction_payment();
DROP TRIGGER IF EXISTS incomes_stamp_receipt ON public.incomes;
CREATE TRIGGER incomes_stamp_receipt BEFORE INSERT OR UPDATE ON public.incomes
  FOR EACH ROW EXECUTE FUNCTION public.stamp_income_receipt();

-- 2. Saldos informados. Não são editáveis: para corrigir, desfaça e informe de novo.
CREATE TABLE IF NOT EXISTS public.balance_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  amount numeric(12,2) NOT NULL,
  calculated numeric(12,2),
  balance_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS balance_snapshots_user_idx
  ON public.balance_snapshots (user_id, created_at DESC);
ALTER TABLE public.balance_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.balance_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.balance_snapshots TO authenticated;
GRANT INSERT (user_id, amount, calculated, balance_date) ON public.balance_snapshots TO authenticated;
GRANT ALL ON public.balance_snapshots TO service_role;
DROP POLICY IF EXISTS "Users manage own balance snapshots" ON public.balance_snapshots;
CREATE POLICY "Users manage own balance snapshots" ON public.balance_snapshots FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT public.is_approved()))
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT public.is_approved()));

-- 3. Exclusão de conta também remove os saldos informados.
CREATE OR REPLACE FUNCTION public.cleanup_deleted_finance_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 DELETE FROM public.balance_snapshots WHERE user_id=OLD.id;
 DELETE FROM public.transactions WHERE user_id=OLD.id;
 DELETE FROM public.incomes WHERE user_id=OLD.id;
 DELETE FROM public.cards WHERE user_id=OLD.id;
 DELETE FROM public.categories WHERE user_id=OLD.id;
 DELETE FROM public.user_access WHERE user_id=OLD.id;
 DELETE FROM public.app_admins WHERE user_id=OLD.id;
 RETURN OLD;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
