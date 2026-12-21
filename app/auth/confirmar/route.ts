/* Llegada desde el mail de Supabase con su plantilla original: cambia el código por una sesión y lleva a elegir la clave. */
import { NextResponse } from 'next/server';
import { origenDe } from '@/servidor/respuesta';
import { clienteDeSesion } from '@/servidor/supabase';

export async function GET(req: Request) {
  const url = new URL(req.url), base = origenDe(req), codigo = url.searchParams.get('code'), token = url.searchParams.get('token_hash');
  if (token) return NextResponse.redirect(new URL(`/clave?token_hash=${encodeURIComponent(token)}&type=${url.searchParams.get('type') === 'invite' ? 'invite' : 'recovery'}`, base));
  if (codigo) {
    const { error } = await (await clienteDeSesion()).auth.exchangeCodeForSession(codigo);
    if (!error) return NextResponse.redirect(new URL('/clave', base));
  }
  return NextResponse.redirect(new URL('/recuperar?vencido=1', base));
}
