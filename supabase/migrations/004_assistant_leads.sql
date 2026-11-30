-- ============================================================================
-- Migración 004: Leads captados por el Robot Secretario IA
-- Archivo: supabase/migrations/004_assistant_leads.sql
-- Seguro, idempotente y listo para ejecutar en Supabase SQL Editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.assistant_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_name text NOT NULL CHECK (char_length(trim(visitor_name)) BETWEEN 2 AND 80),
  contact_info text NOT NULL CHECK (char_length(trim(contact_info)) BETWEEN 3 AND 120),
  project_type text NOT NULL DEFAULT 'Consulta general',
  details text NOT NULL CHECK (char_length(trim(details)) BETWEEN 3 AND 600),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assistant_leads_created_at
  ON public.assistant_leads (created_at DESC);

-- RLS estricto: ningún visitante puede leer leads de otros; solo escritura vía RPC
ALTER TABLE public.assistant_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read assistant leads" ON public.assistant_leads;
DROP POLICY IF EXISTS "Public insert assistant leads" ON public.assistant_leads;
DROP POLICY IF EXISTS "Public update assistant leads" ON public.assistant_leads;
DROP POLICY IF EXISTS "Public delete assistant leads" ON public.assistant_leads;

CREATE OR REPLACE FUNCTION public.save_assistant_lead(
  p_visitor_name text,
  p_contact_info text,
  p_project_type text DEFAULT 'Consulta general',
  p_details text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_name text := left(trim(coalesce(p_visitor_name, '')), 80);
  v_contact text := left(trim(coalesce(p_contact_info, '')), 120);
  v_type text := left(trim(coalesce(p_project_type, 'Consulta general')), 80);
  v_details text := left(trim(coalesce(p_details, '')), 600);
  v_id uuid;
BEGIN
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'INVALID_NAME';
  END IF;
  IF char_length(v_contact) < 3 THEN
    RAISE EXCEPTION 'INVALID_CONTACT';
  END IF;
  IF char_length(v_details) < 3 THEN
    RAISE EXCEPTION 'INVALID_DETAILS';
  END IF;

  INSERT INTO public.assistant_leads (
    visitor_name,
    contact_info,
    project_type,
    details
  )
  VALUES (
    v_name,
    v_contact,
    CASE WHEN char_length(v_type) > 0 THEN v_type ELSE 'Consulta general' END,
    v_details
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.save_assistant_lead(text, text, text, text) TO anon, authenticated;
