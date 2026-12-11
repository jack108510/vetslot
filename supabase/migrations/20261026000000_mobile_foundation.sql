BEGIN;

-- Scott's first-release model starts with signed-in owners and pets. These
-- tables are additive so the current website and its legacy bookings keep working.
CREATE TABLE IF NOT EXISTS public.vetslot_profession_types (
  name TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.vetslot_profession_types (name) VALUES ('veterinary')
  ON CONFLICT (name) DO NOTHING;
REVOKE ALL ON public.vetslot_profession_types FROM PUBLIC, anon;
GRANT SELECT ON public.vetslot_profession_types TO authenticated;

ALTER TABLE public.vetslot_clinics
  ADD COLUMN IF NOT EXISTS profession_type TEXT NOT NULL DEFAULT 'veterinary'
  REFERENCES public.vetslot_profession_types(name);
ALTER TABLE public.vetslot_slots
  ADD COLUMN IF NOT EXISTS profession_type TEXT NOT NULL DEFAULT 'veterinary'
  REFERENCES public.vetslot_profession_types(name);
ALTER TABLE public.vetslot_reservations
  ADD COLUMN IF NOT EXISTS profession_type TEXT NOT NULL DEFAULT 'veterinary'
  REFERENCES public.vetslot_profession_types(name);
ALTER TABLE public.vetslot_slots
  ADD COLUMN IF NOT EXISTS available_until TIMESTAMPTZ;

-- An applicant can see only their own review status. Keep the website's public
-- application path working without allowing a browser to impersonate an owner.
ALTER TABLE public.vetslot_clinic_applications
  ADD COLUMN IF NOT EXISTS applicant_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS vetslot_clinic_applicant_unique
  ON public.vetslot_clinic_applications(applicant_user_id)
  WHERE applicant_user_id IS NOT NULL;
DROP POLICY IF EXISTS applications_public_insert ON public.vetslot_clinic_applications;
DROP POLICY IF EXISTS applications_own_select ON public.vetslot_clinic_applications;
CREATE POLICY applications_public_insert ON public.vetslot_clinic_applications
  FOR INSERT TO anon, authenticated WITH CHECK (
    status = 'pending' AND
    (applicant_user_id IS NULL OR applicant_user_id = (SELECT auth.uid())) AND
    length(trim(clinic_name)) BETWEEN 1 AND 200 AND
    length(trim(contact_name)) BETWEEN 1 AND 200 AND
    length(email) BETWEEN 3 AND 254 AND length(phone) BETWEEN 1 AND 50
  );
CREATE POLICY applications_own_select ON public.vetslot_clinic_applications
  FOR SELECT TO authenticated USING (applicant_user_id = (SELECT auth.uid()));
GRANT SELECT ON public.vetslot_clinic_applications TO authenticated;

CREATE TABLE IF NOT EXISTS public.vetslot_user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'consumer' CHECK (role IN ('consumer', 'clinic_staff', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.vetslot_user_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vetslot_user_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vetslot_user_profiles TO authenticated;
GRANT INSERT (id, display_name, phone) ON public.vetslot_user_profiles TO authenticated;
GRANT UPDATE (display_name, phone) ON public.vetslot_user_profiles TO authenticated;
DROP POLICY IF EXISTS user_profiles_self_select ON public.vetslot_user_profiles;
DROP POLICY IF EXISTS user_profiles_self_insert ON public.vetslot_user_profiles;
DROP POLICY IF EXISTS user_profiles_self_update ON public.vetslot_user_profiles;
CREATE POLICY user_profiles_self_select ON public.vetslot_user_profiles
  FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));
CREATE POLICY user_profiles_self_insert ON public.vetslot_user_profiles
  FOR INSERT TO authenticated WITH CHECK (id = (SELECT auth.uid()) AND role = 'consumer');
CREATE POLICY user_profiles_self_update ON public.vetslot_user_profiles
  FOR UPDATE TO authenticated USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

CREATE TABLE IF NOT EXISTS public.vetslot_pets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  species TEXT NOT NULL CHECK (species IN ('dog', 'cat')),
  breed TEXT,
  age_years NUMERIC(4,1) CHECK (age_years >= 0 AND age_years <= 40),
  sex TEXT CHECK (sex IN ('male', 'female')),
  procedure_type TEXT NOT NULL CHECK (procedure_type IN ('spay', 'neuter')),
  photo_url TEXT,
  profession_type TEXT NOT NULL DEFAULT 'veterinary'
    REFERENCES public.vetslot_profession_types(name),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vetslot_pets_owner_idx ON public.vetslot_pets(owner_id);
ALTER TABLE public.vetslot_pets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vetslot_pets FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vetslot_pets TO authenticated;
DROP POLICY IF EXISTS pets_owner_select ON public.vetslot_pets;
DROP POLICY IF EXISTS pets_owner_insert ON public.vetslot_pets;
DROP POLICY IF EXISTS pets_owner_update ON public.vetslot_pets;
DROP POLICY IF EXISTS pets_owner_delete ON public.vetslot_pets;
CREATE POLICY pets_owner_select ON public.vetslot_pets
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));
CREATE POLICY pets_owner_insert ON public.vetslot_pets
  FOR INSERT TO authenticated WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY pets_owner_update ON public.vetslot_pets
  FOR UPDATE TO authenticated USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY pets_owner_delete ON public.vetslot_pets
  FOR DELETE TO authenticated USING (owner_id = (SELECT auth.uid()));

COMMIT;
