import { describe, expect, it } from 'vitest';
import {
  addDays, buildSale, chargeBlocker, findPackFor, isPackActive, isReadyToCharge, limaToday, mergeNames,
  packRemaining, revenueByMethod, revenueSplit, Sale, SaleInput, saleItems, TicketLine, ticketTotals,
} from '../modules/sales/caja';
import { buildCatalog } from '../modules/sales/catalog';

const fisio: TicketLine = { kind: 'service', name: 'Fisioterapia', unitPrice: 50, qty: 1 };
const gel: TicketLine   = { kind: 'product', name: 'Gel', productId: 'p1', unitPrice: 12.5, qty: 2 };
const packLine: TicketLine = {
  kind: 'pack', name: 'Pack 10', unitPrice: 420, qty: 1, pack: { service: 'Fisioterapia', sessions: 10, validDays: 60 },
};
const input = (over: Partial<SaleInput> = {}): SaleInput => ({
  patientId: 'pt1', patientName: 'Ana', lines: [fisio], equipment: [], discount: 0, paymentMethod: 'Yape',
  date: '2026-12-30', createdAt: '2026-12-30T15:00:00.000Z', createdByUid: 'u1', createdByName: 'Admin', ...over,
});
const sale = (over: Partial<Sale>): Sale => ({ ...buildSale('s', input()), ...over });
const pack = sale({ id: 'pk', validOnlyToday: false, validFrom: '2026-12-01', validTo: '2027-01-30', packService: 'Fisioterapia', packSessions: 2 });

/** Busca undefined en cualquier nivel: Firestore rechaza el documento entero. */
const hasUndefined = (v: unknown): boolean =>
  v === undefined || (typeof v === 'object' && v !== null && Object.values(v).some(hasUndefined));

describe('totales del ticket', () => {
  it('suma varias líneas y aplica el descuento', () => {
    expect(ticketTotals([fisio, gel], 5)).toMatchObject({ subtotal: 75, discount: 5, total: 70 });
  });
  it('el descuento nunca deja el total negativo ni lo aumenta', () => {
    expect(ticketTotals([fisio], 80).total).toBe(0);
    expect(ticketTotals([fisio], -10).total).toBe(50);
  });
  it('el pack cubre una sola unidad de su servicio', () => {
    expect(ticketTotals([{ ...fisio, qty: 2 }, gel], 0, 'fisioterapia').total).toBe(75);
    expect(ticketTotals([fisio], 0, 'Quiropraxia').total).toBe(50);
  });
  it('un pack vendido hoy cubre la sesión del mismo ticket', () => {
    expect(ticketTotals([fisio, packLine], 0).total).toBe(420);
  });
  it('bloquea ticket vacío, sin precio o con efectivo insuficiente', () => {
    expect(chargeBlocker([], 0, 'Yape', 0)).toBeTruthy();
    expect(chargeBlocker([{ ...fisio, unitPrice: 0 }], 0, 'Yape', 0)).toContain('Fisioterapia');
    expect(chargeBlocker([fisio], 0, 'Efectivo', 20)).toContain('no alcanza');
    expect(chargeBlocker([fisio], 0, 'Efectivo', 100)).toBeNull();
    expect(chargeBlocker([{ ...fisio, unitPrice: 0 }], 0, 'Yape', 0, 'Fisioterapia')).toBeNull();
  });
});

describe('documento guardado', () => {
  it('nunca contiene undefined (Firestore lo rechaza)', () => {
    const variants = [
      input(), input({ lines: [gel], paymentMethod: undefined, notes: undefined }), input({ lines: [fisio, packLine] }),
      input({ session: { id: 'c1', status: 'Efectuada' }, activePackId: 'pk', activePackService: 'Fisioterapia' }),
    ];
    variants.forEach(v => expect(hasUndefined(buildSale('x', v))).toBe(false));
  });
  it('vender un pack guarda vigencia y descuenta la sesión de hoy', () => {
    expect(buildSale('x', input({ lines: [fisio, packLine] }))).toMatchObject({
      total: 420, validOnlyToday: false, validFrom: '2026-12-30', validTo: '2027-02-28', packSessions: 10, packSaleId: 'x',
    });
  });
  it('vender solo el pack no gasta sesiones', () => {
    expect(buildSale('x', input({ lines: [packLine] })).packSaleId).toBeUndefined();
  });
  it('usar un pack no registra ingreso ni forma de pago', () => {
    const s = buildSale('x', input({ activePackId: 'pk', activePackService: 'Fisioterapia' }));
    expect(s).toMatchObject({ total: 0, packSaleId: 'pk' });
    expect(s.paymentMethod).toBeUndefined();
  });
});

