// Historial de la Caja: total del mes, cobros por día y formas de pago.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Printer, Trash2 } from 'lucide-react';
import { SkeletonTableRows } from '../../../shared/components/SkeletonLoader';
import { formatMoney, revenueByMethod, revenueSplit, Sale, sumSales } from '../caja';
import { fetchMonthTotal, subscribeToSalesByMonth } from '../salesService';

interface HistoryTabProps {
  today: string;
  canDelete: boolean;
  onPrint: (sale: Sale) => void;
  onDelete: (sale: Sale) => void;
  onError: (label: string) => (err: Error) => void;
}

const shiftMonth = (key: string, delta: number): string => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};

const label = (date: string, options: Intl.DateTimeFormatOptions): string => {
  const text = new Date(`${date}T12:00:00-05:00`).toLocaleDateString('es-PE', { ...options, timeZone: 'America/Lima' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const HistoryTab: React.FC<HistoryTabProps> = ({ today, canDelete, onPrint, onDelete, onError }) => {
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [day, setDay] = useState<string | null>(today);
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [prevTotal, setPrevTotal] = useState<number | null>(null);

  useEffect(() => {
    setSales(null);
    return subscribeToSalesByMonth(month, setSales, onError('sales-month'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  useEffect(() => {
    let alive = true;
    setPrevTotal(null);
    fetchMonthTotal(shiftMonth(month, -1)).then(t => { if (alive) setPrevTotal(t); }).catch(() => undefined);
    return () => { alive = false; };
  }, [month]);

  const goTo = (delta: number) => {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setDay(next === thisMonth ? today : null);
  };

  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    (sales ?? []).forEach(s => map.set(s.date, (map.get(s.date) ?? 0) + s.total));
    return map;
  }, [sales]);

  if (!sales) return <div className="bg-white rounded-2xl border border-slate-200 p-4"><SkeletonTableRows /></div>;

  const [y, m] = month.split('-').map(Number);
  const days    = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const max     = Math.max(1, ...Array.from(byDay.values()));
  const total   = sumSales(sales);
  const split   = revenueSplit(sales);
  const methods = revenueByMethod(sales);
  const visible = day ? sales.filter(s => s.date === day) : sales;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1 -ml-2">
            <button onClick={() => goTo(-1)} aria-label="Mes anterior" className="p-2.5 rounded-lg hover:bg-white"><ChevronLeft size={18} /></button>
            <span className="text-sm font-semibold text-slate-600">{label(`${month}-01`, { month: 'long', year: 'numeric' })}</span>
            <button onClick={() => goTo(1)} disabled={month >= thisMonth} aria-label="Mes siguiente" className="p-2.5 rounded-lg hover:bg-white disabled:opacity-30"><ChevronRight size={18} /></button>
          </div>
          <p className="text-4xl font-bold tracking-tight text-slate-900 tabular-nums">{formatMoney(total)}</p>
          {prevTotal !== null && prevTotal > 0 && <p className="text-sm text-slate-500 mt-1">El mes anterior cerró en {formatMoney(prevTotal)}</p>}
        </div>
        <div className="flex gap-6 text-sm">
          <div><p className="text-slate-500">Atenciones y packs</p><p className="font-bold">{formatMoney(split.care)}</p></div>
          <div><p className="text-slate-500">Productos</p><p className="font-bold">{formatMoney(split.products)}</p></div>
        </div>
      </div>

      <div className="flex items-end gap-0.5 sm:gap-1.5 h-44 mt-6">
        {days.map((d, i) => {
          const value = byDay.get(d) ?? 0;
          const on = d === day;
          return (
            <button
              key={d} aria-pressed={on} aria-label={`${label(d, { day: 'numeric', month: 'long' })}: ${formatMoney(value)}`}
              title={formatMoney(value)} onClick={() => setDay(on ? null : d)}
              className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5 group"
            >
              <span
                className={`w-full max-w-[26px] rounded-t-md transition-colors ${on ? 'bg-blue-600' : value ? 'bg-blue-200 group-hover:bg-blue-300' : 'bg-slate-200'}`}
                style={{ height: value ? `${Math.max(4, (value / max) * 84)}%` : '2px' }}
              />
              <span className={`text-xs h-4 ${on ? 'font-bold text-blue-700' : 'text-slate-500'} ${i % 5 === 0 ? '' : 'max-sm:invisible'}`}>{i + 1}</span>
            </button>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-6 items-start mt-6">
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-slate-900">
              {day ? (day === today ? 'Hoy' : label(day, { weekday: 'long', day: 'numeric', month: 'long' })) : 'Todo el mes'} · {formatMoney(sumSales(visible))}
            </h2>
            {day && <button onClick={() => setDay(null)} className="text-sm font-semibold text-blue-700 hover:underline py-2">Ver todo el mes</button>}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {visible.length === 0 && <p className="p-5 text-sm text-slate-500">No hay cobros en esta fecha.</p>}
            {visible.map(s => (
              <div key={s.id} className="flex items-center gap-2 sm:gap-3 pl-4 pr-2 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{s.patientName}</p>
                  <p className="text-xs text-slate-500 truncate">{!day && `${label(s.date, { day: 'numeric', month: 'short' })} · `}{s.itemName}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(s.total)}</p>
                  <p className="text-xs text-slate-500">{s.packSaleId && s.total === 0 ? 'Pack' : s.paymentMethod ?? '—'}</p>
                </div>
                <button onClick={() => onPrint(s)} aria-label={`Imprimir recibo de ${s.patientName}`} title="Imprimir recibo" className="p-3 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50"><Printer size={16} /></button>
                {canDelete && (
                  <button onClick={() => onDelete(s)} aria-label={`Anular cobro de ${s.patientName}`} title="Anular cobro" className="p-3 -ml-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="font-bold text-slate-900 mb-3 lg:py-2">Cómo pagan</h2>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            {methods.length === 0 && <p className="text-sm text-slate-500">Aún no hay cobros este mes.</p>}
            {methods.map(x => (
              <div key={x.method}>
                <div className="flex justify-between text-sm mb-1.5"><span className="font-semibold">{x.method}</span><span className="tabular-nums">{formatMoney(x.total)}</span></div>
                <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-blue-600" style={{ width: `${(x.total / methods[0].total) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default HistoryTab;
