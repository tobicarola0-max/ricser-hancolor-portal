'use client';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { guardarClave, ingresar, pedirEnlace, type Estado } from '@/servidor/ingreso';

const VACIO: Estado = {};
const Aviso = ({ e }: { e: Estado }) => <><p className="error" role="alert">{e.error ?? ''}</p>{e.ok ? <p className="alerta t-ok" role="status"><span>{e.ok}</span></p> : null}</>;

function Clave({ nombre, etiqueta, nueva }: { nombre: string; etiqueta: string; nueva?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="campo"><span>{etiqueta}</span>
      <span className="clave"><input type={ver ? 'text' : 'password'} name={nombre} autoComplete={nueva ? 'new-password' : 'current-password'} minLength={nueva ? 10 : undefined} required />
        <button type="button" onClick={() => setVer(!ver)} aria-pressed={ver} aria-label={ver ? 'Ocultar la clave' : 'Mostrar la clave'}>{ver ? 'Ocultar' : 'Mostrar'}</button></span>
    </label>
  );
}

export function FormIngreso({ volver }: { volver: string }) {
  const [estado, enviar, esperando] = useActionState(ingresar, VACIO);
  return (
    <form action={enviar} className="apilado">
      <input type="hidden" name="volver" value={volver} />
      <label className="campo"><span>Tu mail</span><input type="email" name="correo" autoComplete="username" placeholder="nombre@empresa.com" defaultValue={estado.correo} key={estado.correo} required /></label>
      <Clave nombre="clave" etiqueta="Tu clave" />
      <Aviso e={estado} />
      <button className="btn btn-p btn-block" disabled={esperando}>{esperando ? 'Ingresando…' : 'Ingresar'}</button>
      <Link className="btn-link" href="/recuperar">Olvidé mi clave</Link>
    </form>
  );
}

export function FormRecuperar() {
  const [estado, enviar, esperando] = useActionState(pedirEnlace, VACIO);
  return (
    <form action={enviar} className="apilado">
      {estado.ok ? null : <label className="campo"><span>Tu mail</span><input type="email" name="correo" autoComplete="username" placeholder="nombre@empresa.com" defaultValue={estado.correo} key={estado.correo} required /></label>}
      <Aviso e={estado} />
      {estado.ok ? null : <button className="btn btn-p btn-block" disabled={esperando}>{esperando ? 'Enviando…' : 'Mandarme el enlace'}</button>}
      <Link className="btn-link" href="/">Volver al ingreso</Link>
    </form>
  );
}

export function FormClave({ token, tipo }: { token: string; tipo: string }) {
  const [estado, enviar, esperando] = useActionState(guardarClave, VACIO);
  return (
    <form action={enviar} className="apilado">
      <input type="hidden" name="token_hash" value={token} /><input type="hidden" name="type" value={tipo} />
      <Clave nombre="clave" etiqueta="Clave nueva" nueva />
      <Clave nombre="repetida" etiqueta="Repetila" nueva />
      <p className="ayuda">Al menos 10 caracteres. Una frase corta que recuerdes funciona bien.</p>
      <Aviso e={estado} />
      <button className="btn btn-p btn-block" disabled={esperando}>{esperando ? 'Guardando…' : 'Guardar y entrar'}</button>
      {estado.error?.includes('venció') ? <Link className="btn-link" href="/recuperar">Pedir otro enlace</Link> : null}
    </form>
  );
}
