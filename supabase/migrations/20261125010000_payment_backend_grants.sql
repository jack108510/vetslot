BEGIN;
-- Fresh staging schemas also need the optional legacy refund reference.
ALTER TABLE public.vetslot_reservations ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT;
-- RLS bypass does not confer table privileges. Supabase projects created with
-- restricted default grants need these explicit grants for the trusted backend.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vetslot_clinics,
  public.vetslot_slots, public.vetslot_reservations TO service_role;
GRANT SELECT ON public.vetslot_pets, public.vetslot_clinic_payables,
  public.vetslot_clinic_applications, public.vetslot_user_profiles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vetslot_mobile_checkouts TO service_role;
COMMIT;
