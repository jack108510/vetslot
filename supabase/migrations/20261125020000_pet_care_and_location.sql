BEGIN;

ALTER TABLE public.vetslot_pets
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC CHECK (weight_kg > 0 AND weight_kg <= 200),
  ADD COLUMN IF NOT EXISTS symptoms TEXT CHECK (length(symptoms) <= 2000),
  ADD COLUMN IF NOT EXISTS medical_history TEXT CHECK (length(medical_history) <= 2000),
  ADD COLUMN IF NOT EXISTS care_needs TEXT CHECK (length(care_needs) <= 2000),
  ADD COLUMN IF NOT EXISTS share_care_notes BOOLEAN NOT NULL DEFAULT false;
-- Existing owner-only pet RLS applies to all added fields.
ALTER TABLE public.vetslot_clinics
  ADD COLUMN IF NOT EXISTS address TEXT CHECK (length(address) <= 500),
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180);

CREATE OR REPLACE FUNCTION public.vetslot_set_clinic_location(p_clinic_id UUID, p_address TEXT, p_latitude DOUBLE PRECISION, p_longitude DOUBLE PRECISION)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_address IS NULL OR length(trim(p_address)) NOT BETWEEN 5 AND 500 OR
     p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90 OR
     p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'A valid clinic address and coordinates are required';
  END IF;
  UPDATE public.vetslot_clinics SET address=trim(p_address), latitude=p_latitude, longitude=p_longitude
    WHERE id=p_clinic_id AND user_id=(SELECT auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved clinic owner required'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_set_clinic_location(UUID,TEXT,DOUBLE PRECISION,DOUBLE PRECISION) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vetslot_set_clinic_location(UUID,TEXT,DOUBLE PRECISION,DOUBLE PRECISION) TO authenticated;

ALTER TABLE public.vetslot_mobile_checkouts ADD COLUMN IF NOT EXISTS pet_care_details JSONB;
ALTER TABLE public.vetslot_reservations ADD COLUMN IF NOT EXISTS pet_care_details JSONB;

-- Snapshot only the verified owner's pet and only with their saved consent.
-- A clinic cannot read live owner profiles or care notes on other bookings.
CREATE OR REPLACE FUNCTION public.vetslot_snapshot_pet_care()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.vetslot_pets%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.vetslot_pets WHERE id=NEW.pet_id AND owner_id=NEW.owner_id;
  NEW.pet_care_details := NULL;
  IF FOUND AND p.share_care_notes THEN
    NEW.pet_care_details := jsonb_build_object('breed',p.breed,'age_years',p.age_years,'sex',p.sex,
      'weight_kg',p.weight_kg,'symptoms',p.symptoms,'medical_history',p.medical_history,'care_needs',p.care_needs,
      'shared_at',now());
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vetslot_snapshot_pet_care() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS vetslot_snapshot_pet_care ON public.vetslot_mobile_checkouts;
CREATE TRIGGER vetslot_snapshot_pet_care BEFORE INSERT ON public.vetslot_mobile_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.vetslot_snapshot_pet_care();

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
  UPDATE public.vetslot_reservations SET owner_id = v.owner_id, pet_id = v.pet_id, pet_care_details = v.pet_care_details WHERE id = r;
  UPDATE public.vetslot_mobile_checkouts SET reservation_id = r WHERE id = p_id;
  RETURN r;
END;
$$;

COMMIT;
