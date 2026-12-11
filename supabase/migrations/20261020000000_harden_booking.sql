BEGIN;

-- Preserve historical amounts; change defaults only.
ALTER TABLE public.vetslot_slots ALTER COLUMN deposit_amount SET DEFAULT 25.00;
ALTER TABLE public.vetslot_reservations ALTER COLUMN deposit_amount SET DEFAULT 25.00;
ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS square_payment_id TEXT;
ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS square_refund_id TEXT;
ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS square_refund_status TEXT;
ALTER TABLE public.vetslot_reservations DROP CONSTRAINT IF EXISTS vetslot_square_refund_status_check;
ALTER TABLE public.vetslot_reservations ADD CONSTRAINT vetslot_square_refund_status_check
  CHECK (square_refund_status IS NULL OR square_refund_status IN ('PENDING', 'COMPLETED', 'FAILED', 'REJECTED'));
ALTER TABLE public.vetslot_reservations DROP CONSTRAINT IF EXISTS vetslot_reservations_status_check;
ALTER TABLE public.vetslot_reservations ADD CONSTRAINT vetslot_reservations_status_check
  CHECK (status IN ('pending_capture', 'confirmed', 'cancelled', 'completed'));
CREATE UNIQUE INDEX IF NOT EXISTS vetslot_reservation_payment_unique
  ON public.vetslot_reservations (square_payment_id)
  WHERE square_payment_id IS NOT NULL;

-- Old browser code must not insert bookings or independently change capacity.
REVOKE INSERT, UPDATE, DELETE ON public.vetslot_reservations FROM anon, authenticated;
DROP POLICY IF EXISTS reservations_public_insert ON public.vetslot_reservations;
DROP POLICY IF EXISTS reservations_clinic_update ON public.vetslot_reservations;
REVOKE ALL ON FUNCTION public.increment_booked_count(UUID) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.increment_booked_count(slot_id UUID)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Legacy booking counter disabled; use the Square booking transaction';
END;
$$;

-- The trusted backend checks an APPROVED Square card authorization for CAD 25,
-- the configured location, and the slot reference before calling this RPC.
-- The seat is held while the backend captures the authorization.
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
  -- Serialize retries of the same payment, even across different slots.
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
     v_slot.date < (now() AT TIME ZONE 'America/Edmonton')::date THEN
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

CREATE OR REPLACE FUNCTION public.vetslot_finish_square_reservation(
  p_square_payment_id TEXT, p_captured BOOLEAN
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reservation public.vetslot_reservations%ROWTYPE;
BEGIN
  SELECT * INTO v_reservation FROM public.vetslot_reservations
    WHERE square_payment_id = p_square_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Square reservation not found'; END IF;
  IF p_captured THEN
    IF v_reservation.status = 'cancelled' THEN
      RAISE EXCEPTION 'Captured payment belongs to released reservation';
    END IF;
    IF v_reservation.status = 'pending_capture' THEN
      UPDATE public.vetslot_reservations SET status = 'confirmed'
        WHERE id = v_reservation.id;
    END IF;
  ELSIF v_reservation.status = 'pending_capture' THEN
    UPDATE public.vetslot_reservations SET status = 'cancelled'
      WHERE id = v_reservation.id;
    UPDATE public.vetslot_slots SET
      booked_count = booked_count - 1,
      status = CASE WHEN status = 'full' THEN 'open' ELSE status END
      WHERE id = v_reservation.slot_id AND booked_count > 0;
  ELSIF v_reservation.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Cannot release a confirmed reservation';
  END IF;
  RETURN v_reservation.id;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_finish_square_reservation(TEXT,BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vetslot_finish_square_reservation(TEXT,BOOLEAN)
  TO service_role;

CREATE OR REPLACE FUNCTION public.vetslot_record_square_refund(
  p_square_payment_id TEXT, p_refund_id TEXT, p_refund_status TEXT
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reservation public.vetslot_reservations%ROWTYPE;
BEGIN
  IF p_refund_id IS NULL OR p_refund_id = '' OR
     p_refund_status NOT IN ('PENDING', 'COMPLETED', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid Square refund';
  END IF;
  SELECT * INTO v_reservation FROM public.vetslot_reservations
    WHERE square_payment_id = p_square_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Square reservation not found'; END IF;
  IF v_reservation.square_refund_id IS NOT NULL AND
     v_reservation.square_refund_id <> p_refund_id THEN
    RAISE EXCEPTION 'Different refund already recorded';
  END IF;
  IF v_reservation.square_refund_status = 'COMPLETED' AND p_refund_status <> 'COMPLETED' THEN
    RETURN v_reservation.id;
  END IF;
  UPDATE public.vetslot_reservations SET
    status = 'cancelled', square_refund_id = p_refund_id,
    square_refund_status = p_refund_status
    WHERE id = v_reservation.id;
  RETURN v_reservation.id;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_record_square_refund(TEXT,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vetslot_record_square_refund(TEXT,TEXT,TEXT)
  TO service_role;

-- Missing definitions used by the current clinic application and analytics UI.
CREATE TABLE IF NOT EXISTS public.vetslot_clinic_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT,
  website TEXT,
  license_number TEXT,
  procedure_types TEXT[],
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.vetslot_clinic_applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS applications_public_insert ON public.vetslot_clinic_applications;
CREATE POLICY applications_public_insert ON public.vetslot_clinic_applications
  FOR INSERT TO anon, authenticated WITH CHECK (
    status = 'pending' AND length(trim(clinic_name)) BETWEEN 1 AND 200
    AND length(trim(contact_name)) BETWEEN 1 AND 200
    AND length(email) BETWEEN 3 AND 254 AND length(phone) BETWEEN 1 AND 50
  );
GRANT INSERT ON public.vetslot_clinic_applications TO anon, authenticated;
REVOKE SELECT, UPDATE, DELETE ON public.vetslot_clinic_applications FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.vetslot_pageviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.vetslot_pageviews ENABLE ROW LEVEL SECURITY;
-- Raw analytics and application contact data are backend/admin-only.
REVOKE ALL ON public.vetslot_pageviews FROM anon, authenticated;

COMMIT;
