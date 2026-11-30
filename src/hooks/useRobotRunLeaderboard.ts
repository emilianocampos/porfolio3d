import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface RobotRunScore {
  id: string;
  player_name: string;
  best_score: number;
  updated_at?: string;
}

export interface RobotRunAccount {
  playerName: string;
  bestScore: number;
  authToken: string;
}

const ACCOUNT_STORAGE_KEY = 'portfolio_robotrun_account_v2';
const LOCAL_ACCOUNTS_KEY = 'portfolio_robotrun_local_accounts_v2';

function readStoredAccount(): RobotRunAccount | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RobotRunAccount) : null;
  } catch {
    return null;
  }
}

function saveStoredAccount(acc: RobotRunAccount | null) {
  if (typeof window === 'undefined') return;
  try {
    if (acc) {
      window.localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(acc));
    } else {
      window.localStorage.removeItem(ACCOUNT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface LocalAccountRecord {
  playerName: string;
  key: string;
  password: string;
  bestScore: number;
  authToken: string;
}

function readLocalAccounts(): LocalAccountRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as LocalAccountRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalAccounts(list: LocalAccountRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function useRobotRunLeaderboard() {
  const [account, setAccount] = useState<RobotRunAccount | null>(() =>
    readStoredAccount()
  );
  const [topScores, setTopScores] = useState<RobotRunScore[]>(() => {
    if (isSupabaseConfigured) return [];
    return readLocalAccounts()
      .filter((a) => a.bestScore > 0)
      .sort((a, b) => b.bestScore - a.bestScore)
      .slice(0, 7)
      .map((a) => ({
        id: a.authToken,
        player_name: a.playerName,
        best_score: a.bestScore,
      }));
  });

  const fetchTop7 = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const { data, error } = await supabase.rpc('get_robotrun_top7');
    if (!error && Array.isArray(data)) {
      setTopScores(data as RobotRunScore[]);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    fetchTop7();

    const channel = supabase
      .channel('robotrun-leaderboard-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'robotrun_scores' },
        () => {
          fetchTop7();
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [fetchTop7]);

  const authenticate = useCallback(
    async (
      mode: 'register' | 'login',
      playerName: string,
      password: string
    ): Promise<{ ok: boolean; error?: string; account?: RobotRunAccount }> => {
      const cleanName = playerName.trim().slice(0, 40);
      if (cleanName.length < 2) {
        return { ok: false, error: 'Ingresá tu nombre y apellido (mínimo 2 letras).' };
      }
      if (password.length < 4) {
        return { ok: false, error: 'La contraseña debe tener al menos 4 caracteres.' };
      }

      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('robotrun_auth', {
          p_mode: mode,
          p_player_name: cleanName,
          p_password: password,
        });

        if (error) {
          const msg = error.message || '';
          if (msg.includes('USER_EXISTS')) {
            return {
              ok: false,
              error: 'Ese nombre ya tiene cuenta. Tocá "Iniciar sesión" con tu contraseña.',
            };
          }
          if (msg.includes('INVALID_CREDENTIALS')) {
            return {
              ok: false,
              error: 'Nombre o contraseña incorrectos. Verificá los datos.',
            };
          }
          return {
            ok: false,
            error: 'No se pudo conectar. Asegurate de ejecutar la migración 002 en Supabase.',
          };
        }

        const row = (Array.isArray(data) ? data[0] : data) as
          | { player_name: string; best_score: number; auth_token: string }
          | undefined;
        if (!row) {
          return { ok: false, error: 'Error inesperado al iniciar sesión.' };
        }

        const nextAcc: RobotRunAccount = {
          playerName: row.player_name,
          bestScore: row.best_score,
          authToken: row.auth_token,
        };
        setAccount(nextAcc);
        saveStoredAccount(nextAcc);
        await fetchTop7();
        return { ok: true, account: nextAcc };
      }

      // Local demo mode fallback
      const key = cleanName.toLowerCase().replace(/\s+/g, ' ');
      const list = readLocalAccounts();
      const existing = list.find((a) => a.key === key);

      if (mode === 'register') {
        if (existing) {
          return {
            ok: false,
            error: 'Ese nombre ya existe. Usá "Iniciar sesión" con tu contraseña.',
          };
        }
        const rec: LocalAccountRecord = {
          playerName: cleanName,
          key,
          password,
          bestScore: 0,
          authToken: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        };
        saveLocalAccounts([...list, rec]);
        const nextAcc: RobotRunAccount = {
          playerName: rec.playerName,
          bestScore: 0,
          authToken: rec.authToken,
        };
        setAccount(nextAcc);
        saveStoredAccount(nextAcc);
        return { ok: true, account: nextAcc };
      }

      if (!existing || existing.password !== password) {
        return { ok: false, error: 'Nombre o contraseña incorrectos.' };
      }
      const nextAcc: RobotRunAccount = {
        playerName: existing.playerName,
        bestScore: existing.bestScore,
        authToken: existing.authToken,
      };
      setAccount(nextAcc);
      saveStoredAccount(nextAcc);
      return { ok: true, account: nextAcc };
    },
    [fetchTop7]
  );

  const logout = useCallback(() => {
    setAccount(null);
    saveStoredAccount(null);
  }, []);

  const submitScore = useCallback(
    async (score: number) => {
      if (!account) return;
      const cleanScore = Math.max(0, Math.floor(score));
      if (cleanScore <= 0) return;

      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('submit_robotrun_score', {
          p_auth_token: account.authToken,
          p_score: cleanScore,
        });
        if (!error) {
          const row = (Array.isArray(data) ? data[0] : data) as
            | { player_name: string; best_score: number }
            | undefined;
          if (row) {
            const updated: RobotRunAccount = {
              ...account,
              bestScore: row.best_score,
            };
            setAccount(updated);
            saveStoredAccount(updated);
          }
          await fetchTop7();
        }
      } else {
        const list = readLocalAccounts();
        const next = list.map((a) =>
          a.authToken === account.authToken
            ? { ...a, bestScore: Math.max(a.bestScore, cleanScore) }
            : a
        );
        saveLocalAccounts(next);
        const best = Math.max(account.bestScore, cleanScore);
        const updated: RobotRunAccount = { ...account, bestScore: best };
        setAccount(updated);
        saveStoredAccount(updated);
        setTopScores(
          next
            .filter((a) => a.bestScore > 0)
            .sort((a, b) => b.bestScore - a.bestScore)
            .slice(0, 7)
            .map((a) => ({
              id: a.authToken,
              player_name: a.playerName,
              best_score: a.bestScore,
            }))
        );
      }
    },
    [account, fetchTop7]
  );

  return { account, topScores, authenticate, logout, submitScore };
}
