-- Destinatário dos lançamentos (para quem foi pago / de quem veio a receita). Opcional.
-- Idempotente: pode ser executado mais de uma vez sem efeitos colaterais.

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS recipient text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_recipient_length') THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_recipient_length
      CHECK (recipient IS NULL OR char_length(recipient) BETWEEN 1 AND 80);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS transactions_user_recipient_idx
  ON public.transactions (user_id, lower(recipient))
  WHERE recipient IS NOT NULL;