describe('packs', () => {
  const use = (id: string) => sale({ id, packSaleId: 'pk' });
  it('cuenta las sesiones y se agota', () => {
    expect(packRemaining(pack, [use('a')])).toBe(1);
    expect(isPackActive(pack, [use('a'), use('b')], '2026-12-30')).toBe(false);
  });
  it('un pack antiguo sin sesiones sigue vigente por fechas', () => {
    const { packSessions: _s, packService: _p, ...legacy } = pack;
    const old = { ...legacy, itemName: 'Fisioterapia' } as Sale;
    expect(isPackActive(old, [use('a'), use('b'), use('c')], '2026-12-30')).toBe(true);
    expect(isPackActive(old, [], '2027-02-01')).toBe(false);
  });
  it('solo sirve al paciente y servicio correctos, y usa primero el que vence antes', () => {
    const sooner = { ...pack, id: 'pk2', validTo: '2027-01-05' };
    expect(findPackFor([pack, sooner], [], 'pt1', ['Fisioterapia'], '2026-12-30')?.id).toBe('pk2');
    expect(findPackFor([pack], [], 'otro', ['Fisioterapia'], '2026-12-30')).toBeNull();
    expect(findPackFor([pack], [], 'pt1', ['Quiropraxia'], '2026-12-30')).toBeNull();
  });
});

describe('fechas en hora de Lima', () => {
  it('a las 8 pm en Lima sigue siendo el mismo día', () => {
    expect(limaToday(new Date('2026-12-31T01:00:00Z'))).toBe('2026-12-30');
  });
  it('suma días cruzando el año', () => expect(addDays('2026-12-30', 3)).toBe('2027-01-02'));
  it('una cita se cobra al llegar su hora o si ya se atendió', () => {
    const now = new Date('2026-12-30T15:00:00Z'); // 10:00 en Lima
    const cita = { date: '2026-12-30', time: '10:30', status: 'Programada' as const };
    expect(isReadyToCharge(cita, now)).toBe(false);
    expect(isReadyToCharge({ ...cita, time: '10:00' }, now)).toBe(true);
    expect(isReadyToCharge({ ...cita, status: 'Efectuada' }, now)).toBe(true);
  });
});

describe('catálogo y reportes', () => {
  it('une nombres sin repetir aunque cambien tildes o mayúsculas', () => {
    expect(mergeNames([['Láser', 'TENS'], ['laser ', 'Magneto']], ['tens'])).toEqual(['Láser', 'Magneto']);
  });
  it('un equipo repetido en Terapia Diaria aparece una sola vez, como equipo', () => {
    const c = buildCatalog({ prices: { Infrarrojo: 9 }, products: [], catalogItems: [], taskNames: ['Infrarrojo', 'Vendaje'] });
    expect(c.filter(e => e.name === 'Infrarrojo').map(e => e.kind)).toEqual(['instrument']);
    expect(c.find(e => e.name === 'Vendaje')?.kind).toBe('service');
  });
  it('lee ventas antiguas sin detalle', () => {
    const { items: _i, paymentMethod: _m, ...old } = sale({ type: 'product', itemName: 'Gel', total: 30, unitPrice: 15, qty: 2 });
    expect(saleItems(old as Sale)).toEqual([{ kind: 'product', name: 'Gel', unitPrice: 15, qty: 2, total: 30 }]);
    expect(revenueByMethod([old as Sale])).toEqual([{ method: 'Sin registrar', total: 30 }]);
  });
  it('reparte el descuento entre productos y atención', () => {
    const s = buildSale('x', input({ lines: [fisio, gel], discount: 15 }));
    expect(revenueSplit([s])).toEqual({ products: 20, care: 40 });
  });
});
