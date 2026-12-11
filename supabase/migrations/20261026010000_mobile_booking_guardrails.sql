BEGIN;

-- A clinic account is created only after review by a trusted administrator.
-- The legacy owner policy alone allowed anyone to create their own clinic.
REVOKE INSERT, UPDATE, DELETE ON public.vetslot_clinics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vetslot_clinics TO anon, authenticated;

-- Clinics may post openings, but only the trusted payment/cancellation backend
-- may change seat counts, close a slot, or delete one with reservations.
REVOKE INSERT, UPDATE, DELETE ON public.vetslot_slots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vetslot_slots TO anon, authenticated;
GRANT SELECT ON public.vetslot_reservations TO authenticated;
GRANT INSERT (
  clinic_id, date, time, procedure_type, species, price, original_price,
  deposit_amount, capacity, notes, available_until, profession_type
) ON public.vetslot_slots TO authenticated;
DROP POLICY IF EXISTS slots_clinic_insert ON public.vetslot_slots;
CREATE POLICY slots_clinic_insert ON public.vetslot_slots
  FOR INSERT TO authenticated WITH CHECK (
    clinic_id IN (
      SELECT id FROM public.vetslot_clinics
      WHERE user_id = (SELECT auth.uid()) AND lower(city) = 'edmonton'
    )
    AND profession_type = 'veterinary'
    AND procedure_type IN ('spay', 'neuter')
    AND species IN ('dog', 'cat')
    AND deposit_amount = 25.00
    AND capacity BETWEEN 1 AND 5
    AND booked_count = 0
    AND status = 'open'
    AND available_until > now()
    AND available_until <= now() + interval '48 hours'
    AND date >= (now() AT TIME ZONE 'America/Edmonton')::date
    AND date <= (available_until AT TIME ZONE 'America/Edmonton')::date
  );

-- The Square transaction must recheck the deadline while holding the row
-- lock. A feed that was loaded earlier can no longer book an expired opening.
CREATE OR REPLACE FUNCTION public.vetslot_hold_square_reservation(
  p_slot_id UUID, p_square_payment_id TEXT,
  p_pet_name TEXT, p_pet_species TEXT,
  p_owner_name TEXT, p_owner_email TEXT, p_owner_phone TEXT
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_slot public.vetslot_slots%ROWTYPE;
  v_existing public.vetslot_reservations%ROWTYPE;
  v_id UUID;
BEGIN
  IF p_square_payment_id IS NULL OR p_square_payment_id !~ '^[A-Za-z0-9_-]{5,100}$' THEN
    RAISE EXCEPTION 'Valid verified Square payment reference required';
  END IF;
  IF coalesce(trim(p_pet_name), '') = '' OR
     coalesce(trim(p_owner_name), '') = '' OR
     coalesce(trim(p_owner_email), '') = '' OR
     coalesce(trim(p_owner_phone), '') = '' OR
     p_pet_species IS NULL OR p_pet_species NOT IN ('dog', 'cat') THEN
    RAISE EXCEPTION 'Complete owner and pet details required';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_square_payment_id, 0));
  SELECT * INTO v_existing FROM public.vetslot_reservations
    WHERE square_payment_id = p_square_payment_id;
  IF FOUND THEN
    IF v_existing.slot_id IS DISTINCT FROM p_slot_id OR
       v_existing.owner_email IS DISTINCT FROM lower(trim(p_owner_email)) OR
       v_existing.pet_name IS DISTINCT FROM trim(p_pet_name) OR
       v_existing.pet_species IS DISTINCT FROM p_pet_species OR
       v_existing.owner_name IS DISTINCT FROM trim(p_owner_name) OR
       v_existing.owner_phone IS DISTINCT FROM trim(p_owner_phone) OR
       v_existing.status = 'cancelled' THEN
      RAISE EXCEPTION 'Payment already belongs to another reservation';
    END IF;
    RETURN v_existing.id;
  END IF;

  SELECT * INTO v_slot FROM public.vetslot_slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND OR v_slot.status IS DISTINCT FROM 'open' OR
     v_slot.capacity IS NULL OR v_slot.booked_count IS NULL OR
     v_slot.capacity <= v_slot.booked_count OR
     v_slot.date < (now() AT TIME ZONE 'America/Edmonton')::date OR
     (v_slot.available_until IS NOT NULL AND v_slot.available_until <= now()) THEN
    RAISE EXCEPTION 'Slot unavailable';
  END IF;
  IF v_slot.species IS NULL OR v_slot.species NOT IN ('both', p_pet_species) THEN
    RAISE EXCEPTION 'Pet species does not match slot';
  END IF;
  IF v_slot.deposit_amount IS DISTINCT FROM 25.00 THEN
    RAISE EXCEPTION 'Slot requires review for the current booking amount';
  END IF;

  INSERT INTO public.vetslot_reservations (
    slot_id, pet_name, pet_species, owner_name, owner_email, owner_phone,
    deposit_amount, status, square_payment_id
  ) VALUES (
    p_slot_id, trim(p_pet_name), p_pet_species, trim(p_owner_name),
    lower(trim(p_owner_email)), trim(p_owner_phone), 25.00, 'pending_capture', p_square_payment_id
  ) RETURNING id INTO v_id;
  UPDATE public.vetslot_slots SET
    booked_count = booked_count + 1,
    status = CASE WHEN booked_count + 1 >= capacity THEN 'full' ELSE 'open' END
    WHERE id = p_slot_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_hold_square_reservation(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vetslot_hold_square_reservation(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  TO service_role;

COMMIT;
