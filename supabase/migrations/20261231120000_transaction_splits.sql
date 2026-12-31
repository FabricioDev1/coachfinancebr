-- Lançamentos divididos: parte de cada pessoa que o usuário pagou e precisa cobrar.
-- Idempotente: pode ser executado mais de uma vez sem efeitos colaterais.
-- Só acrescenta uma coluna opcional; nenhum lançamento existente é alterado.
BEGIN;

-- [{"person":"João","amount":50.00,"received_on":null,"received_at":null}, ...]
CREATE OR REPLACE FUNCTION public.valid_transaction_splits(p_splits jsonb, p_amount numeric, p_type text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v_item jsonb; v_total numeric := 0;
BEGIN
  IF p_splits IS NULL THEN RETURN true; END IF;
  IF p_type <> 'expense' OR jsonb_typeof(p_splits) <> 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_splits) NOT BETWEEN 1 AND 10 THEN RETURN false; END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_splits) LOOP
    IF jsonb_typeof(v_item) <> 'object'
       OR jsonb_typeof(v_item->'person') IS DISTINCT FROM 'string'
       OR char_length(v_item->>'person') NOT BETWEEN 1 AND 60
       OR jsonb_typeof(v_item->'amount') IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;
    IF (v_item->>'amount')::numeric <= 0 THEN RETURN false; END IF;
    v_total := v_total + (v_item->>'amount')::numeric;
  END LOOP;
  RETURN v_total <= p_amount;
END $$;
REVOKE ALL ON FUNCTION public.valid_transaction_splits(jsonb, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.valid_transaction_splits(jsonb, numeric, text) TO authenticated, service_role;

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS splits jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_splits_valid') THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_splits_valid
      CHECK (public.valid_transaction_splits(splits, amount, transaction_type));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
