import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Copy,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  Pencil,
  Send,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { type ReviewItem } from '../../data/portfolioData';
import type { RobotRunAccount } from '../../hooks/useRobotRunLeaderboard';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

interface ReviewsSectionProps {
  defaultOpenForm?: boolean;
  playerAccount?: RobotRunAccount | null;
  onAuthenticate?: (
    mode: 'register' | 'login',
    fullName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; account?: RobotRunAccount }>;
  onLogout?: () => void;
}

interface OwnReviewItem extends ReviewItem {
  approved?: boolean;
}

const SESSION_TOKEN_KEY = 'portfolio_review_session_token_v1';
const LOCAL_OWN_REVIEW_KEY = 'portfolio_own_review_v1';

function getOrCreateSessionToken(): string {
  if (typeof window === 'undefined') return 'ssr-session-token-000000';
  try {
    const existing = window.localStorage.getItem(SESSION_TOKEN_KEY);
    if (existing && existing.length >= 16) return existing;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `${crypto.randomUUID()}-${Date.now().toString(36)}`
        : `sess-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}-portfolio`;
    window.localStorage.setItem(SESSION_TOKEN_KEY, next);
    return next;
  } catch {
    return `mem-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}-portfolio`;
  }
}

function readCachedOwnReview(): OwnReviewItem | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_OWN_REVIEW_KEY);
    return raw ? (JSON.parse(raw) as OwnReviewItem) : null;
  } catch {
    return null;
  }
}

function saveCachedOwnReview(item: OwnReviewItem | null) {
  if (typeof window === 'undefined') return;
  try {
    if (item) {
      window.localStorage.setItem(LOCAL_OWN_REVIEW_KEY, JSON.stringify(item));
    } else {
      window.localStorage.removeItem(LOCAL_OWN_REVIEW_KEY);
    }
  } catch {
    // ignore storage quota/private mode errors
  }
}

