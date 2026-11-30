import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { RobotRunAccount } from './useRobotRunLeaderboard';

export interface OfficeChatMessage {
  id: string;
  sender_name: string;
  sender_color: string;
  is_verified: boolean;
  message: string;
  created_at: string;
}

interface UseOfficeChatOptions {
  account: RobotRunAccount | null;
  guestName: string;
  senderColor: string;
  isOpen: boolean;
  onSentBubble?: (text: string) => void;
}

const MAX_LOCAL_MESSAGES = 80;

export function useOfficeChat({
  account,
  guestName,
  senderColor,
  isOpen,
  onSentBubble,
}: UseOfficeChatOptions) {
  const [messages, setMessages] = useState<OfficeChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      setUnreadCount(0);
    }
  }, [isOpen]);

  const appendUniqueMessage = useCallback((msg: OfficeChatMessage, countAsUnread: boolean) => {
    let added = false;
    setMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      added = true;
      const next = [...prev, msg];
      return next.length > MAX_LOCAL_MESSAGES ? next.slice(next.length - MAX_LOCAL_MESSAGES) : next;
    });
    if (added && countAsUnread && !isOpenRef.current) {
      setUnreadCount((c) => Math.min(99, c + 1));
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }
    const client = supabase;
    let active = true;

    const loadRecent = async () => {
      try {
        const { data, error: rpcErr } = await client.rpc('get_recent_office_chat', {
          p_limit: 50,
        });
        if (!active) return;
        if (!rpcErr && Array.isArray(data)) {
          setMessages(data as OfficeChatMessage[]);
        }
      } catch {
        // ignore if migration 003 hasn't been executed yet
      } finally {
        if (active) setLoading(false);
      }
    };

    loadRecent();

    const channel = client
      .channel('office-chat-realtime-v1')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'office_chat_messages' },
        (payload) => {
          const row = payload.new as Partial<OfficeChatMessage> | undefined;
          if (!row?.id || !row.message) return;
          appendUniqueMessage(
            {
              id: String(row.id),
              sender_name: String(row.sender_name ?? 'Visitante'),
              sender_color: String(row.sender_color ?? '#38bdf8'),
              is_verified: Boolean(row.is_verified),
              message: String(row.message),
              created_at: String(row.created_at ?? new Date().toISOString()),
            },
            true
          );
        }
      )
      .subscribe();

    return () => {
      active = false;
      client.removeChannel(channel);
    };
  }, [appendUniqueMessage]);

  const sendMessage = useCallback(
    async (rawText: string): Promise<boolean> => {
      const clean = rawText.replace(/\s+/g, ' ').trim().slice(0, 280);
      if (!clean) return false;
      setError(null);

      // Show immediate 3D bubble above local robot & broadcast to peers
      onSentBubble?.(clean);

      if (!isSupabaseConfigured || !supabase) {
        appendUniqueMessage(
          {
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender_name: account?.playerName || guestName,
            sender_color: senderColor,
            is_verified: Boolean(account),
            message: clean,
            created_at: new Date().toISOString(),
          },
          false
        );
        return true;
      }

      setSending(true);
      try {
        const { data, error: rpcErr } = await supabase.rpc('send_office_chat_message', {
          p_auth_token: account?.authToken ?? null,
          p_guest_name: guestName,
          p_sender_color: senderColor,
          p_message: clean,
        });

        if (rpcErr) {
          console.error('[OfficeChat] send_office_chat_message error:', rpcErr);
          const msg = rpcErr.message || '';
          if (msg.includes('RATE_LIMITED')) {
            setError('Esperá un segundo antes de enviar otro mensaje.');
          } else if (msg.includes('EMPTY_MESSAGE')) {
            setError('Escribí un mensaje antes de enviar.');
          } else {
            setError('No se pudo enviar. Verificá la migración 003 en Supabase.');
          }
          return false;
        }

        const inserted = Array.isArray(data)
          ? (data[0] as OfficeChatMessage | undefined)
          : (data as OfficeChatMessage | undefined);

        if (inserted?.id) {
          appendUniqueMessage(inserted, false);
        }
        return true;
      } catch {
        setError('Error de conexión al enviar el mensaje.');
        return false;
      } finally {
        setSending(false);
      }
    },
    [account, guestName, senderColor, onSentBubble, appendUniqueMessage]
  );

  return {
    messages,
    loading,
    sending,
    unreadCount,
    error,
    clearError: () => setError(null),
    sendMessage,
  };
}
