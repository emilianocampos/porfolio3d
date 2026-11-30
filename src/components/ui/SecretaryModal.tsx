import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Compass,
  FileText,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type { ZoneId } from '../../data/portfolioData';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

interface AssistantAction {
  type: 'navigate' | 'open_cv' | 'whatsapp' | 'lead_prompt';
  label: string;
  zoneId?: ZoneId;
  whatsappText?: string;
}

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  action?: AssistantAction | null;
}

interface SecretaryModalProps {
  open: boolean;
  visitorName?: string | null;
  onClose: () => void;
  onNavigateZone: (id: ZoneId) => void;
  onOpenCV: () => void;
}

const WHATSAPP_NUMBER = '5492804198600';

const QUICK_PROMPTS = [
  '¿Qué proyectos reales hizo Emiliano?',
  'Quiero ver su Currículum PDF',
  'Quiero presupuestar una web o sistema',
  '¿Qué puedo hacer en esta oficina 3D?',
];

function localSmartReply(userText: string): { reply: string; action: AssistantAction | null } {
  const q = userText.toLowerCase();
  if (q.includes('cv') || q.includes('curr') || q.includes('resume')) {
    return {
      reply:
        '¡Claro! Podés ver y descargar el Currículum Vitae actualizado de Emiliano en PDF acá mismo, o tocarlo en la columna blanca de la oficina.',
      action: { type: 'open_cv', label: 'Abrir Currículum PDF' },
    };
  }
  if (q.includes('proyect') || q.includes('trabajo') || q.includes('mamba') || q.includes('cuki')) {
    return {
      reply:
        'Emiliano creó sistemas reales en producción como MambaQR (menús digitales con IA), Cuki Nails (turnos online), Mascotas Trelew (destacado en diarios y radio) y Klonfark. ¿Querés que te guíe al escritorio de Proyectos?',
      action: { type: 'navigate', zoneId: 'projects', label: 'Ir a Proyectos' },
    };
  }
  if (q.includes('skill') || q.includes('tecnolog') || q.includes('stack') || q.includes('react')) {
    return {
      reply:
        'Su stack principal es React, TypeScript, Next.js, Three.js / React Three Fiber, Tailwind CSS, Node.js, PostgreSQL y Supabase, enfocado en producto y alto rendimiento.',
      action: { type: 'navigate', zoneId: 'skills', label: 'Ver Skills completas' },
    };
  }
  if (
    q.includes('precio') ||
    q.includes('presup') ||
    q.includes('web') ||
    q.includes('sistema') ||
    q.includes('negocio') ||
    q.includes('contrat') ||
    q.includes('contact') ||
    q.includes('reuni')
  ) {
    return {
      reply:
        'Emiliano diseña páginas web, tiendas, sistemas a medida y experiencias 3D para negocios y empresas. Dejame tus datos acá abajo para que te contacte hoy mismo o escribime directo por WhatsApp.',
      action: { type: 'lead_prompt', label: 'Dejar mis datos para cotizar' },
    };
  }
  if (q.includes('juego') || q.includes('robotrun') || q.includes('top') || q.includes('bowling') || q.includes('hacer')) {
    return {
      reply:
        'En esta oficina 3D podés jugar a RobotRun (con cuenta y Top 7 en vivo), saltar en el trampolín, ver su CV, dejar una reseña y chatear en vivo con otros visitantes.',
      action: { type: 'navigate', zoneId: 'minigame', label: 'Probar RobotRun 3D' },
    };
  }
  return {
    reply:
      '¡Hola! Soy el Robot Secretario IA de Emiliano Campos. Te puedo mostrar sus proyectos reales, abrir su CV en PDF, guiarte por la oficina o tomar tu consulta si querés desarrollar una web o sistema.',
    action: { type: 'navigate', zoneId: 'projects', label: 'Explorar Proyectos' },
  };
}

