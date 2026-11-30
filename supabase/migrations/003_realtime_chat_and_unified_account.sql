-- ============================================================================
-- Migración 003: Chat en Tiempo Real de la Oficina 3D + Cuenta Unificada
-- (RobotRun + Chat + Reseñas)
-- Archivo: supabase/migrations/003_realtime_chat_and_unified_account.sql
-- Seguro, idempotente y listo para ejecutar en Supabase SQL Editor.
-- ============================================================================

-- 1. Tabla de mensajes del Chat en Tiempo Real de la Oficina 3D
CREATE TABLE IF NOT EXISTS public.office_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NULL REFERENCES public.robotrun_scores(id) ON DELETE SET NULL,
  sender_name text NOT NULL CHECK (char_length(trim(sender_name)) BETWEEN 2 AND 40),
  sender_color text NOT NULL DEFAULT '#38bdf8',
  is_verified boolean NOT NULL DEFAULT false,
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 280),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_office_chat_created_at
  ON public.office_chat_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_office_chat_account_created
  ON public.office_chat_messages (account_id, created_at DESC)
  WHERE account_id IS NOT NULL;

-- Seguridad RLS: lectura pública (sin secretos), escritura 100% vía RPC SECURITY DEFINER
ALTER TABLE public.office_chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read office chat" ON public.office_chat_messages;
CREATE POLICY "Public read office chat"
  ON public.office_chat_messages
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public insert office chat" ON public.office_chat_messages;
DROP POLICY IF EXISTS "Public update office chat" ON public.office_chat_messages;
DROP POLICY IF EXISTS "Public delete office chat" ON public.office_chat_messages;

-- 2. RPC: Leer últimos mensajes del chat en orden cronológico
CREATE OR REPLACE FUNCTION public.get_recent_office_chat(p_limit int DEFAULT 50)
RETURNS TABLE (
  id uuid,
  sender_name text,
  sender_color text,
  is_verified boolean,
  message text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sub.id, sub.sender_name, sub.sender_color, sub.is_verified, sub.message, sub.created_at
  FROM (
    SELECT
      m.id,
      m.sender_name,
      m.sender_color,
      m.is_verified,
      m.message,
      m.created_at
    FROM public.office_chat_messages m
    ORDER BY m.created_at DESC
    LIMIT LEAST(GREATEST(coalesce(p_limit, 50), 1), 100)
  ) sub
  ORDER BY sub.created_at ASC;
$$;

-- 3. RPC: Enviar mensaje al chat (soporta cuenta verificada o invitado, con anti-spam)
CREATE OR REPLACE FUNCTION public.send_office_chat_message(
  p_auth_token text DEFAULT NULL,
  p_guest_name text DEFAULT 'Visitante',
  p_sender_color text DEFAULT '#38bdf8',
  p_message text DEFAULT ''
)
RETURNS TABLE (
  id uuid,
  sender_name text,
  sender_color text,
  is_verified boolean,
  message text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_token text := trim(coalesce(p_auth_token, ''));
  v_account public.robotrun_scores%ROWTYPE;
  v_sender_name text;
  v_is_verified boolean := false;
  v_account_id uuid := NULL;
  v_color text := left(trim(coalesce(p_sender_color, '#38bdf8')), 20);
  v_msg text := left(regexp_replace(trim(coalesce(p_message, '')), '\s+', ' ', 'g'), 280);
  v_last_sent timestamptz;
BEGIN
  IF char_length(v_msg) < 1 THEN
    RAISE EXCEPTION 'EMPTY_MESSAGE';
  END IF;

  IF left(v_color, 1) <> '#' OR char_length(v_color) NOT IN (4, 7, 9) THEN
    v_color := '#38bdf8';
  END IF;

  IF char_length(v_token) >= 16 THEN
    SELECT * INTO v_account
    FROM public.robotrun_scores r
    WHERE r.auth_token = v_token
    LIMIT 1;

    IF FOUND THEN
      v_account_id := v_account.id;
      v_sender_name := v_account.player_name;
      v_is_verified := true;
    END IF;
  END IF;

  IF NOT v_is_verified THEN
    v_sender_name := left(regexp_replace(trim(coalesce(p_guest_name, 'Visitante')), '\s+', ' ', 'g'), 40);
    IF char_length(v_sender_name) < 2 THEN
      v_sender_name := 'Visitante';
    END IF;
  END IF;

  -- Anti-spam rate limit: máx. 1 mensaje cada 1.5 segundos por cuenta o remitente
  IF v_account_id IS NOT NULL THEN
    SELECT max(m.created_at) INTO v_last_sent
    FROM public.office_chat_messages m
    WHERE m.account_id = v_account_id;
  ELSE
    SELECT max(m.created_at) INTO v_last_sent
    FROM public.office_chat_messages m
    WHERE m.account_id IS NULL
      AND lower(m.sender_name) = lower(v_sender_name);
  END IF;

  IF v_last_sent IS NOT NULL AND v_last_sent > now() - interval '1500 milliseconds' THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  RETURN QUERY
  INSERT INTO public.office_chat_messages (
    account_id,
    sender_name,
    sender_color,
    is_verified,
    message
  )
  VALUES (
    v_account_id,
    v_sender_name,
    v_color,
    v_is_verified,
    v_msg
  )
  RETURNING
    office_chat_messages.id,
    office_chat_messages.sender_name,
    office_chat_messages.sender_color,
    office_chat_messages.is_verified,
    office_chat_messages.message,
    office_chat_messages.created_at;

  -- Retención automática: mantener los últimos 150 mensajes para que escale rápido
  DELETE FROM public.office_chat_messages m_del
  WHERE m_del.id IN (
    SELECT m.id
    FROM public.office_chat_messages m
    ORDER BY m.created_at DESC
    OFFSET 150
  );
END;
$fn$;

-- 4. Extender public.reviews para vincular reseñas a la Cuenta Única (robotrun_scores)
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS account_id uuid NULL REFERENCES public.robotrun_scores(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_account
  ON public.reviews (account_id)
  WHERE account_id IS NOT NULL;

-- 5. RPC: Obtener reseña propia por cuenta (funciona desde cualquier dispositivo)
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
AS $$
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
$$;

-- 6. RPC: Crear o editar reseña vinculada a la Cuenta Única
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
AS $$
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
    false,
    now()
  )
  ON CONFLICT (account_id) WHERE account_id IS NOT NULL
  DO UPDATE SET
    author_name = EXCLUDED.author_name,
    company = EXCLUDED.company,
    project_name = EXCLUDED.project_name,
    rating = EXCLUDED.rating,
    comment = EXCLUDED.comment,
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
$$;

-- 7. RPC: Eliminar reseña propia de la Cuenta Única
CREATE OR REPLACE FUNCTION public.delete_account_review(p_auth_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  DELETE FROM public.reviews
  WHERE account_id = v_account_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;

-- 8. Permisos de ejecución para clientes públicos y autenticados
GRANT EXECUTE ON FUNCTION public.get_recent_office_chat(int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_office_chat_message(text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_review(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_account_review(text, text, text, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_review(text) TO anon, authenticated;

-- 9. Habilitar Supabase Realtime para mensajes de chat en vivo
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'office_chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.office_chat_messages;
  END IF;
END $$;
