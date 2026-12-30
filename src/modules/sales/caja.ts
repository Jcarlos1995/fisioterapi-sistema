// ─── Lógica pura de la Caja ───────────────────────────────────────────────────
// Sin Firebase ni React: cálculos de cobro, packs y catálogo, testeables aislados.
import { Session } from '../../types';

export type SaleType = 'service' | 'product' | 'instrument';
export type ItemKind = SaleType | 'pack';
export type PaymentMethod = 'Efectivo' | 'Yape' | 'Plin' | 'Tarjeta';

export const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Yape', 'Plin', 'Tarjeta'];

/** Línea guardada dentro de un cobro. */
export interface SaleItem {
  kind: ItemKind;
  name: string;
  productId?: string;
  unitPrice: number;
  qty: number;
  total: number;
  covered?: boolean;       // una unidad la cubre un pack
  stockDeducted?: number;  // lo descontado de verdad (el stock no baja de 0)
}

/**
 * Un cobro. Los campos type/itemName/unitPrice/qty/total se mantienen para que
 * Dashboard, el expediente del paciente y las ventas antiguas sigan funcionando;
 * los cobros nuevos llevan además el detalle en `items`.
 */
export interface Sale {
  id: string;
  type: SaleType;
  patientId: string;
  patientName: string;
  itemName: string;
  itemId?: string;
  unitPrice: number;
  qty: number;
  total: number;
  date: string;
  sessionId?: string;
  validOnlyToday: boolean;
  validFrom?: string;
  validTo?: string;
  notes?: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
  // Cobros nuevos
  items?: SaleItem[];
  subtotal?: number;
  discount?: number;
  paymentMethod?: PaymentMethod;
  cashReceived?: number;
  equipment?: string[];
  sessionPrevStatus?: Session['status'];
  packSaleId?: string;   // pack del que se descontó una sesión
  packService?: string;  // servicio que cubre (si este cobro vende un pack)
  packSessions?: number; // sesiones incluidas (ausente = pack antiguo, solo por fechas)
}

export interface PackOffer {
  service: string;
  sessions: number;
  validDays: number;
}

/** Línea editable del ticket en pantalla. */
export interface TicketLine {
  kind: ItemKind;
  name: string;
  productId?: string;
  unitPrice: number;
  qty: number;
  pack?: PackOffer;
}

