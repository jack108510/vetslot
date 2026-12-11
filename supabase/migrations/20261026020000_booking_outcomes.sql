BEGIN;

ALTER TABLE public.vetslot_reservations DROP CONSTRAINT IF EXISTS vetslot_reservations_status_check;
ALTER TABLE public.vetslot_reservations ADD CONSTRAINT vetslot_reservations_status_check
  CHECK (status IN ('pending_capture', 'confirmed', 'cancelled', 'completed', 'no_show'));
ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS outcome_reported_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS outcome_reported_by UUID REFERENCES auth.users(id);

-- A no-show creates an obligation for later review and settlement. It is not
-- proof that Square moved money to the clinic.
CREATE TABLE IF NOT EXISTS public.vetslot_clinic_payables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL UNIQUE REFERENCES public.vetslot_reservations(id),
  clinic_id UUID NOT NULL REFERENCES public.vetslot_clinics(id),
  amount_cents INTEGER NOT NULL DEFAULT 2500 CHECK (amount_cents = 2500),
  currency TEXT NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  reason TEXT NOT NULL DEFAULT 'no_show' CHECK (reason = 'no_show'),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'paid', 'rejected')),
  settlement_method TEXT NOT NULL DEFAULT 'manual_bank_transfer'
    CHECK (settlement_method = 'manual_bank_transfer'),
  external_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT,
  paid_at TIMESTAMPTZ,
  paid_by TEXT,
  CHECK ((status = 'pending_review') = (reviewed_at IS NULL)),
  CHECK ((status = 'pending_review') = (reviewed_by IS NULL)),
  CHECK ((status = 'paid') = (paid_at IS NOT NULL)),
  CHECK ((status = 'paid') = (paid_by IS NOT NULL)),
  CHECK (status <> 'paid' OR nullif(trim(external_reference), '') IS NOT NULL)
);
ALTER TABLE public.vetslot_clinic_payables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vetslot_clinic_payables FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vetslot_clinic_payables TO authenticated;
DROP POLICY IF EXISTS clinic_payables_owner_read ON public.vetslot_clinic_payables;
CREATE POLICY clinic_payables_owner_read ON public.vetslot_clinic_payables
  FOR SELECT TO authenticated USING (
    clinic_id IN (SELECT id FROM public.vetslot_clinics WHERE user_id = (SELECT auth.uid()))
  );

CREATE OR REPLACE FUNCTION public.vetslot_report_booking_outcome(
  p_reservation_id UUID, p_outcome TEXT
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reservation public.vetslot_reservations%ROWTYPE;
  v_slot public.vetslot_slots%ROWTYPE;
  v_clinic public.vetslot_clinics%ROWTYPE;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR p_outcome IS NULL OR p_outcome NOT IN ('completed', 'no_show') THEN
    RAISE EXCEPTION 'Invalid booking outcome';
  END IF;
  SELECT * INTO v_reservation FROM public.vetslot_reservations
    WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND OR v_reservation.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed booking can receive an outcome';
  END IF;
  SELECT * INTO v_slot FROM public.vetslot_slots WHERE id = v_reservation.slot_id;
  SELECT * INTO v_clinic FROM public.vetslot_clinics WHERE id = v_slot.clinic_id;
  IF v_clinic.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Clinic access required';
  END IF;
  IF v_slot.date > (now() AT TIME ZONE 'America/Edmonton')::date OR
     (p_outcome = 'no_show' AND v_slot.date >= (now() AT TIME ZONE 'America/Edmonton')::date) THEN
    RAISE EXCEPTION 'Booking outcome cannot be reported yet';
  END IF;
  IF p_outcome = 'no_show' AND (
     v_reservation.square_payment_id IS NULL OR
     v_reservation.deposit_amount IS DISTINCT FROM 25.00 OR
     v_reservation.square_refund_id IS NOT NULL) THEN
    RAISE EXCEPTION 'No-show payout requires a captured, unrefunded $25 Square booking';
  END IF;
  UPDATE public.vetslot_reservations SET status = p_outcome,
    outcome_reported_at = now(), outcome_reported_by = (SELECT auth.uid())
    WHERE id = p_reservation_id;
  IF p_outcome = 'no_show' THEN
    INSERT INTO public.vetslot_clinic_payables (reservation_id, clinic_id)
      VALUES (p_reservation_id, v_clinic.id);
  END IF;
  RETURN p_outcome;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_report_booking_outcome(UUID,TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vetslot_report_booking_outcome(UUID,TEXT)
  TO authenticated;

-- The trusted admin backend records review and confirms an external transfer
-- only after it has actually been made. This RPC never moves funds itself.
CREATE OR REPLACE FUNCTION public.vetslot_set_payable_status(
  p_payable_id UUID, p_status TEXT, p_operator TEXT,
  p_external_reference TEXT DEFAULT NULL
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payable public.vetslot_clinic_payables%ROWTYPE;
BEGIN
  IF nullif(trim(p_operator), '') IS NULL OR length(p_operator) > 100 THEN
    RAISE EXCEPTION 'Operator identifier required';
  END IF;
  SELECT * INTO v_payable FROM public.vetslot_clinic_payables
    WHERE id = p_payable_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payable not found'; END IF;
  IF p_status = 'approved' AND v_payable.status = 'pending_review' THEN
    UPDATE public.vetslot_clinic_payables SET status = 'approved',
      reviewed_at = now(), reviewed_by = trim(p_operator)
      WHERE id = p_payable_id;
  ELSIF p_status = 'rejected' AND v_payable.status = 'pending_review' THEN
    UPDATE public.vetslot_clinic_payables SET status = 'rejected',
      reviewed_at = now(), reviewed_by = trim(p_operator)
      WHERE id = p_payable_id;
  ELSIF p_status = 'paid' AND v_payable.status = 'approved' AND
      nullif(trim(p_external_reference), '') IS NOT NULL AND
      length(p_external_reference) <= 200 THEN
    UPDATE public.vetslot_clinic_payables SET status = 'paid',
      external_reference = trim(p_external_reference), paid_at = now(),
      paid_by = trim(p_operator)
      WHERE id = p_payable_id;
  ELSE
    RAISE EXCEPTION 'Invalid payable transition or missing transfer reference';
  END IF;
  RETURN p_status;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_set_payable_status(UUID,TEXT,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vetslot_set_payable_status(UUID,TEXT,TEXT,TEXT)
  TO service_role;

COMMIT;