export function ReviewsSection({
  defaultOpenForm = false,
  playerAccount = null,
  onAuthenticate,
  onLogout,
}: ReviewsSectionProps) {
  const [sessionToken] = useState<string>(() => getOrCreateSessionToken());
  const [ownReview, setOwnReview] = useState<OwnReviewItem | null>(() =>
    readCachedOwnReview()
  );
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [showForm, setShowForm] = useState(() => defaultOpenForm && !readCachedOwnReview());
  const [isEditing, setIsEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [authorName, setAuthorName] = useState(() => playerAccount?.playerName ?? '');
  const [company, setCompany] = useState('');
  const [projectName, setProjectName] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Inline unified account login/register box inside Reviews
  const [showAuthBox, setShowAuthBox] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (playerAccount?.playerName) {
      setAuthorName(playerAccount.playerName);
    }
  }, [playerAccount?.playerName]);

  const loadAll = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    setLoading(true);

    const [publicRes, accountRes, sessionRes] = await Promise.all([
      supabase
        .from('reviews')
        .select('id, author_name, company, project_name, rating, comment, created_at')
        .eq('approved', true)
        .order('created_at', { ascending: false }),
      playerAccount?.authToken
        ? supabase.rpc('get_account_review', { p_auth_token: playerAccount.authToken })
        : Promise.resolve({ data: null, error: null }),
      supabase.rpc('get_own_review', { p_session_token: sessionToken }),
    ]);

    if (!publicRes.error && publicRes.data) {
      setReviews(publicRes.data as ReviewItem[]);
    }

    let mine: OwnReviewItem | null = null;
    if (playerAccount?.authToken && !accountRes.error && Array.isArray(accountRes.data)) {
      mine = (accountRes.data[0] as OwnReviewItem | undefined) ?? null;
    }
    if (!mine && !sessionRes.error && Array.isArray(sessionRes.data)) {
      mine = (sessionRes.data[0] as OwnReviewItem | undefined) ?? null;
    }

    setOwnReview(mine);
    saveCachedOwnReview(mine);
    if (mine) setShowForm(false);

    setLoading(false);
  }, [sessionToken, playerAccount?.authToken]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    loadAll();

    // Realtime subscription: newly approved/updated/deleted reviews sync live!
    const channel = supabase
      .channel('reviews-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reviews' },
        () => {
          loadAll();
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [loadAll]);

  const startEditing = () => {
    if (!ownReview) return;
    setAuthorName(ownReview.author_name);
    setCompany(ownReview.company ?? '');
    setProjectName(ownReview.project_name ?? '');
    setRating(ownReview.rating);
    setComment(ownReview.comment);
    setIsEditing(true);
    setShowForm(true);
    setConfirmDelete(false);
    setFeedbackMsg(null);
  };

  const cancelForm = () => {
    setIsEditing(false);
    setShowForm(false);
    setFeedbackMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveName = (playerAccount?.playerName || authorName).trim();
    if (effectiveName.length < 2 || comment.trim().length < 5) return;
    if (!isEditing && ownReview) {
      setFeedbackMsg('Ya dejaste una reseña. Podés editarla o borrarla.');
      return;
    }

    setSubmitting(true);
    setFeedbackMsg(null);

    if (isSupabaseConfigured && supabase) {
      const { data, error } = playerAccount?.authToken
        ? await supabase.rpc('upsert_account_review', {
            p_auth_token: playerAccount.authToken,
            p_company: company.trim(),
            p_project_name: projectName.trim(),
            p_rating: rating,
            p_comment: comment.trim(),
          })
        : await supabase.rpc(isEditing ? 'update_own_review' : 'create_own_review', {
            p_session_token: sessionToken,
            p_author_name: effectiveName,
            p_company: company.trim(),
            p_project_name: projectName.trim(),
            p_rating: rating,
            p_comment: comment.trim(),
          });

      if (error) {
        if (error.message?.includes('SESSION_ALREADY_REVIEWED')) {
          setFeedbackMsg('Ya dejaste una reseña en esta sesión. Podés editarla o borrarla.');
          await loadAll();
        } else {
          setFeedbackMsg(
            'No se pudo guardar la reseña. Verificá tu conexión o ejecutá las migraciones en Supabase.'
          );
        }
      } else {
        const saved = (Array.isArray(data) ? data[0] : data) as OwnReviewItem | undefined;
        if (saved) {
          setOwnReview(saved);
          saveCachedOwnReview(saved);
        }
        setFeedbackMsg(
          isEditing
            ? '¡Tu reseña fue actualizada correctamente!'
            : playerAccount
              ? '¡Gracias! Tu reseña quedó vinculada a tu cuenta y podés editarla desde cualquier dispositivo.'
              : '¡Gracias por tu reseña! Ya podés editarla o borrarla cuando quieras.'
        );
        setIsEditing(false);
        setShowForm(false);
        await loadAll();
      }
    } else {
      // Demo preview mode without .env
      const localItem: OwnReviewItem = {
        id: isEditing && ownReview ? ownReview.id : `local-${Date.now()}`,
        author_name: effectiveName,
        company: company.trim(),
        project_name: projectName.trim(),
        rating,
        comment: comment.trim(),
        approved: true,
        created_at:
          isEditing && ownReview ? ownReview.created_at : new Date().toISOString(),
      };
      setOwnReview(localItem);
      saveCachedOwnReview(localItem);
      setReviews((prev) =>
        isEditing
          ? prev.map((r) => (r.id === localItem.id ? localItem : r))
          : [localItem, ...prev]
      );
      setFeedbackMsg(
        isEditing
          ? '¡Reseña editada en modo vista previa!'
          : '¡Reseña guardada en modo vista previa!'
      );
      setIsEditing(false);
      setShowForm(false);
    }

    setSubmitting(false);
  };

  const handleDeleteOwnReview = async () => {
    if (!ownReview) return;
    setDeleting(true);
    setFeedbackMsg(null);

    if (isSupabaseConfigured && supabase) {
      let deletedOk = false;
      if (playerAccount?.authToken) {
        const { data: accDel, error: accErr } = await supabase.rpc('delete_account_review', {
          p_auth_token: playerAccount.authToken,
        });
        if (!accErr && accDel) deletedOk = true;
      }
      if (!deletedOk) {
        const { error } = await supabase.rpc('delete_own_review', {
          p_session_token: sessionToken,
        });
        if (!error) deletedOk = true;
      }
      if (!deletedOk) {
        setFeedbackMsg('No se pudo borrar la reseña. Intentá de nuevo.');
      } else {
        const deletedId = ownReview.id;
        setOwnReview(null);
        saveCachedOwnReview(null);
        setReviews((prev) => prev.filter((r) => r.id !== deletedId));
        setConfirmDelete(false);
        setIsEditing(false);
        setFeedbackMsg('Tu reseña fue borrada. Podés escribir una nueva si querés.');
        await loadAll();
      }
    } else {
      const deletedId = ownReview.id;
      setOwnReview(null);
      saveCachedOwnReview(null);
      setReviews((prev) => prev.filter((r) => r.id !== deletedId));
      setConfirmDelete(false);
      setIsEditing(false);
      setFeedbackMsg('Tu reseña fue borrada.');
    }

    setDeleting(false);
  };

  const handleCopyClientLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?resena=1`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore clipboard errors on non-https
    }
  };

  const handleAccountAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAuthenticate) return;
    setAuthError(null);
    setAuthBusy(true);
    const res = await onAuthenticate(authMode, authName, authPass);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthError(res.error ?? 'No se pudo autenticar.');
      return;
    }
    setAuthName('');
    setAuthPass('');
    setShowAuthBox(false);
  };

  // Avoid duplicating ownReview inside the public list when already approved
  const publicReviews = ownReview
    ? reviews.filter((r) => r.id !== ownReview.id)
    : reviews;

  return (
    <div className="reviews-section">
      {/* Unified Account Banner (shared with RobotRun & Office Chat) */}
      {onAuthenticate && (
        <div className="reviews-account-bar">
          {playerAccount ? (
            <div className="reviews-account-bar__signed">
              <div className="reviews-account-bar__info">
                <BadgeCheck size={16} className="reviews-account-bar__icon" />
                <span>
                  Cuenta conectada: <strong>{playerAccount.playerName}</strong> · Tu reseña se
                  sincroniza en todos tus dispositivos.
                </span>
              </div>
              {onLogout && (
                <button
                  type="button"
                  className="review-action-btn"
                  onClick={() => {
                    onLogout();
                    setOwnReview(null);
                  }}
                >
                  <LogOut size={13} />
                  <span>Salir</span>
                </button>
              )}
            </div>
          ) : (
            <div className="reviews-account-bar__guest">
              <span>
                ¿Ya creaste tu cuenta en <strong>RobotRun</strong>? Iniciá sesión para dejar o
                editar tu reseña desde cualquier dispositivo.
              </span>
              <button
                type="button"
                className="review-action-btn"
                onClick={() => {
                  setShowAuthBox((v) => !v);
                  setAuthError(null);
                }}
              >
                <LogIn size={13} />
                <span>{showAuthBox ? 'Ocultar' : 'Usar mi cuenta'}</span>
              </button>
            </div>
          )}

          {showAuthBox && !playerAccount && (
            <form className="reviews-auth-inline" onSubmit={handleAccountAuth}>
              <div className="office-chat-auth__tabs">
                <button
                  type="button"
                  className={authMode === 'login' ? 'active' : ''}
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                  }}
                >
                  <LogIn size={13} /> Iniciar sesión
                </button>
                <button
                  type="button"
                  className={authMode === 'register' ? 'active' : ''}
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                >
                  <UserPlus size={13} /> Crear cuenta
                </button>
              </div>
              <div className="reviews-auth-inline__fields">
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={40}
                  placeholder="Nombre y Apellido"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                />
                <div className="office-chat-auth__pass">
                  <input
                    type={showAuthPass ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={40}
                    placeholder="Contraseña (mín. 4)"
                    value={authPass}
                    onChange={(e) => setAuthPass(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAuthPass((v) => !v)}
                    aria-label={showAuthPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showAuthPass ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <button type="submit" className="btn btn--primary" disabled={authBusy}>
                  {authBusy
                    ? 'Verificando...'
                    : authMode === 'login'
                      ? 'Entrar'
                      : 'Crear cuenta'}
                </button>
              </div>
              {authError && <p className="office-chat-error">{authError}</p>}
            </form>
          )}
        </div>
      )}

      <div className="reviews-toolbar">
        {!ownReview ? (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setIsEditing(false);
              setShowForm((s) => !s);
              setFeedbackMsg(null);
            }}
          >
            {showForm ? 'Ver reseñas' : 'Escribir una reseña'}
          </button>
        ) : (
          <span className="reviews-session-badge">
            ✓ Ya dejaste tu reseña en esta sesión
          </span>
        )}

        <button
          type="button"
          className="btn btn--ghost"
          onClick={handleCopyClientLink}
          title="Copiá este link para mandarlo por WhatsApp a tus clientes"
        >
          {copiedLink ? <Check size={15} /> : <Copy size={15} />}
          {copiedLink ? '¡Link copiado!' : 'Link para clientes (?resena=1)'}
        </button>
      </div>

      {feedbackMsg && <p className="review-feedback">{feedbackMsg}</p>}

      {/* Own review card with Edit & Delete controls */}
      {ownReview && !isEditing && (
        <article className="review-card review-card--own">
          <div className="review-card__own-header">
            <span className="review-own-badge">
              Tu reseña · {ownReview.approved ? 'Publicada' : 'Pendiente de aprobación'}
            </span>
            <div className="review-own-actions">
              {!confirmDelete ? (
                <>
                  <button
                    type="button"
                    className="review-action-btn"
                    onClick={startEditing}
                  >
                    <Pencil size={14} />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    className="review-action-btn review-action-btn--danger"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={14} />
                    <span>Borrar</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="review-action-btn review-action-btn--danger-solid"
                    disabled={deleting}
                    onClick={handleDeleteOwnReview}
                  >
                    {deleting ? 'Borrando...' : 'Sí, borrar'}
                  </button>
                  <button
                    type="button"
                    className="review-action-btn"
                    onClick={() => setConfirmDelete(false)}
                  >
                    <X size={14} />
                    <span>Cancelar</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="review-card__stars" aria-label={`${ownReview.rating} de 5`}>
            {Array.from({ length: 5 }).map((_, idx) => (
              <Star
                key={idx}
                size={15}
                className={idx < ownReview.rating ? 'star--filled' : 'star--empty'}
                fill={idx < ownReview.rating ? 'currentColor' : 'none'}
              />
            ))}
          </div>
          <p className="review-card__comment">"{ownReview.comment}"</p>
          <div className="review-card__author">
            <strong>{ownReview.author_name}</strong>
            <span>
              {[ownReview.company, ownReview.project_name].filter(Boolean).join(' · ')}
            </span>
          </div>
        </article>
      )}

      {showForm && (
        <form className="review-form" onSubmit={handleSubmit}>
          <div className="review-form__row">
            <label>
              {playerAccount ? 'Tu nombre (cuenta verificada) *' : 'Tu nombre *'}
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                placeholder="Ej: Martín Gómez"
                value={playerAccount ? playerAccount.playerName : authorName}
                readOnly={Boolean(playerAccount)}
                onChange={(e) => setAuthorName(e.target.value)}
              />
            </label>
            <label>
              Empresa / Emprendimiento
              <input
                type="text"
                maxLength={80}
                placeholder="Ej: Café Sur"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </label>
          </div>

          <div className="review-form__row">
            <label>
              Proyecto que realizamos
              <input
                type="text"
                maxLength={80}
                placeholder="Ej: Página web / App"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
              />
            </label>
            <div className="rating-picker">
              <span>Calificación</span>
              <div className="rating-stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`star-btn ${n <= rating ? 'star-btn--active' : ''}`}
                    aria-label={`${n} estrellas`}
                  >
                    <Star size={20} fill={n <= rating ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label>
            ¿Cómo fue tu experiencia trabajando conmigo? *
            <textarea
              required
              minLength={5}
              maxLength={600}
              rows={3}
              placeholder="Contá brevemente qué te pareció el resultado..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </label>

          <div className="review-form__actions">
            <button
              type="submit"
              className="btn btn--primary"
              disabled={submitting}
            >
              <Send size={15} />
              {submitting
                ? 'Guardando...'
                : isEditing
                  ? 'Guardar cambios'
                  : 'Enviar reseña'}
            </button>
            {isEditing && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={cancelForm}
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}

      {loading ? (
        <p className="about-bio">Cargando reseñas...</p>
      ) : publicReviews.length === 0 && !ownReview ? (
        <p className="about-bio">
          Todavía no hay reseñas publicadas. ¡Sé el primero en dejar la tuya!
        </p>
      ) : (
        <div className="reviews-grid">
          {publicReviews.map((rev) => (
            <article key={rev.id} className="review-card">
              <div className="review-card__stars" aria-label={`${rev.rating} de 5`}>
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    size={15}
                    className={idx < rev.rating ? 'star--filled' : 'star--empty'}
                    fill={idx < rev.rating ? 'currentColor' : 'none'}
                  />
                ))}
              </div>
              <p className="review-card__comment">"{rev.comment}"</p>
              <div className="review-card__author">
                <strong>{rev.author_name}</strong>
                <span>
                  {[rev.company, rev.project_name].filter(Boolean).join(' · ')}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
