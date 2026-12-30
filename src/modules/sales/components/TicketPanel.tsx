// Ticket de la Caja: ítems, descuento, forma de pago y confirmación.
import React, { useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Banknote, Check, CreditCard, Minus, Plus, Printer, Receipt,
  Smartphone, Ticket, Trash2, Undo2, User, X, Loader2,
} from 'lucide-react';
import { Patient, Session } from '../../../types';
import {
  chargeBlocker, formatMoney, lineTotal, normalizeName, PaymentMethod, PAYMENT_METHODS,
  Sale, saleItems, TicketLine, ticketTotals,
} from '../caja';
import { CatalogEntry, KIND_META } from '../catalog';

export interface Draft {
  patientId: string;
  patientName: string;
  session?: Session;
  lines: TicketLine[];
  equipment: string[];
  discount: number;
  paymentMethod: PaymentMethod;
  cashReceived: number;
}

interface TicketPanelProps {
  draft: Draft | null;
  result: Sale | null;
  resultPackLeft: number | null;
  packLeft: number | null | undefined; // undefined = sin pack; null = pack sin límite de sesiones
  packService?: string;
  catalog: CatalogEntry[];
  patients: Patient[];
  busy: boolean;
  nextName?: string;
  onChange: (patch: Partial<Draft>) => void;
  onCharge: () => void;
  onUndo: () => void;
  onNext: () => void;
  onClose: () => void;
  onPrint: (sale: Sale) => void;
  onFixPrice: () => void;
}

const METHOD_ICON: Record<PaymentMethod, React.ReactNode> = {
  Efectivo: <Banknote size={18} />,
  Yape:     <Smartphone size={18} />,
  Plin:     <Smartphone size={18} />,
  Tarjeta:  <CreditCard size={18} />,
};

const INPUT = 'h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const CHIP  = 'inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border text-sm font-medium transition-colors';
const PRIMARY = 'w-full min-h-[52px] rounded-2xl bg-blue-600 text-white font-bold hover:bg-blue-700 transition-colors inline-flex items-center justify-center gap-2 disabled:bg-slate-300 disabled:cursor-not-allowed';

/** Borde dentado del papel. */
const PaperEdge: React.FC = () => (
  <div
    aria-hidden="true"
    className="h-3 -mt-px mb-4"
    style={{ background: 'radial-gradient(circle at 8px 12px, transparent 7px, #fff 7.5px) repeat-x 0 0 / 16px 12px' }}
  />
);

const Paper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <>
    <div className="bg-white rounded-t-2xl p-5">{children}</div>
    <PaperEdge />
  </>
);

