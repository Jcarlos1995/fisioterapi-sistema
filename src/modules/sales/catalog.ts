// Catálogo unificado de la Caja: servicios, productos, equipos y packs sin repetir.
import { Activity, LucideIcon, Package, Stethoscope, Ticket } from 'lucide-react';
import { INSTRUMENTS, THERAPY_TYPES } from '../../constants';
import { Product } from '../../types';
import { ItemKind, mergeNames, normalizeName, PackOffer } from './caja';
import { CatalogItem } from './catalogService';

export interface CatalogEntry {
  key: string;
  kind: ItemKind;
  name: string;
  price: number;
  productId?: string;
  stock?: number;
  pack?: PackOffer;
  catalogId?: string; // solo ítems agregados desde la app (se pueden quitar)
}

export const KIND_META: Record<ItemKind, { label: string; Icon: LucideIcon; text: string; bg: string }> = {
  service:    { label: 'Servicios', Icon: Stethoscope, text: 'text-blue-700',    bg: 'bg-blue-50' },
  product:    { label: 'Productos', Icon: Package,     text: 'text-amber-700',   bg: 'bg-amber-50' },
  instrument: { label: 'Equipos',   Icon: Activity,    text: 'text-emerald-700', bg: 'bg-emerald-50' },
  pack:       { label: 'Packs',     Icon: Ticket,      text: 'text-violet-700',  bg: 'bg-violet-50' },
};

interface CatalogSources {
  prices: Record<string, number>;
  products: Product[];
  catalogItems: CatalogItem[];
  taskNames: string[]; // tratamientos activos de Terapia Diaria
}

export const buildCatalog = ({ prices, products, catalogItems, taskNames }: CatalogSources): CatalogEntry[] => {
  const ofKind = (kind: CatalogItem['kind']) => catalogItems.filter(c => c.kind === kind).map(c => c.name);
  const idOf = (kind: CatalogItem['kind'], name: string) =>
    catalogItems.find(c => c.kind === kind && normalizeName(c.name) === normalizeName(name))?.id;

  // Un equipo repetido en Terapia Diaria (Láser, Magneto…) cuenta solo como equipo
  const equipment = mergeNames([INSTRUMENTS, ofKind('instrument')]);
  const services  = mergeNames([THERAPY_TYPES, ofKind('service'), taskNames], equipment);

  const named = (kind: 'service' | 'instrument', name: string): CatalogEntry => {
    const catalogId = idOf(kind, name);
    return { key: `${kind}:${name}`, kind, name, price: kind === 'service' ? prices[name] ?? 0 : 0, ...(catalogId ? { catalogId } : {}) };
  };

  return [
    ...services.map(n => named('service', n)),
    ...catalogItems.filter(c => c.kind === 'pack' && c.service && c.sessions).map((c): CatalogEntry => ({
      key: `pack:${c.id}`, kind: 'pack', name: c.name, price: c.price ?? 0, catalogId: c.id,
      pack: { service: c.service!, sessions: c.sessions!, validDays: c.validDays ?? 30 },
    })),
    ...products.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p): CatalogEntry => ({
      key: `product:${p.id}`, kind: 'product', name: p.name, price: Number(p.price) || 0,
      productId: p.id, stock: Number(p.stock) || 0,
    })),
    ...equipment.map(n => named('instrument', n)),
  ];
};
