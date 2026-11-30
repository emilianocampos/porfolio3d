// Vercel Serverless Function: /api/assistant
// Uses Gemini 2.5 Flash via GEMINI_API_KEY (server-side only, never exposed to browser)

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface AssistantAction {
  type: 'navigate' | 'open_cv' | 'whatsapp' | 'lead_prompt';
  label: string;
  zoneId?: string;
  whatsappText?: string;
}

interface AssistantPayload {
  reply: string;
  action?: AssistantAction | null;
  mode: 'gemini' | 'smart-fallback';
}

// Simple in-memory IP rate limit (per serverless instance)
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now > entry.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 18) return false;
  entry.count += 1;
  return true;
}

const SYSTEM_INSTRUCTION = `Sos el Robot Secretario IA oficial de Emiliano Campos dentro de su Portfolio 3D interactivo.
Hablás en español rioplatense (vos, podés, mirá), con tono profesional, cálido, conciso (máximo 3-4 oraciones por respuesta) y orientado a ayudar a recruiters y clientes.

Información real de Emiliano Campos:
- Rol: Frontend Developer especializado en React, TypeScript, Next.js, Three.js / React Three Fiber, Tailwind CSS, Node.js, PostgreSQL y Supabase.
- Ubicación: Trelew, Chubut, Argentina (trabaja remoto para todo el mundo).
- Proyectos reales destacados:
  1. MambaQR: plataforma de menús digitales con IA y QR para gastronomía.
  2. Carrito Take-Away (carrito-carta-digital.vercel.app): SaaS multi-tenant para carritos de comida y food trucks con carta digital para comprar online, estado del pedido en tiempo real, comandera en vivo y notificaciones instantáneas de pagos y pedidos.
  3. MambaGym (mambagym.vercel.app): app SaaS para gimnasios que administra alumnos, clases, rutinas con IA, Mercado Pago y tienda online incluida.
  4. MiTienda (e-commerce-k-opal.vercel.app): e-commerce de ropa urbana con catálogo, outfits y panel admin.
  5. Web de Psicología (psicologa.emixion17.workers.dev): web profesional con WhatsApp y formulario de email.
  6. Estudio Jurídico (abogado.emixion17.workers.dev): web elegante para abogados y consultas legales.
  7. Cuki Nails: sistema web de turnos online y gestión de clientes.
  8. Mascotas Trelew: plataforma solidaria de adopción y mascotas perdidas (salió en diario y radio).
  9. Klonfark: e-commerce de ropa y suplementos.
  10. Calculadora IMC: app web de salud rápida y responsive.
- Cosas para hacer en esta oficina 3D: ver su CV en la columna blanca, mirar sus Proyectos en la TV gigante, leer notas de Prensa, jugar al minijuego RobotRun (con cuenta y Top 7 en vivo), saltar en el trampolín, dejar Me Gusta, dejar una Reseña o chatear en vivo con otros visitantes.
- Contacto directo: WhatsApp +54 9 280 419-8600, LinkedIn (https://www.linkedin.com/in/emiliano-campos/), Instagram (@elbananolaa), YouTube (@elbananola) y Facebook (cpjmsec).

IMPORTANTE: Respondé SIEMPRE en JSON válido con este formato exacto (sin markdown ni bloques de código):
{
  "reply": "tu respuesta clara y breve",
  "action": null o uno de:
    { "type": "navigate", "zoneId": "projects" | "about" | "skills" | "press" | "reviews" | "contact" | "minigame", "label": "Texto corto del botón" }
    { "type": "open_cv", "label": "Abrir Currículum PDF" }
    { "type": "whatsapp", "label": "Escribir por WhatsApp", "whatsappText": "mensaje prearmado" }
    { "type": "lead_prompt", "label": "Dejar mis datos para que Emiliano me contacte" }
}`;

