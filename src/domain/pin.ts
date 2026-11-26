import type { User } from './types';

/** sha256(salt + ':' + pin) en hexadecimal; igual que create_staff() en supabase/schema.sql. */
export async function hashPin(salt: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkPin(user: User, pin: string): Promise<boolean> {
  if (user.pinHash && user.salt) return (await hashPin(user.salt, pin)) === user.pinHash;
  return user.pin !== undefined && user.pin === pin;
}
