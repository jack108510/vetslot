BEGIN;

ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS pet_id UUID REFERENCES public.vetslot_pets(id) ON DELETE SET NULL;
DROP POLICY IF EXISTS reservations_owner_select ON public.vetslot_reservations;
CREATE POLICY reservations_owner_select ON public.vetslot_reservations
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));

-- One durable attempt per payment sheet. A retry never creates a second charge.
CREATE TABLE IF NOT EXISTS public.vetslot_mobile_checkouts (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id),
  pet_id UUID REFERENCES public.vetslot_pets(id) ON DELETE SET NULL,
  slot_id UUID NOT NULL REFERENCES public.vetslot_slots(id),
  pet_name TEXT NOT NULL,
  pet_species TEXT NOT NULL CHECK (pet_species IN ('dog','cat')),
  procedure_type TEXT NOT NULL CHECK (procedure_type IN ('spay','neuter')),
  owner_name TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  owner_phone TEXT NOT NULL,
  square_payment_id TEXT UNIQUE,
  reservation_id UUID REFERENCES public.vetslot_reservations(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vetslot_mobile_checkout_active_pet
  ON public.vetslot_mobile_checkouts(owner_id, pet_id, slot_id)
  WHERE status IN ('pending','confirmed');
ALTER TABLE public.vetslot_mobile_checkouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vetslot_mobile_checkouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vetslot_mobile_checkouts TO service_role;

CREATE OR REPLACE FUNCTION public.vetslot_prepare_mobile_checkout(
  p_id UUID, p_owner_id UUID, p_pet_id UUID, p_slot_id UUID,
  p_owner_email TEXT, p_owner_name TEXT, p_owner_phone TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_attempt public.vetslot_mobile_checkouts%ROWTYPE;
  v_pet public.vetslot_pets%ROWTYPE;
  v_slot public.vetslot_slots%ROWTYPE;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 1));
  SELECT * INTO v_attempt FROM public.vetslot_mobile_checkouts WHERE id = p_id;
  IF FOUND THEN
    IF v_attempt.owner_id IS DISTINCT FROM p_owner_id OR
       v_attempt.pet_id IS DISTINCT FROM p_pet_id OR v_attempt.slot_id IS DISTINCT FROM p_slot_id THEN
      RAISE EXCEPTION 'Checkout reference does not match';
    END IF;
    RETURN jsonb_build_object('created', false, 'attempt', to_jsonb(v_attempt));
  END IF;
  IF length(trim(p_owner_name)) NOT BETWEEN 1 AND 200 OR
     length(trim(p_owner_phone)) NOT BETWEEN 1 AND 50 OR
     p_owner_email IS NULL OR p_owner_email NOT LIKE '%@%' THEN
    RAISE EXCEPTION 'Complete contact details required';
  END IF;
  SELECT * INTO v_pet FROM public.vetslot_pets WHERE id = p_pet_id AND owner_id = p_owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pet not found in your account'; END IF;
  SELECT * INTO v_slot FROM public.vetslot_slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND OR v_slot.status IS DISTINCT FROM 'open' OR
     v_slot.available_until IS NULL OR v_slot.available_until <= now() OR
     v_slot.date < (now() AT TIME ZONE 'America/Edmonton')::date OR
     v_slot.capacity <= v_slot.booked_count OR v_slot.deposit_amount IS DISTINCT FROM 25.00 OR
     v_slot.species IS DISTINCT FROM v_pet.species OR v_slot.procedure_type IS DISTINCT FROM v_pet.procedure_type OR
     NOT EXISTS (SELECT 1 FROM public.vetslot_clinics WHERE id = v_slot.clinic_id AND lower(city) = 'edmonton') THEN
    RAISE EXCEPTION 'Opening is unavailable or does not match this pet';
  END IF;
  INSERT INTO public.vetslot_mobile_checkouts(
    id, owner_id, pet_id, slot_id, pet_name, pet_species, procedure_type, owner_email, owner_name, owner_phone
  ) VALUES (p_id,p_owner_id,p_pet_id,p_slot_id,v_pet.name,v_pet.species,v_pet.procedure_type,
    lower(trim(p_owner_email)),trim(p_owner_name),trim(p_owner_phone)) RETURNING * INTO v_attempt;
  RETURN jsonb_build_object('created', true, 'attempt', to_jsonb(v_attempt));
END;
$$;

CREATE OR REPLACE FUNCTION public.vetslot_attach_mobile_payment(p_id UUID, p_payment_id TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_payment_id IS NULL OR p_payment_id !~ '^[A-Za-z0-9_-]{5,100}$' THEN RAISE EXCEPTION 'Invalid payment'; END IF;
  UPDATE public.vetslot_mobile_checkouts SET square_payment_id = p_payment_id
    WHERE id = p_id AND (square_payment_id IS NULL OR square_payment_id = p_payment_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout payment mismatch'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.vetslot_hold_mobile_reservation(p_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v public.vetslot_mobile_checkouts%ROWTYPE;
  s public.vetslot_slots%ROWTYPE;
  r UUID;
BEGIN
  SELECT * INTO v FROM public.vetslot_mobile_checkouts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v.square_payment_id IS NULL OR v.status = 'failed' THEN RAISE EXCEPTION 'Checkout unavailable'; END IF;
  IF v.reservation_id IS NOT NULL THEN RETURN v.reservation_id; END IF;
  SELECT * INTO s FROM public.vetslot_slots WHERE id = v.slot_id FOR UPDATE;
  IF s.available_until IS NULL OR s.available_until <= now() OR
     s.procedure_type IS DISTINCT FROM v.procedure_type OR s.species IS DISTINCT FROM v.pet_species THEN
    RAISE EXCEPTION 'Opening expired or changed';
  END IF;
  r := public.vetslot_hold_square_reservation(v.slot_id,v.square_payment_id,v.pet_name,v.pet_species,
    v.owner_name,v.owner_email,v.owner_phone);
  UPDATE public.vetslot_reservations SET owner_id = v.owner_id, pet_id = v.pet_id WHERE id = r;
  UPDATE public.vetslot_mobile_checkouts SET reservation_id = r WHERE id = p_id;
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.vetslot_prepare_mobile_checkout(UUID,UUID,UUID,UUID,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.vetslot_attach_mobile_payment(UUID,TEXT) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.vetslot_hold_mobile_reservation(UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vetslot_prepare_mobile_checkout(UUID,UUID,UUID,UUID,TEXT,TEXT,TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.vetslot_attach_mobile_payment(UUID,TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.vetslot_hold_mobile_reservation(UUID) TO service_role;
COMMIT;
