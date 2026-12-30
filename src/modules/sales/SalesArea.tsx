// Caja: cobra las citas del día, ventas sin cita, packs, historial y catálogo.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, Lock, Plus, Printer, Tags, Ticket, Wallet, WifiOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ConfirmModal from '../../shared/components/ConfirmModal';
import { SkeletonTableRows } from '../../shared/components/SkeletonLoader';
import { Patient, Product, Session } from '../../types';
import { subscribeToTasksByDate, subscribeToTherapyTasks, TherapyPatientTask, TherapyTask } from '../daily-therapy/dailyTherapyService';
import { subscribeToPatients } from '../patients/patientsService';
import { subscribeToProducts } from '../products/productsService';
import { fetchProfessionalByEmail } from '../professionals/professionalsService';
import { subscribeToSessionsByRange } from '../sessions/sessionsService';
import {
  addDays, findPackFor, formatMoney, isReadyToCharge, limaToday, normalizeName, packRemaining,
  packServiceOf, revenueByMethod, Sale, sumSales, ticketTotals, TicketLine,
} from './caja';
import { buildCatalog } from './catalog';
import { CatalogItem, subscribeToCatalogItems } from './catalogService';
import CatalogTab from './components/CatalogTab';
import HistoryTab from './components/HistoryTab';
import PacksTab from './components/PacksTab';
import ReceiptPreviewModal from './components/ReceiptPreviewModal';
import TicketPanel, { Draft } from './components/TicketPanel';
import {
  chargeTicket, deleteSale, SaleError, subscribeToPacks, subscribeToPackUses,
  subscribeToSalesByRange, subscribeToServicePrices,
} from './salesService';

type Tab = 'today' | 'history' | 'packs' | 'catalog';

const TABS: { key: Tab; label: string; Icon: typeof Wallet }[] = [
  { key: 'today',   label: 'Hoy',       Icon: Wallet },
  { key: 'history', label: 'Historial', Icon: BarChart3 },
  { key: 'packs',   label: 'Packs',     Icon: Ticket },
  { key: 'catalog', label: 'Catálogo',  Icon: Tags },
];

const WALK_IN = 'walk-in';  // clave del cobro sin cita
const OVERDUE_DAYS = 7;     // citas atendidas sin cobrar que se siguen mostrando

const EMPTY_DRAFT: Draft = {
  patientId: '', patientName: '', lines: [], equipment: [], discount: 0, paymentMethod: 'Efectivo', cashReceived: 0,
};

