// Catálogo de la Caja: precios editables en la misma lista.
import React, { useState } from 'react';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useToast } from '../../../context/ToastContext';
import ConfirmModal from '../../../shared/components/ConfirmModal';
import useEscKey from '../../../shared/hooks/useEscKey';
import { updateProductPrice } from '../../products/productsService';
import { ItemKind, normalizeName, round2 } from '../caja';
import { CatalogEntry, KIND_META } from '../catalog';
import { addCatalogItem, addPackOffer, deleteCatalogItem, updatePackPrice } from '../catalogService';
import { saveServicePrice } from '../salesService';

interface CatalogTabProps { catalog: CatalogEntry[]; pricesReady: boolean; }

const FIELD = 'w-full h-11 rounded-xl border border-slate-200 px-3.5 text-base sm:text-sm bg-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const KINDS: ItemKind[] = ['service', 'product', 'instrument', 'pack'];

/** Precio que se guarda al salir del campo o con Enter. */
const PriceInput: React.FC<{ entry: CatalogEntry; disabled: boolean; onSave: (price: number) => void }> = ({ entry, disabled, onSave }) => {
  const [text, setText] = useState<string | null>(null); // null = sin editar
  const commit = () => {
    if (text === null) return;
    const value = round2(Number(text));
    if (Number.isFinite(value) && value >= 0 && value !== entry.price) onSave(value);
    setText(null);
  };
  return (
    <label className="flex items-center gap-2 shrink-0">
      <span className="text-sm text-slate-500">S/</span>
      <input
        type="number" min="0" step="0.5" inputMode="decimal" placeholder="0" disabled={disabled}
        aria-label={`Precio de ${entry.name}`}
        value={text ?? (entry.price || '')}
        onChange={e => setText(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className={`w-24 h-11 rounded-xl border px-3 text-right text-base sm:text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 ${entry.price ? 'border-slate-200' : 'border-amber-400'}`}
      />
    </label>
  );
};

const AddModal: React.FC<{ catalog: CatalogEntry[]; onClose: () => void }> = ({ catalog, onClose }) => {
  const { showToast } = useToast();
  const services = catalog.filter(c => c.kind === 'service');
  const [kind, setKind] = useState<'service' | 'instrument' | 'pack'>('service');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [service, setService] = useState(services[0]?.name ?? '');
  const [sessions, setSessions] = useState('10');
  const [validDays, setValidDays] = useState('60');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEscKey(onClose);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    const value = round2(Number(price) || 0);
    if (!clean) return setError('Escribe un nombre.');
    if (catalog.some(c => c.kind !== 'product' && normalizeName(c.name) === normalizeName(clean))) return setError('Ya existe algo con ese nombre.');
    if (kind !== 'instrument' && value <= 0) return setError('Escribe un precio mayor que cero.');
    const count = Math.floor(Number(sessions));
    const days  = Math.floor(Number(validDays));
    if (kind === 'pack' && (count < 2 || count > 60 || days < 1 || days > 730)) return setError('Revisa las sesiones (2 a 60) y los días (1 a 730).');
    setSaving(true);
    try {
      if (kind === 'pack') await addPackOffer({ name: clean, service, sessions: count, validDays: days, price: value });
      else {
        if (kind === 'service') await saveServicePrice(clean, value);
        await addCatalogItem(clean, kind);
      }
      showToast('Agregado al catálogo.');
      onClose();
    } catch (err) {
      console.error('Error al agregar al catálogo:', err);
      setError('No se pudo guardar. Intenta de nuevo.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-label="Agregar al catálogo" className="bg-white w-full max-w-md rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-auto">
        <h3 className="text-lg font-bold text-slate-900">Agregar al catálogo</h3>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Tipo">
          {([['service', 'Servicio'], ['instrument', 'Equipo'], ['pack', 'Pack']] as const).map(([k, text]) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setError(null); }}
              className={`min-h-[44px] rounded-xl border text-sm font-semibold ${kind === k ? 'bg-blue-50 border-blue-600 text-blue-700' : 'border-slate-200 text-slate-600'}`}>{text}</button>
          ))}
        </div>
        <label className="block text-sm font-medium text-slate-700">Nombre
          <input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder={kind === 'pack' ? 'Pack 10 sesiones de Fisioterapia' : ''} className={`${FIELD} mt-1`} />
        </label>
        {kind === 'pack' && (
          <>
            <label className="block text-sm font-medium text-slate-700">Servicio que cubre
              <select value={service} onChange={e => setService(e.target.value)} className={`${FIELD} mt-1`}>
                {services.map(s => <option key={s.key}>{s.name}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-slate-700">Sesiones
                <input type="number" min="2" max="60" value={sessions} onChange={e => setSessions(e.target.value)} className={`${FIELD} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-slate-700">Días de vigencia
                <input type="number" min="1" max="730" value={validDays} onChange={e => setValidDays(e.target.value)} className={`${FIELD} mt-1`} />
              </label>
            </div>
          </>
        )}
        {kind === 'instrument'
          ? <p className="text-sm text-slate-500">Los equipos van incluidos en la sesión y no se cobran aparte.</p>
          : <label className="block text-sm font-medium text-slate-700">Precio en soles
              <input type="number" min="0" step="0.5" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className={`${FIELD} mt-1`} />
            </label>}
        {error && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="flex-1 min-h-[44px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button type="submit" disabled={saving} className="flex-1 min-h-[44px] rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60">{saving ? 'Guardando…' : 'Agregar'}</button>
        </div>
      </form>
    </div>
  );
};

const CatalogTab: React.FC<CatalogTabProps> = ({ catalog, pricesReady }) => {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<ItemKind | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<CatalogEntry | null>(null);

  const unpriced = pricesReady ? catalog.filter(c => c.kind !== 'instrument' && c.price <= 0) : [];
  const visible  = catalog.filter(c => filter === 'all' || c.kind === filter);

  const save = async (entry: CatalogEntry, price: number) => {
    try {
      if (entry.kind === 'product') await updateProductPrice(entry.productId!, price);
      else if (entry.kind === 'pack') await updatePackPrice(entry.catalogId!, price);
      else await saveServicePrice(entry.name, price);
      showToast(`Precio de ${entry.name} guardado.`);
    } catch (err) {
      console.error('Error al guardar el precio:', err);
      showToast('No se pudo guardar el precio.', 'error');
    }
  };

  const remove = async () => {
    if (!toDelete?.catalogId) return;
    const entry = toDelete;
    setToDelete(null);
    try {
      await deleteCatalogItem(entry.catalogId!);
      showToast(`${entry.name} quitado del catálogo.`);
    } catch (err) {
      console.error('Error al quitar del catálogo:', err);
      showToast('No se pudo quitar.', 'error');
    }
  };

  return (
    <div>
      {unpriced.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl bg-amber-50 text-amber-800 px-4 py-3 mb-4 text-sm">
          <TriangleAlert size={18} className="shrink-0 mt-0.5" />
          <p><strong>Sin precio, no se pueden cobrar:</strong> {unpriced.map(c => c.name).join(', ')}.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar catálogo">
          {(['all', ...KINDS] as const).map(k => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`min-h-[40px] px-3.5 rounded-xl border text-sm font-medium ${filter === k ? 'bg-blue-50 border-blue-600 text-blue-700 font-semibold' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'}`}>
              {k === 'all' ? 'Todo' : KIND_META[k].label}
            </button>
          ))}
        </div>
        <button onClick={() => setAdding(true)} className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-200 font-semibold text-sm hover:border-slate-400 inline-flex items-center gap-2"><Plus size={16} /> Agregar</button>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {visible.length === 0 && <p className="p-5 text-sm text-slate-500">Todavía no hay nada aquí.</p>}
        {visible.map(entry => {
          const meta = KIND_META[entry.kind];
          return (
            <div key={entry.key} className="flex items-center gap-3 px-4 py-2.5">
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 max-sm:hidden ${meta.bg} ${meta.text}`}><meta.Icon size={17} /></span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900">{entry.name}</p>
                {entry.stock !== undefined && <p className={`text-xs ${entry.stock < 5 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>{entry.stock} en stock</p>}
                {entry.pack && <p className="text-xs text-slate-500">{entry.pack.sessions} sesiones de {entry.pack.service} · {entry.pack.validDays} días</p>}
              </div>
              {entry.kind === 'instrument'
                ? <span className="text-sm text-slate-500">Incluido en la sesión</span>
                : <PriceInput entry={entry} disabled={entry.kind === 'service' && !pricesReady} onSave={price => save(entry, price)} />}
              {entry.catalogId && (
                <button onClick={() => setToDelete(entry)} aria-label={`Quitar ${entry.name}`} className="p-3 -mr-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
              )}
            </div>
          );
        })}
      </div>
      {adding && <AddModal catalog={catalog} onClose={() => setAdding(false)} />}
      {toDelete && <ConfirmModal message={`¿Quitar "${toDelete.name}" del catálogo? Los cobros ya registrados no cambian.`} onConfirm={remove} onCancel={() => setToDelete(null)} />}
    </div>
  );
};

export default CatalogTab;
