// Packs vigentes con las sesiones usadas y las que quedan.
import React from 'react';
import { Bell, Check, Ticket } from 'lucide-react';
import { countPackUses, isPackActive, packRemaining, packServiceOf, Sale } from '../caja';

interface PacksTabProps { packs: Sale[]; uses: Sale[]; today: string; onSell: () => void; }

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00-05:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', timeZone: 'America/Lima' });

const daysLeft = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const PacksTab: React.FC<PacksTabProps> = ({ packs, uses, today, onSell }) => {
  const active = packs
    .filter(p => isPackActive(p, uses, today))
    .sort((a, b) => a.validTo!.localeCompare(b.validTo!));

  if (active.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 py-14 px-6 text-center">
        <Ticket size={28} className="mx-auto text-violet-400 mb-3" />
        <p className="font-semibold text-slate-800">No hay packs vigentes</p>
        <p className="text-sm text-slate-500 mt-1">Crea un pack en Catálogo y véndelo con un cobro sin cita.</p>
        <button onClick={onSell} className="mt-4 min-h-[44px] px-5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700">Ir al catálogo</button>
      </div>
    );
  }

  return (
    <div className="grid sm:grid-cols-2 2xl:grid-cols-3 gap-4">
      {active.map(pack => {
        const left = packRemaining(pack, uses);
        const used = countPackUses(uses, pack.id);
        const days = daysLeft(today, pack.validTo!);
        const soon = days <= 7 || (left !== null && left <= 2);
        return (
          <article key={pack.id} className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-slate-900 truncate">{pack.patientName}</h3>
                <p className="text-sm text-slate-500">{packServiceOf(pack)}</p>
              </div>
              {soon && <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 shrink-0"><Bell size={12} /> Por terminar</span>}
            </div>
            {pack.packSessions !== undefined ? (
              <div className="flex flex-wrap gap-1.5 my-5" role="img" aria-label={`${used} de ${pack.packSessions} sesiones usadas`}>
                {Array.from({ length: pack.packSessions }, (_, i) => (
                  <span key={i} className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-white ${i < used ? 'bg-violet-700 border-violet-700' : 'border-violet-300'}`}>
                    {i < used && <Check size={12} strokeWidth={4} />}
                  </span>
                ))}
              </div>
            ) : <p className="text-sm text-slate-500 my-5">Pack por fechas, sin número de sesiones.{used > 0 && ` Usadas: ${used}.`}</p>}
            <div className="flex justify-between gap-3 text-sm">
              <span className="font-semibold">{left === null ? 'Sin límite de sesiones' : left === 1 ? 'Queda 1 sesión' : `Quedan ${left} sesiones`}</span>
              <span className="text-slate-500">{days === 0 ? 'Vence hoy' : `Vence el ${shortDate(pack.validTo!)}`}</span>
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default PacksTab;