const formatDay = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00-05:00`).toLocaleDateString('es-PE', { ...options, timeZone: 'America/Lima' });

const SalesArea: React.FC = () => {
  const { isTI, role } = useAuth();
  if (!isTI && role !== 'admin') {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <Lock size={28} className="text-slate-400 mb-3" />
        <h2 className="text-lg font-bold text-slate-800">Acceso restringido</h2>
        <p className="text-sm text-slate-500">Solo administración puede ver la Caja.</p>
      </div>
    );
  }
  return <Caja />;
};

const Caja: React.FC = () => {
  const { user, isTI } = useAuth();
  const { showToast } = useToast();

  // El reloj se refresca cada minuto: las citas pasan solas a "Listas para cobrar"
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const today = limaToday(now);

  const [tab, setTab] = useState<Tab>('today');
  const [loadError, setLoadError] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [sessions, setSessions]         = useState<Session[] | null>(null);
  const [recentSales, setRecentSales]   = useState<Sale[] | null>(null);
  const [patients, setPatients]         = useState<Patient[]>([]);
  const [products, setProducts]         = useState<Product[]>([]);
  const [prices, setPrices]             = useState<Record<string, number> | null>(null);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [tasks, setTasks]               = useState<TherapyTask[]>([]);
  const [patientTasks, setPatientTasks] = useState<TherapyPatientTask[]>([]);
  const [packs, setPacks]               = useState<Sale[]>([]);
  const [packUses, setPackUses]         = useState<Sale[]>([]);

  const onErr = useCallback((label: string) => (err: Error) => {
    console.error(`onSnapshot [${label}]:`, err);
    setLoadError(true);
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    fetchProfessionalByEmail(user.email).then(setStaffName).catch(() => setStaffName(user.email ?? ''));
  }, [user?.email]);

  useEffect(() => {
    const unsubs = [
      subscribeToPatients(setPatients, onErr('patients')),
      subscribeToProducts(setProducts, onErr('products')),
      subscribeToServicePrices(setPrices, onErr('servicePrices')),
      subscribeToCatalogItems(setCatalogItems, onErr('catalogItems')),
      subscribeToTherapyTasks(setTasks, onErr('therapyTasks')),
      subscribeToPacks(setPacks, onErr('packs')),
      subscribeToPackUses(setPackUses, onErr('packUses')),
    ];
    return () => unsubs.forEach(u => u());
  }, [onErr]);

  useEffect(() => {
    const from = addDays(today, -OVERDUE_DAYS);
    const unsubs = [
      subscribeToSessionsByRange(from, today, setSessions, onErr('sessions')),
      subscribeToSalesByRange(from, today, setRecentSales, onErr('sales')),
      subscribeToTasksByDate(today, setPatientTasks, onErr('patientTasks')),
    ];
    return () => unsubs.forEach(u => u());
  }, [today, onErr]);

  const catalog = useMemo(() => buildCatalog({
    prices: prices ?? {}, products, catalogItems, taskNames: tasks.filter(t => t.active).map(t => t.name),
  }), [prices, products, catalogItems, tasks]);

  const patientById = useMemo(() => new Map(patients.map(p => [p.id, p])), [patients]);

  // ── Ticket ──────────────────────────────────────────────────────────────────
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts]     = useState<Record<string, Draft>>({});
  const [ticketOpen, setTicketOpen] = useState(false); // solo pantallas chicas
  const [result, setResult]     = useState<Sale | null>(null);
  const [busy, setBusy]         = useState(false);
  const [receipt, setReceipt]   = useState<Sale | null>(null);
  const [toDelete, setToDelete] = useState<Sale | null>(null);

  /** Precio vigente del catálogo: corregirlo actualiza los tickets abiertos. */
  const withLivePrices = useCallback((lines: TicketLine[]) => lines.map(line => {
    const entry = catalog.find(c => c.kind === line.kind &&
      (line.productId ? c.productId === line.productId : normalizeName(c.name) === normalizeName(line.name)));
    return entry ? { ...line, unitPrice: entry.price } : line;
  }), [catalog]);

  /** Ticket de una cita: el servicio agendado y los equipos ya usados hoy. */
  const draftFor = useCallback((session: Session): Draft => {
    const saved = drafts[session.id];
    if (saved) return { ...saved, session, lines: withLivePrices(saved.lines) };
    const done = new Set(patientTasks
      .filter(t => t.patientId === session.patientId && t.date === session.date && t.done)
      .map(t => normalizeName(t.taskName)));
    return {
      ...EMPTY_DRAFT,
      patientId:   session.patientId,
      patientName: patientById.get(session.patientId)?.name ?? 'Paciente',
      session,
      lines:       withLivePrices([{ kind: 'service', name: session.therapyType, unitPrice: 0, qty: 1 }]),
      equipment:   catalog.filter(c => c.kind === 'instrument' && done.has(normalizeName(c.name))).map(c => c.name),
    };
  }, [drafts, patientTasks, patientById, catalog, withLivePrices]);

  const packFor = useCallback((draft: Draft) => findPackFor(
    packs, packUses, draft.patientId, draft.lines.filter(l => l.kind === 'service').map(l => l.name), today,
  ), [packs, packUses, today]);

  // ── Listas del día ──────────────────────────────────────────────────────────
  const { ready, later } = useMemo(() => {
    const charged = new Set((recentSales ?? []).flatMap(s => (s.sessionId ? [s.sessionId] : [])));
    const open = (sessions ?? [])
      .filter(s => s.status !== 'Pagada' && s.status !== 'Cancelada' && !charged.has(s.id))
      // De días anteriores solo interesan las que sí se atendieron
      .filter(s => s.date === today || s.status === 'Efectuada')
      .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
    return { ready: open.filter(s => isReadyToCharge(s, now)), later: open.filter(s => !isReadyToCharge(s, now)) };
  }, [sessions, recentSales, today, now]);

  const todaySales = useMemo(() => (recentSales ?? [])
    .filter(s => s.date === today)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [recentSales, today]);

  const totalOf = (draft: Draft) => {
    const pack = packFor(draft);
    return ticketTotals(draft.lines, draft.discount, pack ? packServiceOf(pack) : undefined).total;
  };

  const selectedSession = [...ready, ...later].find(s => s.id === selected);
  const draft: Draft | null = selected === WALK_IN
    ? { ...(drafts[WALK_IN] ?? EMPTY_DRAFT), lines: withLivePrices(drafts[WALK_IN]?.lines ?? []) }
    : selectedSession ? draftFor(selectedSession) : null;
  const pack = draft?.patientId ? packFor(draft) : null;

  const select = (key: string) => { setSelected(key); setResult(null); setTicketOpen(true); };

  const patch = (change: Partial<Draft>) => {
    if (!draft || !selected) return;
    setDrafts(prev => ({ ...prev, [selected]: { ...draft, ...change } }));
  };

  const charge = async () => {
    if (!draft || !selected || busy) return;
    setBusy(true);
    try {
      const sale = await chargeTicket({
        patientId:     draft.patientId,
        patientName:   draft.patientName,
        ...(draft.session ? { session: draft.session } : {}),
        lines:         draft.lines,
        equipment:     draft.equipment,
        discount:      draft.discount,
        paymentMethod: draft.paymentMethod,
        cashReceived:  draft.cashReceived,
        ...(pack ? { activePackId: pack.id, activePackService: packServiceOf(pack) } : {}),
        date:          limaToday(),
        createdAt:     new Date().toISOString(),
        createdByUid:  user?.uid ?? '',
        createdByName: staffName,
      }, user, pack?.packSessions);
      setDrafts(prev => { const { [selected]: _done, ...rest } = prev; return rest; });
      setResult(sale);
      setSelected(null);
    } catch (err) {
      console.error('Error al cobrar:', err);
      showToast(err instanceof SaleError ? err.message : 'No se pudo registrar el cobro. Intenta de nuevo.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancelSale = async (sale: Sale) => {
    setToDelete(null);
    setBusy(true);
    try {
      await deleteSale(sale.id, user);
      if (result?.id === sale.id) {
        setResult(null);
        if (sale.sessionId) setSelected(sale.sessionId);
      }
      showToast('Cobro anulado.');
    } catch (err) {
      console.error('Error al anular el cobro:', err);
      showToast(err instanceof SaleError ? err.message : 'No se pudo anular el cobro.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // ── Vista ───────────────────────────────────────────────────────────────────
  const loading = !sessions || !recentSales;
  const cashed  = sumSales(todaySales);
  const pending = ready.reduce((sum, s) => sum + totalOf(draftFor(s)), 0);
  const methods = revenueByMethod(todaySales);
  const resultPack = result?.packSaleId ? packs.find(p => p.id === result.packSaleId) : undefined;

  const sessionRow = (s: Session) => {
    const d = draftFor(s);
    const p = packFor(d);
    const on = selected === s.id;
    return (
      <button
        key={s.id} onClick={() => select(s.id)} aria-pressed={on}
        className={`w-full flex items-center gap-3 sm:gap-4 px-4 py-3 text-left transition-colors ${on ? 'bg-blue-50 ring-2 ring-inset ring-blue-600' : 'hover:bg-slate-50'}`}
      >
        <span className="w-12 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">
          {s.time}
          {s.date !== today && <span className="block text-xs font-medium text-amber-700">{formatDay(s.date, { day: 'numeric', month: 'short' })}</span>}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-slate-900 truncate">{d.patientName}</span>
          <span className="block text-xs text-slate-500 truncate">{d.lines.map(l => l.name).join(' + ') || 'Sin ítems'}</span>
        </span>
        {p && totalOf(d) === 0
          ? <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-violet-50 text-violet-700"><Ticket size={13} /> Pack</span>
          : <span className="text-sm font-semibold tabular-nums">{formatMoney(totalOf(d))}</span>}
      </button>
    );
  };

  const section = (title: string, count: number, badge: string, body: React.ReactNode) => (
    <section className="mt-6">
      <h2 className="flex items-center gap-2 font-bold text-slate-900 mb-2.5">{title}<span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${badge}`}>{count}</span></h2>
      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">{body}</div>
    </section>
  );

  return (
    <div className="text-slate-900">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caja</h1>
          <p className="text-sm text-slate-500 first-letter:uppercase">{formatDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <button onClick={() => { setTab('today'); select(WALK_IN); }} className="shrink-0 min-h-[44px] px-4 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700 inline-flex items-center gap-2">
          <Plus size={17} /> Cobro sin cita
        </button>
      </div>

      <nav aria-label="Secciones de la Caja" className="flex gap-1 border-b border-slate-200 mt-4 mb-6 overflow-x-auto">
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key} onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined}
            className={`inline-flex items-center gap-2 px-3 sm:px-4 min-h-[44px] text-sm font-semibold border-b-2 whitespace-nowrap ${tab === key ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            <Icon size={16} className="max-sm:hidden" /> {label}
          </button>
        ))}
      </nav>

      {loadError && (
        <div role="alert" className="flex items-center gap-3 bg-rose-50 text-rose-800 rounded-2xl px-4 py-3 mb-5 text-sm font-medium">
          <WifiOff size={18} className="shrink-0" /> No se pudieron cargar todos los datos. Revisa tu conexión y recarga la página.
        </div>
      )}

      {tab === 'today' && (loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4"><SkeletonTableRows /></div>
      ) : (
        <div className="grid xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
          <div className="min-w-0">
            <section className="bg-blue-700 text-white rounded-2xl p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><p className="text-sm text-blue-100">Cobrado hoy</p><p className="text-4xl font-bold tracking-tight tabular-nums">{formatMoney(cashed)}</p></div>
                <div className="sm:text-right"><p className="text-sm text-blue-100">Falta cobrar</p><p className="text-xl font-semibold tabular-nums">{formatMoney(pending)}</p></div>
              </div>
              <div className="h-2.5 rounded-full bg-blue-900 overflow-hidden mt-4 mb-2.5">
                <div className="h-full rounded-full bg-white transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${cashed + pending ? (cashed / (cashed + pending)) * 100 : 0}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-blue-100">
                {methods.length ? methods.map(m => <span key={m.method}>{m.method} <strong className="text-white">{formatMoney(m.total)}</strong></span>) : 'Aún no hay cobros'}
              </div>
            </section>

            {section('Listas para cobrar', ready.length, 'bg-amber-100 text-amber-800', ready.length
              ? ready.map(sessionRow)
              : <p className="flex items-center gap-2 p-4 text-sm text-slate-500"><Check size={16} /> No hay citas por cobrar ahora.</p>)}
            {later.length > 0 && section('Más tarde', later.length, 'bg-slate-200 text-slate-700', later.map(sessionRow))}
            {todaySales.length > 0 && section('Cobrados', todaySales.length, 'bg-emerald-100 text-emerald-800', todaySales.map(s => (
              <div key={s.id} className="flex items-center gap-3 pl-4 pr-2 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{s.patientName}</p>
                  <p className="text-xs text-slate-500 truncate">{s.itemName}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(s.total)}</p>
                  <p className="text-xs text-slate-500">{s.packSaleId && s.total === 0 ? 'Pack' : s.paymentMethod ?? 'Sin registrar'}</p>
                </div>
                <button onClick={() => setReceipt(s)} aria-label={`Imprimir recibo de ${s.patientName}`} title="Imprimir recibo" className="p-3 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50"><Printer size={16} /></button>
              </div>
            )))}
          </div>

          <aside
            aria-label="Ticket"
            className={`${ticketOpen ? 'max-xl:fixed max-xl:inset-0 max-xl:z-50 max-xl:rounded-none' : 'max-xl:hidden'} bg-slate-200 rounded-2xl p-4 overflow-y-auto xl:sticky xl:top-4 xl:max-h-[calc(100vh-12rem)]`}
          >
            <div className="max-w-lg mx-auto">
              <TicketPanel
                key={result?.id ?? selected ?? 'empty'}
                draft={draft}
                result={result}
                resultPackLeft={resultPack ? packRemaining(resultPack, packUses) : null}
                packLeft={pack ? packRemaining(pack, packUses) : undefined}
                packService={pack ? packServiceOf(pack) : undefined}
                catalog={catalog}
                patients={patients}
                busy={busy}
                nextName={ready[0] && (patientById.get(ready[0].patientId)?.name ?? 'Paciente')}
                onChange={patch}
                onCharge={charge}
                onUndo={() => result && cancelSale(result)}
                onNext={() => ready[0] && select(ready[0].id)}
                onClose={() => setTicketOpen(false)}
                onPrint={setReceipt}
                onFixPrice={() => { setTicketOpen(false); setTab('catalog'); }}
              />
            </div>
          </aside>
        </div>
      ))}

      {tab === 'history' && <HistoryTab today={today} canDelete={isTI} onPrint={setReceipt} onDelete={setToDelete} onError={onErr} />}
      {tab === 'packs' && <PacksTab packs={packs} uses={packUses} today={today} onSell={() => setTab('catalog')} />}
      {tab === 'catalog' && <CatalogTab catalog={catalog} pricesReady={prices !== null} />}

      {toDelete && (
        <ConfirmModal
          message={`¿Anular el cobro de ${toDelete.patientName} por ${formatMoney(toDelete.total)}? Se devuelve el stock y la cita vuelve a quedar por cobrar.`}
          onConfirm={() => cancelSale(toDelete)} onCancel={() => setToDelete(null)}
        />
      )}
      {receipt && <ReceiptPreviewModal sale={receipt} patientDni={patientById.get(receipt.patientId)?.dni} onClose={() => setReceipt(null)} />}
    </div>
  );
};

export default SalesArea;
