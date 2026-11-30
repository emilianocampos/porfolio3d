-- ============================================================================
-- Migración 005: Sistema Completo de Reseñas (Sin mocks, 1 por sesión/cuenta,
-- Crear, Editar y Borrar + Realtime en vivo)
-- Archivo: supabase/migrations/005_reviews_complete_setup.sql
-- 100% idempotente (DROP IF EXISTS + CREATE IF NOT EXISTS) — lista para pegar
-- y ejecutar entera en Supabase SQL Editor.
-- ============================================================================

-- 1. Crear tabla public.reviews si no existe
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_name text NOT NULL CHECK (char_length(trim(author_name)) BETWEEN 2 AND 80),
  company text NOT NULL DEFAULT '',
  project_name text NOT NULL DEFAULT '',
  rating int NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (char_length(trim(comment)) BETWEEN 5 AND 600),
  approved boolean NOT NULL DEFAULT true,
  session_token text,
  account_id uuid NULL REFERENCES public.robotrun_scores(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Asegurar columnas si la tabla ya existía de una versión anterior
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS company text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS project_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS session_token text,
  ADD COLUMN IF NOT EXISTS account_id uuid NULL REFERENCES public.robotrun_scores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2. Índices únicos y de rendimiento
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_session_token
  ON public.reviews (session_token)
  WHERE session_token IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_account
  ON public.reviews (account_id)
  WHERE account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reviews_approved_created_at
  ON public.reviews (approved, created_at DESC);

-- 3. Seguridad RLS (lectura pública de aprobadas; escritura 100% vía RPC SECURITY DEFINER)
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read approved reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public read reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public insert reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public update reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public delete reviews" ON public.reviews;

CREATE POLICY "Public read approved reviews"
  ON public.reviews
  FOR SELECT
  TO anon, authenticated
  USING (approved = true);

-- 4. Limpiar funciones previas si existían con firmas viejas
DROP FUNCTION IF EXISTS public.create_own_review(text, text, text, text, int, text);
DROP FUNCTION IF EXISTS public.get_own_review(text);
DROP FUNCTION IF EXISTS public.update_own_review(text, text, text, text, int, text);
DROP FUNCTION IF EXISTS public.delete_own_review(text);
DROP FUNCTION IF EXISTS public.get_account_review(text);
DROP FUNCTION IF EXISTS public.upsert_account_review(text, text, text, int, text);
DROP FUNCTION IF EXISTS public.delete_account_review(text);

-- 5. RPC: Crear reseña por sesión (invitado)
CREATE OR REPLACE FUNCTION public.create_own_review(
  p_session_token text,
  p_author_name text,
  p_company text DEFAULT '',
  p_project_name text DEFAULT '',
  p_rating int DEFAULT 5,
  p_comment text DEFAULT ''
)
RETURNS TABLE (
  id uuid,
  author_name text,
  company text,
  project_name text,
  rating int,
  comment text,
  approved boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_session_token, ''));
  v_name text := trim(coalesce(p_author_name, ''));
  v_comment text := trim(coalesce(p_comment, ''));
BEGIN
  IF char_length(v_token) < 16 THEN
    RAISE EXCEPTION 'Token de sesión inválido';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'El nombre debe tener entre 2 y 80 caracteres';
  END IF;
  IF char_length(v_comment) < 5 OR char_length(v_comment) > 600 THEN
    RAISE EXCEPTION 'El comentario debe tener entre 5 y 600 caracteres';
  END IF;
  IF p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'La calificación debe estar entre 1 y 5';
  END IF;

  IF EXISTS (SELECT 1 FROM public.reviews r WHERE r.session_token = v_token) THEN
    RAISE EXCEPTION 'SESSION_ALREADY_REVIEWED';
  END IF;

  RETURN QUERY
  INSERT INTO public.reviews (
    session_token,
    author_name,
    company,
    project_name,
    rating,
    comment,
    approved,
    updated_at
  )
  VALUES (
    v_token,
    v_name,
    left(trim(coalesce(p_company, '')), 80),
    left(trim(coalesce(p_project_name, '')), 80),
    p_rating,
    v_comment,
    true,
    now()
  )
  RETURNING
    reviews.id,
    reviews.author_name,
    reviews.company,
    reviews.project_name,
    reviews.rating,
    reviews.comment,
    reviews.approved,
    reviews.created_at;
END;
$fn$;

-- 6. RPC: Obtener reseña propia por sesión
CREATE OR REPLACE FUNCTION public.get_own_review(p_session_token text)
RETURNS TABLE (
  id uuid,
  author_name text,
  company text,
  project_name text,
  rating int,
  comment text,
  approved boolean,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT
    r.id,
    r.author_name,
    r.company,
    r.project_name,
    r.rating,
    r.comment,
    r.approved,
    r.created_at
  FROM public.reviews r
  WHERE r.session_token = trim(coalesce(p_session_token, ''))
    AND char_length(trim(coalesce(p_session_token, ''))) >= 16
  LIMIT 1;
$fn$;

-- 7. RPC: Editar reseña propia por sesión
CREATE OR REPLACE FUNCTION public.update_own_review(
  p_session_token text,
  p_author_name text,
  p_company text DEFAULT '',
  p_project_name text DEFAULT '',
  p_rating int DEFAULT 5,
  p_comment text DEFAULT ''
)
RETURNS TABLE (
  id uuid,
  author_name text,
  company text,
  project_name text,
  rating int,
  comment text,
  approved boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_session_token, ''));
  v_name text := trim(coalesce(p_author_name, ''));
  v_comment text := trim(coalesce(p_comment, ''));
