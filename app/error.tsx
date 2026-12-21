'use client';
/* Si algo falla al armar la página (por ejemplo, la base no responde) */
export default function Fallo({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="sin-programa" style={{ opacity: 1 }}>
      <h1>El portal no pudo abrir esta página</h1>
      <p>Suele ser algo momentáneo. Probá de nuevo; si sigue igual, avisale a Ricser.</p>
      <p><button type="button" className="btn btn-p" onClick={reset}>Probar de nuevo</button></p>
    </main>
  );
}