export interface SaleInput {
  patientId: string;
  patientName: string;
  session?: Pick<Session, 'id' | 'status'>;
  lines: TicketLine[];
  equipment: string[];
  discount: number;
  paymentMethod?: PaymentMethod;
  cashReceived?: number;
  notes?: string;
  activePackId?: string;      // pack vigente del paciente
  activePackService?: string;
  date: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

// ─── Fechas (siempre en hora de Lima) ─────────────────────────────────────────

export const limaToday = (now: Date = new Date()): string =>
  now.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

/** Suma días a una fecha YYYY-MM-DD sin depender de la zona del navegador. */
export const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Una cita se puede cobrar cuando ya se atendió o ya llegó su hora. */
export const isReadyToCharge = (
  session: Pick<Session, 'date' | 'time' | 'status'>,
  now: Date = new Date(),
): boolean =>
  session.status === 'Efectuada' ||
  new Date(`${session.date}T${session.time || '00:00'}:00-05:00`).getTime() <= now.getTime();

// ─── Utilidades ───────────────────────────────────────────────────────────────

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const formatMoney = (n: number): string => `S/ ${n.toFixed(2)}`;

/** Compara nombres sin tildes, mayúsculas ni espacios sobrantes ("Laser" = "Láser"). */
export const normalizeName = (name: string): string =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Id fijo por cita: impide que la misma cita se cobre dos veces. */
export const sessionSaleId = (sessionId: string): string => `session_${sessionId}`;

// ─── Catálogo ─────────────────────────────────────────────────────────────────

/** Une listas de nombres sin repetidos; gana la primera aparición. */
export const mergeNames = (lists: readonly (readonly string[])[], exclude: readonly string[] = []): string[] => {
  const seen = new Set(exclude.map(normalizeName));
  const out: string[] = [];
  lists.forEach(list => list.forEach(name => {
    const key = normalizeName(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(name);
  }));
  return out;
};

// ─── Packs ────────────────────────────────────────────────────────────────────

export const isPackSale = (s: Sale): boolean => !s.validOnlyToday && !!s.validFrom && !!s.validTo;

/** Servicio que cubre un pack (los antiguos lo guardaban en itemName). */
export const packServiceOf = (pack: Sale): string => pack.packService ?? pack.itemName;

export const countPackUses = (uses: Sale[], packId: string): number =>
  uses.filter(u => u.packSaleId === packId).length;

/** Sesiones que quedan; null = sin límite (pack antiguo, solo por fechas). */
export const packRemaining = (pack: Sale, uses: Sale[]): number | null =>
  pack.packSessions === undefined ? null : Math.max(0, pack.packSessions - countPackUses(uses, pack.id));

export const isPackActive = (pack: Sale, uses: Sale[], today: string): boolean =>
  isPackSale(pack) && pack.validFrom! <= today && pack.validTo! >= today && packRemaining(pack, uses) !== 0;

/** Pack utilizable del paciente para un servicio; el que vence antes va primero. */
export const findPackFor = (
  packs: Sale[], uses: Sale[], patientId: string, services: string[], today: string,
): Sale | null => {
  const wanted = new Set(services.map(normalizeName));
  return packs
    .filter(p => p.patientId === patientId && isPackActive(p, uses, today) && wanted.has(normalizeName(packServiceOf(p))))
    .sort((a, b) => a.validTo!.localeCompare(b.validTo!))[0] ?? null;
};

/**
 * Índice de la línea que cubre un pack (una unidad), o -1. Un pack que se vende
 * en este mismo ticket también cubre la sesión de hoy.
 */
export const coveredLineIndex = (lines: TicketLine[], activePackService?: string): number => {
  const service = activePackService ?? lines.find(l => l.kind === 'pack')?.pack?.service;
  if (!service) return -1;
  const key = normalizeName(service);
  return lines.findIndex(l => l.kind === 'service' && normalizeName(l.name) === key);
};

// ─── Totales ──────────────────────────────────────────────────────────────────

export const lineTotal = (line: TicketLine, covered = false): number =>
  round2(line.unitPrice * Math.max(0, line.qty - (covered ? 1 : 0)));

export interface TicketTotals { subtotal: number; discount: number; total: number; coveredIndex: number; }

export const ticketTotals = (lines: TicketLine[], discount: number, activePackService?: string): TicketTotals => {
  const coveredIndex = coveredLineIndex(lines, activePackService);
  const subtotal = round2(lines.reduce((sum, l, i) => sum + lineTotal(l, i === coveredIndex), 0));
  const applied  = round2(Math.min(Math.max(0, discount || 0), subtotal));
  return { subtotal, discount: applied, total: round2(subtotal - applied), coveredIndex };
};

/** Motivo por el que no se puede cobrar todavía, o null si todo está listo. */
export const chargeBlocker = (
  lines: TicketLine[], discount: number, method: PaymentMethod, cash: number, activePackService?: string,
): string | null => {
  if (lines.length === 0) return 'Agrega al menos un ítem.';
  const { total, coveredIndex } = ticketTotals(lines, discount, activePackService);
  const unpriced = lines.find((l, i) => l.unitPrice <= 0 && !(i === coveredIndex && l.qty === 1));
  if (unpriced) return `Falta el precio de ${unpriced.name}.`;
  if (total > 0 && method === 'Efectivo' && cash > 0 && cash < total) return 'El efectivo recibido no alcanza.';
  return null;
};

// ─── Documento a guardar ──────────────────────────────────────────────────────

/** Arma el cobro para Firestore. Nunca incluye undefined: Firestore lo rechaza. */
export const buildSale = (id: string, input: SaleInput): Sale => {
  const { lines, session } = input;
  const { subtotal, discount, total, coveredIndex } = ticketTotals(lines, input.discount, input.activePackService);
  const packLine = lines.find(l => l.kind === 'pack' && l.pack);
  const packSaleId = coveredIndex < 0 ? undefined : input.activePackId ?? (packLine ? id : undefined);

  return {
    id,
    type: lines.every(l => l.kind === 'product') ? 'product' : 'service',
    patientId:   input.patientId,
    patientName: input.patientName,
    itemName:    lines.map(l => (l.qty > 1 ? `${l.name} × ${l.qty}` : l.name)).join(' + '),
    unitPrice:   total,
    qty:         1,
    total,
    subtotal,
    discount,
    date:        input.date,
    items: lines.map((l, i) => ({
      kind: l.kind,
      name: l.name,
      unitPrice: l.unitPrice,
      qty: l.qty,
      total: lineTotal(l, i === coveredIndex),
      ...(l.productId ? { productId: l.productId } : {}),
      ...(i === coveredIndex ? { covered: true } : {}),
    })),
    equipment:      input.equipment,
    validOnlyToday: !packLine,
    createdAt:      input.createdAt,
    createdByUid:   input.createdByUid,
    createdByName:  input.createdByName,
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    ...(total > 0 && input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
    ...(total > 0 && input.paymentMethod === 'Efectivo' && input.cashReceived ? { cashReceived: input.cashReceived } : {}),
    ...(session ? { sessionId: session.id, sessionPrevStatus: session.status } : {}),
    ...(packSaleId ? { packSaleId } : {}),
    ...(packLine?.pack ? {
      validFrom:    input.date,
      validTo:      addDays(input.date, packLine.pack.validDays),
      packService:  packLine.pack.service,
      packSessions: packLine.pack.sessions,
    } : {}),
  };
};

// ─── Lectura de cobros ────────────────────────────────────────────────────────

/** Detalle de un cobro; las ventas antiguas se leen como una sola línea. */
export const saleItems = (sale: Sale): SaleItem[] => sale.items ?? [{
  kind: isPackSale(sale) ? 'pack' : sale.type,
  name: sale.itemName,
  unitPrice: sale.unitPrice,
  qty: sale.qty,
  total: sale.total,
  ...(sale.itemId ? { productId: sale.itemId } : {}),
}];

/** Ingresos por productos y por atención. El descuento se reparte en proporción. */
export const revenueSplit = (sales: Sale[]): { products: number; care: number } => {
  let products = 0;
  let total = 0;
  sales.forEach(s => {
    const items = saleItems(s);
    const gross = items.reduce((sum, i) => sum + i.total, 0);
    const prod  = items.filter(i => i.kind === 'product').reduce((sum, i) => sum + i.total, 0);
    total += s.total;
    if (gross > 0) products += s.total * (prod / gross);
  });
  return { products: round2(products), care: round2(total - products) };
};

export const revenueByMethod = (sales: Sale[]): { method: string; total: number }[] => {
  const map = new Map<string, number>();
  sales.filter(s => s.total > 0).forEach(s => {
    const key = s.paymentMethod ?? 'Sin registrar';
    map.set(key, round2((map.get(key) ?? 0) + s.total));
  });
  return Array.from(map, ([method, total]) => ({ method, total })).sort((a, b) => b.total - a.total);
};

export const sumSales = (sales: Sale[]): number => round2(sales.reduce((sum, s) => sum + (s.total ?? 0), 0));
