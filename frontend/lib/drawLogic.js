import { supabase } from './supabase';

/**
 * A draw is executed only by the server-side audited RPC.
 * The client never selects a winner and cannot supply eligible tickets.
 */
export async function executeDraw(poolId) {
  try {
    if (!supabase) throw new Error('Database is not configured');
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !session?.access_token) throw new Error('Please sign in as an administrator');
    const response = await fetch('/api/admin/draws/execute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session.access_token
      },
      body: JSON.stringify({ programType: 'regular', poolId })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Draw could not be completed');
    return { success: true, ...result };
  } catch (error) {
    console.error('Draw execution error:', error);
    return { success: false, error: error.message };
  }
}

/** Automatic client-side draw scheduling is intentionally disabled. */
export async function checkAndExecuteDraws() {
  return { success: false, disabled: true, message: 'Draws require an authorized administrator to initiate the server-side audited process.' };
}

export function scheduleDrawChecks() {
  return null;
}
