import { supabase } from './supabase';

/**
 * Official ticket generation accepts only a persisted participation ID.
 * Payment status, participant identity, amount, ticket number and QR token
 * are read and verified by the server; client-supplied verification flags
 * are intentionally ignored.
 */
export async function generateTicketImage({ participantId, programType = 'regular' }) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) throw new Error('Sign in to access your ticket');
  if (!participantId) throw new Error('A participation record is required');

  const response = await fetch('/api/generate-ticket', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + session.access_token
    },
    body: JSON.stringify({ participantId, programType })
  });
  const result = await response.json();
  if (!response.ok || !result.imageUrl) throw new Error(result.error || 'A verified ticket is not available yet');
  return result.imageUrl;
}