const TicketPanel: React.FC<TicketPanelProps> = ({
  draft, result, resultPackLeft, packLeft, packService, catalog, patients, busy, nextName,
  onChange, onCharge, onUndo, onNext, onClose, onPrint, onFixPrice,
}) => {
  const [search, setSearch] = useState('');
  const [patientSearch, setPatientSearch] = useState('');

  const matches = useMemo(() => {
    const key = normalizeName(search);
    return key ? catalog.filter(c => normalizeName(c.name).includes(key)).slice(0, 8) : [];
  }, [catalog, search]);

  const quickPicks = useMemo(() => [
    ...catalog.filter(c => c.kind === 'pack').slice(0, 1),
    ...catalog.filter(c => c.kind === 'product' && (c.stock ?? 0) > 0).slice(0, 3),
  ], [catalog]);

  const patientMatches = useMemo(() => {
    const key = normalizeName(patientSearch);
    return key
      ? patients.filter(p => normalizeName(p.name).includes(key) || (p.dni ?? '').includes(key)).slice(0, 6)
      : [];
  }, [patients, patientSearch]);

  const back = (
    <button onClick={onClose} className="xl:hidden mb-3 w-full min-h-[44px] rounded-xl bg-white border border-slate-200 font-semibold text-sm inline-flex items-center justify-center gap-2">
      <ArrowLeft size={16} /> Volver a la lista
    </button>
  );

  // ── Cobro recién registrado ─────────────────────────────────────────────────
  if (result) {
    const change = result.cashReceived ? result.cashReceived - result.total : 0;
    return (
      <div>
        {back}
        <Paper>
          <div className="text-center" role="status">
            <div className="w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto mb-3">
              <Check size={28} />
            </div>
            <h3 className="text-xl font-bold text-slate-900">{result.total > 0 ? 'Cobro registrado' : 'Sesión descontada'}</h3>
            <p className="text-sm text-slate-500">
              {result.patientName}{result.paymentMethod && ` · ${result.paymentMethod}`}
            </p>
            <p className="text-3xl font-bold tracking-tight text-slate-900 mt-2">{formatMoney(result.total)}</p>
            {change > 0 && <p className="text-sm font-semibold text-emerald-700 mt-1">Vuelto {formatMoney(change)}</p>}
          </div>
          <ul className="border-t-2 border-dashed border-slate-200 mt-4 pt-4 space-y-1.5 text-sm">
            {saleItems(result).map((item, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>{item.name}{item.qty > 1 && ` × ${item.qty}`}</span>
                <span className="text-slate-500 shrink-0">{item.covered && item.total === 0 ? 'Pack' : formatMoney(item.total)}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-500 mt-3">
            {result.sessionId ? 'La cita quedó como Pagada.' : 'Cobro sin cita.'}
            {result.packSaleId && resultPackLeft !== null && (resultPackLeft === 0 ? ' Era la última sesión de su pack.' : ` ${resultPackLeft === 1 ? 'Queda 1 sesión' : `Quedan ${resultPackLeft} sesiones`} en su pack.`)}
          </p>
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button onClick={() => onPrint(result)} className="min-h-[44px] rounded-xl bg-blue-50 text-blue-700 font-semibold text-sm hover:bg-blue-100 inline-flex items-center justify-center gap-2">
              <Printer size={16} /> Imprimir recibo
            </button>
            <button onClick={onUndo} disabled={busy} className="min-h-[44px] rounded-xl border border-slate-200 font-semibold text-sm hover:bg-slate-50 inline-flex items-center justify-center gap-2 disabled:opacity-50">
              <Undo2 size={16} /> Deshacer
            </button>
          </div>
        </Paper>
        {nextName && (
          <button onClick={onNext} className={PRIMARY}>Siguiente: {nextName} <ArrowRight size={18} /></button>
        )}
      </div>
    );
  }

  if (!draft) {
    return (
      <div>
        {back}
        <Paper>
          <div className="text-center py-10 text-slate-500">
            <Receipt size={28} className="mx-auto mb-3 text-slate-400" />
            <p className="font-semibold text-slate-700">Elige una cita para cobrarla</p>
            <p className="text-sm">O registra un cobro sin cita.</p>
          </div>
        </Paper>
      </div>
    );
  }

  // ── Cobro sin cita: primero el paciente ─────────────────────────────────────
  if (!draft.patientId) {
    return (
      <div>
        {back}
        <Paper>
          <h3 className="text-lg font-bold text-slate-900 mb-3">¿A quién le cobras?</h3>
          <input
            autoFocus value={patientSearch} onChange={e => setPatientSearch(e.target.value)}
            placeholder="Nombre o DNI" aria-label="Buscar paciente" className={`${INPUT} w-full`}
          />
          <div className="mt-2 divide-y divide-slate-100">
            {patientMatches.map(p => (
              <button
                key={p.id}
                onClick={() => { onChange({ patientId: p.id, patientName: p.name }); setPatientSearch(''); }}
                className="w-full flex items-center gap-3 py-3 px-2 text-left rounded-lg hover:bg-slate-50"
              >
                <User size={16} className="text-slate-400 shrink-0" />
                <span className="flex-1 min-w-0 font-semibold text-sm truncate">{p.name}</span>
                <span className="text-xs text-slate-500">{p.dni}</span>
              </button>
            ))}
            {patientSearch && patientMatches.length === 0 && (
              <p className="text-sm text-slate-500 py-3">No hay pacientes con “{patientSearch}”. Regístralo primero en Pacientes.</p>
            )}
          </div>
        </Paper>
      </div>
    );
  }

  // ── Ticket ──────────────────────────────────────────────────────────────────
  const { lines, equipment, discount, paymentMethod, cashReceived } = draft;
  const totals  = ticketTotals(lines, discount, packService);
  const blocker = chargeBlocker(lines, discount, paymentMethod, cashReceived, packService);
  const change  = cashReceived - totals.total;

  const addEntry = (entry: CatalogEntry) => {
    setSearch('');
    if (entry.kind === 'instrument') {
      if (!equipment.includes(entry.name)) onChange({ equipment: [...equipment, entry.name] });
      return;
    }
    const index = lines.findIndex(l => l.kind === entry.kind && l.name === entry.name && l.productId === entry.productId);
    if (index >= 0) {
      if (entry.kind !== 'pack') setQty(index, lines[index].qty + 1);
      return;
    }
    // Un solo pack por ticket: el cobro guarda la vigencia de uno
    const base = entry.kind === 'pack' ? lines.filter(l => l.kind !== 'pack') : lines;
    onChange({
      lines: [...base, {
        kind: entry.kind, name: entry.name, unitPrice: entry.price, qty: 1,
        ...(entry.productId ? { productId: entry.productId } : {}),
        ...(entry.pack ? { pack: entry.pack } : {}),
      }],
    });
  };

  const setQty = (index: number, qty: number) => onChange({
    lines: qty < 1 ? lines.filter((_, i) => i !== index) : lines.map((l, i) => (i === index ? { ...l, qty } : l)),
  });

  return (
    <div>
      {back}
      <Paper>
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-xl font-bold tracking-tight text-slate-900 truncate">{draft.patientName}</h3>
            {draft.session
              ? <p className="text-sm text-slate-500">Cita de las {draft.session.time}</p>
              : <button onClick={() => onChange({ patientId: '', patientName: '' })} className="text-sm text-blue-700 font-medium hover:underline">Cambiar paciente</button>}
          </div>
          {packLeft !== undefined && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 shrink-0">
              <Ticket size={13} /> {packLeft === null ? 'Pack vigente' : `Quedan ${packLeft}`}
            </span>
          )}
        </div>

        <div className="border-t-2 border-dashed border-slate-200 mt-4 pt-2">
          {lines.length === 0 && <p className="text-sm text-slate-500 py-2">Busca abajo lo que quieras cobrar.</p>}
          {lines.map((line, i) => {
            const covered = i === totals.coveredIndex;
            const stock   = catalog.find(c => c.productId && c.productId === line.productId)?.stock;
            return (
              <div key={`${line.kind}-${line.productId ?? line.name}`} className="flex items-center gap-2.5 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{line.name}</p>
                  {covered
                    ? <p className="text-xs text-violet-700">Incluido en su pack</p>
                    : line.unitPrice > 0
                      ? <p className="text-xs text-slate-500">{formatMoney(line.unitPrice)} c/u</p>
                      : <button onClick={onFixPrice} className="text-xs font-semibold text-amber-700 hover:underline">Sin precio: ponerlo</button>}
                  {stock !== undefined && line.qty > stock && <p className="text-xs font-semibold text-rose-700">Solo quedan {stock}</p>}
                </div>
                <div className="flex items-center border border-slate-200 rounded-xl">
                  <button onClick={() => setQty(i, line.qty - 1)} aria-label={`Quitar uno de ${line.name}`} className="w-9 h-10 flex items-center justify-center text-slate-600 hover:text-rose-600">
                    {line.qty > 1 ? <Minus size={15} /> : <Trash2 size={15} />}
                  </button>
                  <span className="w-5 text-center text-sm font-semibold">{line.qty}</span>
                  <button onClick={() => setQty(i, line.qty + 1)} disabled={line.kind === 'pack'} aria-label={`Agregar uno de ${line.name}`} className="w-9 h-10 flex items-center justify-center text-slate-600 hover:text-blue-600 disabled:opacity-30">
                    <Plus size={15} />
                  </button>
                </div>
                <span className="w-[76px] text-right text-sm font-semibold tabular-nums">{formatMoney(lineTotal(line, covered))}</span>
              </div>
            );
          })}
        </div>

        {equipment.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <span className="text-xs text-slate-500">Equipos usados</span>
            {equipment.map(name => (
              <button
                key={name} onClick={() => onChange({ equipment: equipment.filter(e => e !== name) })}
                aria-label={`Quitar ${name}`}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              >
                {name} <X size={12} />
              </button>
            ))}
          </div>
        )}

        <div className="mt-4">
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && matches[0]) addEntry(matches[0]);
              if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch(''); }
            }}
            placeholder="Agregar servicio, producto o equipo" aria-label="Agregar servicio, producto o equipo"
            className={`${INPUT} w-full`}
          />
          {search ? (
            <div className="border border-slate-200 rounded-xl mt-2 max-h-60 overflow-auto divide-y divide-slate-100">
              {matches.map(entry => {
                const meta = KIND_META[entry.kind];
                return (
                  <button key={entry.key} onClick={() => addEntry(entry)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-slate-50">
                    <meta.Icon size={16} className={meta.text} />
                    <span className="flex-1 min-w-0">{entry.name}
                      {entry.stock !== undefined && <span className="text-slate-500"> · quedan {entry.stock}</span>}
                    </span>
                    <span className="shrink-0 text-slate-600">
                      {entry.kind === 'instrument' ? 'Incluido' : entry.price > 0 ? formatMoney(entry.price) : 'Sin precio'}
                    </span>
                  </button>
                );
              })}
              {matches.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">Nada coincide con “{search}”.</p>}
            </div>
          ) : quickPicks.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2.5">
              {quickPicks.map(entry => (
                <button key={entry.key} onClick={() => addEntry(entry)} className={`${CHIP} border-slate-200 text-slate-700 hover:border-blue-500 hover:text-blue-700`}>
                  <Plus size={14} /> {entry.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="border-t-2 border-dashed border-slate-200 mt-4 pt-3">
          {totals.subtotal > 0 && (
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="caja-discount" className="text-sm text-slate-500">Descuento en soles</label>
              <input
                id="caja-discount" type="number" min="0" step="0.5" inputMode="decimal" placeholder="0"
                value={discount || ''} onChange={e => onChange({ discount: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT} w-24 text-right`}
              />
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">Total</span>
            <span className="text-3xl font-bold tracking-tight tabular-nums">{formatMoney(totals.total)}</span>
          </div>
        </div>
      </Paper>

      {totals.total > 0 && (
        <>
          <div role="group" aria-label="Forma de pago" className="grid grid-cols-4 gap-2 mb-3">
            {PAYMENT_METHODS.map(m => (
              <button
                key={m} aria-pressed={paymentMethod === m} onClick={() => onChange({ paymentMethod: m })}
                className={`min-h-[56px] rounded-xl border text-sm font-medium flex flex-col items-center justify-center gap-1 transition-colors ${
                  paymentMethod === m ? 'bg-blue-50 border-blue-600 text-blue-700 font-semibold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                }`}
              >
                {METHOD_ICON[m]} {m}
              </button>
            ))}
          </div>
          {paymentMethod === 'Efectivo' && (
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <label htmlFor="caja-cash" className="text-sm font-semibold">Recibe</label>
              {[50, 100, 200].map(n => (
                <button
                  key={n} aria-pressed={cashReceived === n} onClick={() => onChange({ cashReceived: cashReceived === n ? 0 : n })}
                  className={`${CHIP} ${cashReceived === n ? 'bg-blue-50 border-blue-600 text-blue-700' : 'bg-white border-slate-200'}`}
                >
                  {n}
                </button>
              ))}
              <input
                id="caja-cash" type="number" min="0" inputMode="decimal" placeholder="Otro"
                value={cashReceived || ''} onChange={e => onChange({ cashReceived: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT} w-20 h-10`}
              />
              {cashReceived > 0 && (
                <span aria-live="polite" className={`text-sm font-bold ${change < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {change < 0 ? `Faltan ${formatMoney(-change)}` : `Vuelto ${formatMoney(change)}`}
                </span>
              )}
            </div>
          )}
        </>
      )}

      <div className="sticky -bottom-4 -mx-4 px-4 pt-2 pb-4 bg-slate-200">
      <button onClick={onCharge} disabled={busy || !!blocker} className={PRIMARY}>
        {busy
          ? <><Loader2 size={18} className="animate-spin" /> Guardando…</>
          : totals.total > 0 ? `Cobrar ${formatMoney(totals.total)}`
          : totals.coveredIndex >= 0 ? 'Usar 1 sesión del pack' : 'Registrar sin cobro'}
      </button>
      {blocker && <p className="text-sm text-slate-600 text-center mt-2">{blocker}</p>}
      </div>
    </div>
  );
};

export default TicketPanel;
