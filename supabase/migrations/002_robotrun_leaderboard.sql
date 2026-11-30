-- ============================================================================
-- Migración 002 (Regenerada): RobotRun — Cuentas (Nombre + Contraseña bcrypt)
-- + Ranking Top 7 en Tiempo Real
-- Archivo: supabase/migrations/002_robotrun_leaderboard.sql
-- Seguro, idempotente y listo para ejecutar en Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Recrear/actualizar tabla de cuentas y récords de RobotRun de forma limpia
CREATE TABLE IF NOT EXISTS public.robotrun_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_name text NOT NULL CHECK (char_length(trim(player_name)) BETWEEN 2 AND 40),
  player_key text UNIQUE,
  password_hash text,
  auth_token text UNIQUE,
  best_score int NOT NULL DEFAULT 0 CHECK (best_score >= 0 AND best_score <= 100000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Si existía la versión anterior con session_token, migrar columnas sin romper nada
ALTER TABLE public.robotrun_scores
  ADD COLUMN IF NOT EXISTS player_key text,
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS auth_token text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_robotrun_player_key
  ON public.robotrun_scores (player_key)
  WHERE player_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_robotrun_auth_token
  ON public.robotrun_scores (auth_token)
  WHERE auth_token IS NOT NULL;

-- Índice para lectura instantánea del Top 7 ordenado por puntaje más alto
CREATE INDEX IF NOT EXISTS idx_robotrun_top_scores
  ON public.robotrun_scores (best_score DESC, updated_at ASC);

-- Seguridad estricta (RLS): nadie puede leer password_hash ni auth_token directamente
ALTER TABLE public.robotrun_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read robotrun scores" ON public.robotrun_scores;
DROP POLICY IF EXISTS "Public insert robotrun scores" ON public.robotrun_scores;
DROP POLICY IF EXISTS "Public update robotrun scores" ON public.robotrun_scores;
DROP POLICY IF EXISTS "Public delete robotrun scores" ON public.robotrun_scores;

-- Limpiar firma vieja de submit_robotrun_score si existía
DROP FUNCTION IF EXISTS public.submit_robotrun_score(text, text, int);

-- 1. RPC pública: leer Top 7 (expone SOLO id, player_name, best_score, updated_at)
CREATE OR REPLACE FUNCTION public.get_robotrun_top7()
RETURNS TABLE (
  id uuid,
  player_name text,
  best_score int,
  updated_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    r.player_name,
    r.best_score,
    r.updated_at
  FROM public.robotrun_scores r
  WHERE r.best_score > 0
  ORDER BY r.best_score DESC, r.updated_at ASC
  LIMIT 7;
$$;

-- 2. RPC: Crear cuenta ('register') o Iniciar sesión ('login') con contraseña hasheada (bcrypt)
CREATE OR REPLACE FUNCTION public.robotrun_auth(
  p_mode text,
  p_player_name text,
  p_password text
)
RETURNS TABLE (
  player_name text,
  best_score int,
  auth_token text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_name text := left(trim(coalesce(p_player_name, '')), 40);
  v_key text := lower(regexp_replace(trim(coalesce(p_player_name, '')), '\s+', ' ', 'g'));
  v_pass text := coalesce(p_password, '');
  v_row public.robotrun_scores%ROWTYPE;
  v_new_token text;
BEGIN
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'NAME_TOO_SHORT';
  END IF;
  IF char_length(v_pass) < 4 THEN
    RAISE EXCEPTION 'PASSWORD_TOO_SHORT';
  END IF;

  IF p_mode = 'register' THEN
    IF EXISTS (SELECT 1 FROM public.robotrun_scores r WHERE r.player_key = v_key) THEN
      RAISE EXCEPTION 'USER_EXISTS';
    END IF;

    v_new_token := encode(gen_random_bytes(24), 'hex');

    INSERT INTO public.robotrun_scores (
      player_name,
      player_key,
      password_hash,
      auth_token,
      best_score,
      updated_at
    )
    VALUES (
      v_name,
      v_key,
      crypt(v_pass, gen_salt('bf')),
      v_new_token,
      0,
      now()
    )
    RETURNING * INTO v_row;

    RETURN QUERY SELECT v_row.player_name, v_row.best_score, v_row.auth_token;
  ELSE
    SELECT * INTO v_row
    FROM public.robotrun_scores r
    WHERE r.player_key = v_key
    LIMIT 1;

    IF v_row.id IS NULL OR v_row.password_hash IS NULL OR v_row.password_hash <> crypt(v_pass, v_row.password_hash) THEN
      RAISE EXCEPTION 'INVALID_CREDENTIALS';
    END IF;

    RETURN QUERY SELECT v_row.player_name, v_row.best_score, v_row.auth_token;
  END IF;
END;
$$;

-- 3. RPC: Guardar puntaje más alto autenticado por auth_token
CREATE OR REPLACE FUNCTION public.submit_robotrun_score(
  p_auth_token text,
  p_score int
)
RETURNS TABLE (
  player_name text,
  best_score int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token text := trim(coalesce(p_auth_token, ''));
  v_score int := greatest(0, least(coalesce(p_score, 0), 100000));
BEGIN
  IF char_length(v_token) < 16 THEN
    RAISE EXCEPTION 'INVALID_TOKEN';
  END IF;

  RETURN QUERY
  UPDATE public.robotrun_scores r
  SET
    best_score = GREATEST(r.best_score, v_score),
    updated_at = CASE
      WHEN v_score > r.best_score THEN now()
      ELSE r.updated_at
    END
  WHERE r.auth_token = v_token
  RETURNING r.player_name, r.best_score;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_robotrun_top7() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.robotrun_auth(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_robotrun_score(text, int) TO anon, authenticated;

-- Activar Realtime en public.robotrun_scores de forma segura e idempotente
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'robotrun_scores'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.robotrun_scores;
  END IF;
END;
$$;
