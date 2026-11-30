import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  MessageCircle,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import type { OfficeChatMessage } from '../../hooks/useOfficeChat';
import type { RobotRunAccount } from '../../hooks/useRobotRunLeaderboard';

interface OfficeChatProps {
  isOpen: boolean;
  onToggle: () => void;
  onlineCount: number;
  messages: OfficeChatMessage[];
  loading: boolean;
  sending: boolean;
  unreadCount: number;
  error: string | null;
  onClearError: () => void;
  onSendMessage: (text: string) => Promise<boolean>;
  account: RobotRunAccount | null;
  guestName: string;
  onAuthenticate: (
    mode: 'register' | 'login',
    fullName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; account?: RobotRunAccount }>;
  onLogout: () => void;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function OfficeChat({
  isOpen,
  onToggle,
  onlineCount,
  messages,
  loading,
  sending,
  unreadCount,
  error,
  onClearError,
  onSendMessage,
  account,
  guestName,
  onAuthenticate,
  onLogout,
}: OfficeChatProps) {
  const [draft, setDraft] = useState('');
  const [showAuthBox, setShowAuthBox] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    const text = draft;
    setDraft('');
    const ok = await onSendMessage(text);
    if (!ok) {
      setDraft(text);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  return (
    <div className="office-chat-root">
      {!isOpen && (
        <button
          type="button"
          className="office-chat-fab"
          onClick={onToggle}
          aria-label="Abrir chat en tiempo real"
          title="Chat en vivo de la oficina 3D"
        >
          <MessageCircle size={18} />
          <span className="office-chat-fab__label">Chat</span>
          <span className="office-chat-fab__online" aria-label={`${onlineCount} en línea`}>
            {onlineCount}
          </span>
          {unreadCount > 0 && (
            <span className="office-chat-fab__badge">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      )}

      {isOpen && (
        <section
          className="office-chat-panel"
          aria-label="Chat en tiempo real de la oficina 3D"
        >
          <header className="office-chat-header">
            <div className="office-chat-header__title">
              <MessageCircle size={16} />
              <span>Chat en vivo</span>
              <span className="office-chat-online-pill">
                <span className="office-chat-online-dot" />
                {onlineCount}
              </span>
            </div>

            <div className="office-chat-header__actions">
              {account ? (
                <button
                  type="button"
                  className="office-chat-acct-btn office-chat-acct-btn--verified"
                  onClick={onLogout}
                  title="Cerrar sesión de cuenta"
                >
                  <BadgeCheck size={14} />
                  <span>{account.playerName.split(' ')[0]}</span>
                  <LogOut size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  className="office-chat-acct-btn"
                  onClick={() => {
                    setShowAuthBox((v) => !v);
                    setAuthError(null);
                  }}
                  title="Usá tu cuenta de RobotRun para chatear verificado"
                >
                  <LogIn size={13} />
                  <span>Cuenta</span>
                </button>
              )}

              <button
                type="button"
                className="office-chat-close"
                onClick={onToggle}
                aria-label="Cerrar chat"
              >
                <X size={16} />
              </button>
            </div>
          </header>

          {showAuthBox && !account && (
            <form className="office-chat-auth" onSubmit={handleAuthSubmit}>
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
              <p className="office-chat-auth__hint">
                La misma cuenta sirve para RobotRun, el Chat y Reseñas.
              </p>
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
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={40}
                  placeholder="Contraseña (mín. 4)"
                  value={authPass}
                  onChange={(e) => setAuthPass(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              {authError && <p className="office-chat-error">{authError}</p>}
              <button type="submit" className="office-chat-auth__submit" disabled={authBusy}>
                {authBusy
                  ? 'Verificando...'
                  : authMode === 'login'
                    ? 'Entrar con mi cuenta'
                    : 'Crear cuenta'}
              </button>
            </form>
          )}

          <div className="office-chat-messages">
            {loading ? (
              <p className="office-chat-empty">Cargando mensajes...</p>
            ) : messages.length === 0 ? (
              <p className="office-chat-empty">
                ¡Sé el primero en saludar en la oficina 3D! Tu mensaje también aparece arriba de tu robot.
              </p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="office-chat-msg">
                  <div className="office-chat-msg__meta">
                    <span
                      className="office-chat-msg__dot"
                      style={{ backgroundColor: m.sender_color || '#38bdf8' }}
                    />
                    <strong className="office-chat-msg__name">{m.sender_name}</strong>
                    {m.is_verified && (
                      <span
                        className="office-chat-verified"
                        title="Cuenta verificada (RobotRun / Portfolio)"
                      >
                        <BadgeCheck size={13} />
                      </span>
                    )}
                    <span className="office-chat-msg__time">{formatTime(m.created_at)}</span>
                  </div>
                  <p className="office-chat-msg__text">{m.message}</p>
                </div>
              ))
            )}
            <div ref={listEndRef} />
          </div>

          {error && (
            <div className="office-chat-error-bar">
              <span>{error}</span>
              <button type="button" onClick={onClearError} aria-label="Cerrar aviso">
                <X size={13} />
              </button>
            </div>
          )}

          <form className="office-chat-form" onSubmit={handleSend}>
            <input
              ref={inputRef}
              type="text"
              maxLength={280}
              placeholder={
                account
                  ? `Escribir como ${account.playerName}...`
                  : `Escribir como ${guestName}...`
              }
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              className="office-chat-send"
              disabled={sending || !draft.trim()}
              aria-label="Enviar mensaje"
            >
              <Send size={15} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