BEGIN
  IF char_length(v_token) < 16 THEN
    RAISE EXCEPTION 'Token de sesión inválido';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'El nombre debe tener entre 2 y 80 caracteres';
  END IF;
  IF char_length(v_comment) < 5 OR char_length(v_comment) > 600 THEN
    RAISE EXCEPTION 'El comentario debe tener entre 5 y 600 caracteres';
  END IF;
  IF p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'La calificación debe estar entre 1 y 5';
  END IF;

  RETURN QUERY
  UPDATE public.reviews
  SET
    author_name = v_name,
    company = left(trim(coalesce(p_company, '')), 80),
    project_name = left(trim(coalesce(p_project_name, '')), 80),
    rating = p_rating,
    comment = v_comment,
    updated_at = now()
  WHERE public.reviews.session_token = v_token
  RETURNING
    reviews.id,
    reviews.author_name,
    reviews.company,
    reviews.project_name,
    reviews.rating,
    reviews.comment,
    reviews.approved,
    reviews.created_at;
END;
$fn$;

-- 8. RPC: Borrar reseña propia por sesión
CREATE OR REPLACE FUNCTION public.delete_own_review(p_session_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_deleted int;
BEGIN
  DELETE FROM public.reviews rev
  WHERE rev.session_token = trim(coalesce(p_session_token, ''))
    AND char_length(trim(coalesce(p_session_token, ''))) >= 16;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$fn$;

-- 9. RPC: Obtener reseña propia por Cuenta Unificada (RobotRun / Chat / Reseñas)
CREATE OR REPLACE FUNCTION public.get_account_review(p_auth_token text)
RETURNS TABLE (
  id uuid,
  author_name text,
  company text,
  project_name text,
  rating int,
  comment text,
  approved boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_auth_token, ''));
  v_account_id uuid;
BEGIN
  IF char_length(v_token) < 16 THEN
    RETURN;
  END IF;

  SELECT r.id INTO v_account_id
  FROM public.robotrun_scores r
  WHERE r.auth_token = v_token
  LIMIT 1;

  IF v_account_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    rev.id,
    rev.author_name,
    rev.company,
    rev.project_name,
    rev.rating,
    rev.comment,
    rev.approved,
    rev.created_at
  FROM public.reviews rev
  WHERE rev.account_id = v_account_id
  LIMIT 1;
END;
$fn$;

-- 10. RPC: Crear o editar reseña vinculada a la Cuenta Unificada
CREATE OR REPLACE FUNCTION public.upsert_account_review(
  p_auth_token text,
  p_company text DEFAULT '',
  p_project_name text DEFAULT '',
  p_rating int DEFAULT 5,
  p_comment text DEFAULT ''
)
RETURNS TABLE (
  id uuid,
  author_name text,
  company text,
  project_name text,
  rating int,
  comment text,
  approved boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_auth_token, ''));
  v_account public.robotrun_scores%ROWTYPE;
  v_comment text := trim(coalesce(p_comment, ''));
BEGIN
  IF char_length(v_token) < 16 THEN
    RAISE EXCEPTION 'INVALID_TOKEN';
  END IF;

  SELECT * INTO v_account
  FROM public.robotrun_scores r
  WHERE r.auth_token = v_token
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_TOKEN';
  END IF;

  IF char_length(v_comment) < 5 OR char_length(v_comment) > 600 THEN
    RAISE EXCEPTION 'El comentario debe tener entre 5 y 600 caracteres';
  END IF;
  IF p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'La calificación debe estar entre 1 y 5';
  END IF;

  RETURN QUERY
  INSERT INTO public.reviews (
    account_id,
    author_name,
    company,
    project_name,
    rating,
    comment,
    approved,
    updated_at
  )
  VALUES (
    v_account.id,
    v_account.player_name,
    left(trim(coalesce(p_company, '')), 80),
    left(trim(coalesce(p_project_name, '')), 80),
    p_rating,
    v_comment,
    true,
    now()
  )
  ON CONFLICT (account_id) WHERE account_id IS NOT NULL
  DO UPDATE SET
    author_name = EXCLUDED.author_name,
    company = EXCLUDED.company,
    project_name = EXCLUDED.project_name,
    rating = EXCLUDED.rating,
    comment = EXCLUDED.comment,
    approved = true,
    updated_at = now()
  RETURNING
    reviews.id,
    reviews.author_name,
    reviews.company,
    reviews.project_name,
    reviews.rating,
    reviews.comment,
    reviews.approved,
    reviews.created_at;
END;
$fn$;

-- 11. RPC: Borrar reseña propia de la Cuenta Unificada
CREATE OR REPLACE FUNCTION public.delete_account_review(p_auth_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_auth_token, ''));
  v_account_id uuid;
  v_deleted int;
BEGIN
  IF char_length(v_token) < 16 THEN
    RETURN false;
  END IF;

  SELECT r.id INTO v_account_id
  FROM public.robotrun_scores r
  WHERE r.auth_token = v_token
  LIMIT 1;

  IF v_account_id IS NULL THEN
    RETURN false;
  END IF;

  DELETE FROM public.reviews rev
  WHERE rev.account_id = v_account_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$fn$;

-- 12. Permisos de ejecución
GRANT EXECUTE ON FUNCTION public.create_own_review(text, text, text, text, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_own_review(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_own_review(text, text, text, text, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_own_review(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_review(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_account_review(text, text, text, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_review(text) TO anon, authenticated;

-- 13. Habilitar Realtime en public.reviews
DO $pub$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'reviews'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.reviews;
  END IF;
END $pub$;
