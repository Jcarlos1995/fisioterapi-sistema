// Servicio de la Caja — toda la lógica de Firestore de cobros y precios.
import { User } from 'firebase/auth';
import {
  collection, doc, getDocs, setDoc, onSnapshot, query, where, orderBy,
  runTransaction, Unsubscribe,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { writeAuditLog } from '../../shared/utils/auditLogger';
import { Session } from '../../types';
import { buildSale, countPackUses, saleItems, sessionSaleId, Sale, SaleInput } from './caja';

export type { Sale, SaleType } from './caja';

/** Error con un mensaje listo para mostrar al usuario. */
export class SaleError extends Error {}

const toSales = (docs: { id: string; data: () => unknown }[]): Sale[] =>
  docs.map(d => ({ ...(d.data() as Omit<Sale, 'id'>), id: d.id }));

// ─── Lecturas ─────────────────────────────────────────────────────────────────

/** Escucha los cobros de un mes (YYYY-MM), del más reciente al más antiguo. */
export function subscribeToSalesByMonth(
  monthKey: string,
  onData: (sales: Sale[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, 'sales'),
      where('date', '>=', `${monthKey}-01`),
      where('date', '<=', `${monthKey}-31`),
      orderBy('date', 'desc'),
      orderBy('createdAt', 'desc'),
    ),
    snap => onData(toSales(snap.docs)),
    onError,
  );
}

/** Escucha los cobros entre dos fechas (rango sobre un campo, sin índice compuesto). */
export function subscribeToSalesByRange(
  from: string,
  to: string,
  onData: (sales: Sale[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'sales'), where('date', '>=', from), where('date', '<=', to)),
    snap => onData(toSales(snap.docs)),
    onError,
  );
}

/** Total vendido en un mes (lectura única — para la comparación mensual). */
export async function fetchMonthTotal(monthKey: string): Promise<number> {
  const snap = await getDocs(query(
    collection(db, 'sales'),
    where('date', '>=', `${monthKey}-01`),
    where('date', '<=', `${monthKey}-31`),
  ));
  return snap.docs.reduce((sum, d) => sum + ((d.data() as Sale).total ?? 0), 0);
}

/** Escucha los packs vendidos. La vigencia se filtra en el cliente. */
export function subscribeToPacks(
  onData: (sales: Sale[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'sales'), where('validOnlyToday', '==', false)),
    snap => onData(toSales(snap.docs)),
    onError,
  );
}

/** Escucha los cobros que descontaron una sesión de algún pack. */
export function subscribeToPackUses(
  onData: (sales: Sale[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'sales'), where('packSaleId', '>', '')),
    snap => onData(toSales(snap.docs)),
    onError,
  );
}

/** Ventas de un paciente (lectura única — para el expediente). */
export async function fetchSalesByPatient(patientId: string): Promise<Sale[]> {
  const snap = await getDocs(query(collection(db, 'sales'), where('patientId', '==', patientId)));
  return toSales(snap.docs);
}

// ─── Precios ──────────────────────────────────────────────────────────────────

/** Escucha los precios de servicios e instrumentos (doc único). */
export function subscribeToServicePrices(
  onData: (prices: Record<string, number>) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'servicePrices', 'default'),
    snap => onData(snap.exists() ? (snap.data() as Record<string, number>) : {}),
    onError,
  );
}

/** Guarda el precio de un ítem sin tocar los demás. */
export async function saveServicePrice(name: string, price: number): Promise<void> {
  await setDoc(doc(db, 'servicePrices', 'default'), { [name]: price }, { merge: true });
}

// ─── Cobrar ───────────────────────────────────────────────────────────────────

async function fetchPackUses(packId: string): Promise<Sale[]> {
  const snap = await getDocs(query(collection(db, 'sales'), where('packSaleId', '==', packId)));
  return toSales(snap.docs);
}

/**
 * Registra un cobro. En una sola transacción guarda el cobro, descuenta el
 * stock y marca la cita como Pagada: o se escribe todo, o no se escribe nada.
 */