export function SecretaryModal({
  open,
  visitorName,
  onClose,
  onNavigateZone,
  onOpenCV,
}: SecretaryModalProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        '¡Hola! Soy el Secretario IA de Emiliano Campos. Preguntame sobre sus proyectos, experiencia React/TypeScript, su CV o dejame tu consulta si querés un sistema web para tu negocio.',
      action: { type: 'open_cv', label: 'Ver Currículum PDF' },
    },
  ]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);

  // Lead capture inline form
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [leadName, setLeadName] = useState(visitorName ?? '');
  const [leadContact, setLeadContact] = useState('');
  const [leadType, setLeadType] = useState('Sitio web / Sistema a medida');
  const [leadDetails, setLeadDetails] = useState('');
  const [leadSaving, setLeadSaving] = useState(false);
  const [leadSaved, setLeadSaved] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (visitorName && !leadName) {
      setLeadName(visitorName);
    }
  }, [visitorName, leadName]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, showLeadForm]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!open) return null;

  const sendQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || thinking) return;

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setThinking(true);

    try {
      const resp = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorName: visitorName ?? '',
          messages: nextHistory.slice(-10).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data && typeof data.reply === 'string') {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              content: data.reply,
              action: data.action ?? null,
            },
          ]);
          setThinking(false);
          return;
        }
      }
    } catch {
      // Local vite dev server without /api/assistant — fall back cleanly
    }

    const fallback = localSmartReply(clean);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: fallback.reply,
        action: fallback.action,
      },
    ]);
    setThinking(false);
  };

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'es-AR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
        sendQuestion(transcript);
      }
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleActionClick = (action: AssistantAction) => {
    if (action.type === 'navigate' && action.zoneId) {
      onClose();
      onNavigateZone(action.zoneId);
    } else if (action.type === 'open_cv') {
      onClose();
      onOpenCV();
    } else if (action.type === 'lead_prompt') {
      setShowLeadForm(true);
      setLeadSaved(false);
      setLeadError(null);
    } else if (action.type === 'whatsapp') {
      const msg = encodeURIComponent(
        action.whatsappText || 'Hola Emiliano, vengo desde tu Portfolio 3D y quiero consultarte.'
      );
      window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${msg}`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leadName.trim().length < 2 || leadContact.trim().length < 3 || leadDetails.trim().length < 3) {
      setLeadError('Completá tu nombre, contacto (WhatsApp o email) y contame brevemente qué necesitás.');
      return;
    }
    setLeadSaving(true);
    setLeadError(null);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('save_assistant_lead', {
        p_visitor_name: leadName.trim(),
        p_contact_info: leadContact.trim(),
        p_project_type: leadType,
        p_details: leadDetails.trim(),
      });
      if (error) {
        setLeadError('No se pudo guardar en Supabase. Verificá la migración 004 o escribí por WhatsApp.');
        setLeadSaving(false);
        return;
      }
    }

    setLeadSaving(false);
    setLeadSaved(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-lead-${Date.now()}`,
        role: 'assistant',
        content: `¡Perfecto, ${leadName.trim()}! Ya registré tu consulta para Emiliano. Si querés respuesta inmediata, también podés mandarle directo por WhatsApp.`,
        action: {
          type: 'whatsapp',
          label: 'Enviar también por WhatsApp',
          whatsappText: `Hola Emiliano, soy ${leadName.trim()}. Te consulto por: ${leadType} — ${leadDetails.trim()}`,
        },
      },
    ]);
  };

  const hasSpeech =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Robot Secretario IA de Emiliano Campos"
      onClick={onClose}
    >
      <div className="secretary-modal" onClick={(e) => e.stopPropagation()}>
        <header className="secretary-header">
          <div className="secretary-header__brand">
            <div className="secretary-avatar">
              <Bot size={20} />
            </div>
            <div>
              <h2>Secretario IA · Emiliano Campos</h2>
              <span>
                <Sparkles size={12} /> Asistente 24/7 · React, Proyectos, CV y Presupuestos
              </span>
            </div>
          </div>
          <button
            type="button"
            className="cv-viewer-close"
            onClick={onClose}
            aria-label="Cerrar secretario IA"
          >
            <X size={18} />
          </button>
        </header>

        <div className="secretary-messages">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`secretary-msg secretary-msg--${m.role}`}
            >
              <p>{m.content}</p>
              {m.role === 'assistant' && m.action && (
                <button
                  type="button"
                  className="secretary-action-btn"
                  onClick={() => handleActionClick(m.action!)}
                >
                  {m.action.type === 'open_cv' && <FileText size={14} />}
                  {m.action.type === 'navigate' && <Compass size={14} />}
                  {m.action.type === 'lead_prompt' && <UserCheck size={14} />}
                  {m.action.type === 'whatsapp' && <MessageSquare size={14} />}
                  <span>{m.action.label}</span>
                </button>
              )}
            </div>
          ))}

          {thinking && (
            <div className="secretary-msg secretary-msg--assistant secretary-msg--typing">
              <span>Escribiendo respuesta...</span>
            </div>
          )}

          {showLeadForm && (
            <form className="secretary-lead-form" onSubmit={handleLeadSubmit}>
              <div className="secretary-lead-form__head">
                <strong>Dejar consulta para Emiliano</strong>
                <button
                  type="button"
                  onClick={() => setShowLeadForm(false)}
                  aria-label="Cerrar formulario"
                >
                  <X size={14} />
                </button>
              </div>
              {leadSaved ? (
                <p className="secretary-lead-ok">
                  <CheckCircle2 size={16} /> ¡Consulta guardada! Emiliano se va a poner en contacto pronto.
                </p>
              ) : (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Tu nombre y apellido *"
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Tu WhatsApp o Email *"
                    value={leadContact}
                    onChange={(e) => setLeadContact(e.target.value)}
                  />
                  <select
                    value={leadType}
                    onChange={(e) => setLeadType(e.target.value)}
                  >
                    <option value="Sitio web / Sistema a medida">Sitio web / Sistema a medida</option>
                    <option value="Tienda online / E-commerce">Tienda online / E-commerce</option>
                    <option value="Experiencia 3D interactiva">Experiencia 3D interactiva</option>
                    <option value="Propuesta laboral / Recruiter">Propuesta laboral / Recruiter</option>
                  </select>
                  <textarea
                    rows={2}
                    required
                    placeholder="Contame brevemente qué necesitás..."
                    value={leadDetails}
                    onChange={(e) => setLeadDetails(e.target.value)}
                  />
                  {leadError && <p className="office-chat-error">{leadError}</p>}
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={leadSaving}
                  >
                    {leadSaving ? 'Guardando...' : 'Enviar consulta'}
                  </button>
                </>
              )}
            </form>
          )}
          <div ref={endRef} />
        </div>

        <div className="secretary-chips">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={thinking}
              onClick={() => sendQuestion(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          className="secretary-input-bar"
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
        >
          <input
            type="text"
            maxLength={400}
            placeholder="Preguntale algo al Secretario IA..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={thinking}
          />
          {hasSpeech && (
            <button
              type="button"
              className={`secretary-mic-btn ${listening ? 'listening' : ''}`}
              onClick={handleVoiceInput}
              title={listening ? 'Detener micrófono' : 'Hablar por micrófono'}
              aria-label="Dictado por voz"
            >
              {listening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          )}
          <button
            type="submit"
            className="office-chat-send"
            disabled={thinking || !input.trim()}
            aria-label="Enviar pregunta"
          >
            <Send size={15} />
          </button>
        </form>
      </div>
    </div>
  );
}