function smartFallback(userText: string): AssistantPayload {
  const q = userText.toLowerCase();

  if (q.includes('cv') || q.includes('curr') || q.includes('resume')) {
    return {
      reply:
        '¡Claro! Podés abrir y descargar el Currículum Vitae actualizado de Emiliano en PDF acá mismo, o verlo colgado en la columna blanca de la oficina.',
      action: { type: 'open_cv', label: 'Abrir Currículum PDF' },
      mode: 'smart-fallback',
    };
  }
  if (q.includes('proyect') || q.includes('trabajo') || q.includes('mamba') || q.includes('cuki')) {
    return {
      reply:
        'Emiliano desarrolló proyectos reales en producción como MambaQR (menús con IA), Cuki Nails (turnos online), Mascotas Trelew (salió en diarios y radio) y Klonfark. ¿Querés que te lleve al escritorio de Proyectos?',
      action: { type: 'navigate', zoneId: 'projects', label: 'Ir a Proyectos' },
      mode: 'smart-fallback',
    };
  }
  if (q.includes('skill') || q.includes('tecnolog') || q.includes('stack') || q.includes('react')) {
    return {
      reply:
        'Su stack principal es React, TypeScript, Next.js, Three.js / React Three Fiber, Tailwind CSS, Node.js, PostgreSQL y Supabase, con foco en rendimiento 60 FPS y producto.',
      action: { type: 'navigate', zoneId: 'skills', label: 'Ver Skills completas' },
      mode: 'smart-fallback',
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
        'Emiliano diseña páginas web, tiendas, sistemas de turnos y experiencias 3D a medida para negocios y empresas. Podés dejarme tus datos acá para que te contacte hoy mismo o escribirle directo por WhatsApp.',
      action: {
        type: 'lead_prompt',
        label: 'Dejar mis datos para cotizar',
      },
      mode: 'smart-fallback',
    };
  }
  if (q.includes('juego') || q.includes('robotrun') || q.includes('top') || q.includes('bowling')) {
    return {
      reply:
        'En la oficina podés jugar a RobotRun (creás tu cuenta y competís por el Top 7 en la pared) o tirar unos strikes en la pista de Bowling 3D al lado de Skills. ¿Vamos al minijuego?',
      action: { type: 'navigate', zoneId: 'minigame', label: 'Ir a RobotRun' },
      mode: 'smart-fallback',
    };
  }
  if (q.includes('prensa') || q.includes('diario') || q.includes('radio')) {
    return {
      reply:
        'El proyecto Mascotas Trelew de Emiliano salió en Diario Jornada y Radio 3. Te puedo llevar directo al muro de Prensa para ver los recortes.',
      action: { type: 'navigate', zoneId: 'press', label: 'Ver Prensa' },
      mode: 'smart-fallback',
    };
  }

  return {
    reply:
      '¡Hola! Soy el Secretario IA de Emiliano Campos. Te puedo contar sobre sus proyectos reales, su stack React/TypeScript, abrirte su currículum en PDF o tomar tus datos si buscás crear una web o sistema a medida. ¿Qué te gustaría ver?',
    action: { type: 'navigate', zoneId: 'projects', label: 'Explorar Proyectos' },
    mode: 'smart-fallback',
  };
}

// Standard Vercel Serverless handler (compatible with Node runtime)
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const ip =
    String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();

  if (!checkRateLimit(ip)) {
    res.status(429).json({
      reply: 'Estás enviando mensajes muy rápido. Esperá unos segundos y volvé a escribirme.',
      action: null,
      mode: 'smart-fallback',
    });
    return;
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const messages: ChatTurn[] = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
  const visitorName = typeof body.visitorName === 'string' ? body.visitorName.trim().slice(0, 40) : '';
  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === 'user')?.content?.trim().slice(0, 500) || '';

  if (!lastUserMsg) {
    res.status(400).json({ error: 'Empty message' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(200).json(smartFallback(lastUserMsg));
    return;
  }

  try {
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.content || '').slice(0, 500) }],
    }));

    const sysText = visitorName
      ? `${SYSTEM_INSTRUCTION}\nEl visitante conectado se llama: ${visitorName}.`
      : SYSTEM_INSTRUCTION;

    const candidateModels = [
      'gemini-3-flash-preview',
      'gemini-flash-latest',
      'gemini-3.1-flash-lite-preview',
    ];

    let data: any = null;
    for (const model of candidateModels) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysText }] },
          contents,
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 1024,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      });
      if (response.ok) {
        data = await response.json();
        break;
      }
    }

    if (!data) {
      res.status(200).json(smartFallback(lastUserMsg));
      return;
    }

    const rawText: string =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
        res.status(200).json({
          reply: parsed.reply.trim(),
          action: parsed.action ?? null,
          mode: 'gemini',
        } satisfies AssistantPayload);
        return;
      }
    } catch {
      if (rawText.trim()) {
        res.status(200).json({
          reply: rawText.trim().slice(0, 500),
          action: null,
          mode: 'gemini',
        } satisfies AssistantPayload);
        return;
      }
    }

    res.status(200).json(smartFallback(lastUserMsg));
  } catch {
    res.status(200).json(smartFallback(lastUserMsg));
  }
}