export async function chargeTicket(
  input: SaleInput,
  user: User | null,
  activePackSessions?: number,
): Promise<Sale> {
  const session = input.session;

  // Ventas antiguas de esta cita (tenían id aleatorio)
  if (session) {
    const prev = await getDocs(query(collection(db, 'sales'), where('sessionId', '==', session.id)));
    if (!prev.empty) throw new SaleError('Esta cita ya fue cobrada.');
  }

  const saleRef = session
    ? doc(db, 'sales', sessionSaleId(session.id))
    : doc(collection(db, 'sales'));
  const sale = buildSale(saleRef.id, input);

  // Otra persona pudo usar la última sesión del pack mientras tanto
  if (sale.packSaleId && sale.packSaleId !== sale.id && activePackSessions !== undefined) {
    const uses = await fetchPackUses(sale.packSaleId);
    if (countPackUses(uses, sale.packSaleId) >= activePackSessions) {
      throw new SaleError('El pack de este paciente ya no tiene sesiones.');
    }
  }

  const saved = await runTransaction(db, async (tx) => {
    const sessionRef  = session ? doc(db, 'sessions', session.id) : null;
    const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;
    let prevStatus: Session['status'] | undefined;

    if (session) {
      if ((await tx.get(saleRef)).exists()) throw new SaleError('Esta cita ya fue cobrada.');
      if (!sessionSnap?.exists()) throw new SaleError('La cita ya no existe.');
      prevStatus = (sessionSnap.data() as Session).status;
      if (prevStatus === 'Cancelada') throw new SaleError('La cita fue cancelada.');
    }

    const items = sale.items ?? [];
    const productIds = Array.from(new Set(items.flatMap(i => (i.productId ? [i.productId] : []))));
    const stock = new Map<string, number>();
    for (const id of productIds) {
      const snap = await tx.get(doc(db, 'products', id));
      if (snap.exists()) stock.set(id, Number(snap.data().stock) || 0);
    }

    const finalItems = items.map(item => {
      const current = item.productId ? stock.get(item.productId) : undefined;
      if (current === undefined) return item;
      const deducted = Math.min(current, item.qty);
      stock.set(item.productId!, current - deducted);
      return { ...item, stockDeducted: deducted };
    });

    const finalSale: Sale = {
      ...sale,
      items: finalItems,
      ...(prevStatus ? { sessionPrevStatus: prevStatus } : {}),
    };
    const { id: _id, ...data } = finalSale;
    tx.set(saleRef, data);
    stock.forEach((value, id) => tx.update(doc(db, 'products', id), { stock: value }));
    if (sessionRef) tx.update(sessionRef, { status: 'Pagada' });
    return finalSale;
  });

  if (user && session) {
    void writeAuditLog(user, 'update_session_status', session.id, input.patientName, {
      oldStatus: saved.sessionPrevStatus,
      newStatus: 'Pagada',
    });
  }
  return saved;
}

/**
 * Anula un cobro: devuelve el stock, libera la sesión del pack y deja la cita
 * como estaba antes de cobrarla.
 */
export async function deleteSale(id: string, user: User | null = null): Promise<void> {
  const uses = (await fetchPackUses(id)).filter(u => u.id !== id);
  if (uses.length > 0) {
    throw new SaleError('Este pack ya tiene sesiones usadas. Anula primero esos cobros.');
  }

  const restored = await runTransaction(db, async (tx) => {
    const saleRef  = doc(db, 'sales', id);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists()) return null;
    const sale = { ...(saleSnap.data() as Omit<Sale, 'id'>), id };

    const back = new Map<string, number>();
    saleItems(sale).forEach(i => {
      if (i.kind === 'product' && i.productId) {
        back.set(i.productId, (back.get(i.productId) ?? 0) + (i.stockDeducted ?? i.qty));
      }
    });

    const sessionRef  = sale.sessionId ? doc(db, 'sessions', sale.sessionId) : null;
    const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;
    const updates: { id: string; stock: number }[] = [];
    for (const [productId, qty] of back) {
      const snap = await tx.get(doc(db, 'products', productId));
      if (snap.exists()) updates.push({ id: productId, stock: (Number(snap.data().stock) || 0) + qty });
    }

    updates.forEach(u => tx.update(doc(db, 'products', u.id), { stock: u.stock }));
    tx.delete(saleRef);

    if (sessionRef && sessionSnap?.exists() && (sessionSnap.data() as Session).status === 'Pagada') {
      const prev = sale.sessionPrevStatus;
      const newStatus: Session['status'] = prev && prev !== 'Pagada' ? prev : 'Efectuada';
      tx.update(sessionRef, { status: newStatus });
      return { sessionId: sale.sessionId!, patientName: sale.patientName, newStatus };
    }
    return null;
  });

  if (user && restored) {
    void writeAuditLog(user, 'update_session_status', restored.sessionId, restored.patientName, {
      oldStatus: 'Pagada',
      newStatus: restored.newStatus,
    });
  }
}
