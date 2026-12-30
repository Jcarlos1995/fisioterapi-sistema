// Boceto del comprobante electrónico. Todavía NO imprime ni emite nada:
// faltan los datos reales de la empresa y definir el tipo de comprobante.
import React from 'react';
import { Info, X } from 'lucide-react';
import logo from '../../../assets/logo-fisioterapia.png';
import useEscKey from '../../../shared/hooks/useEscKey';
import { formatMoney, Sale, saleItems } from '../caja';

/** Datos de ejemplo; se reemplazan cuando el comprobante sea funcional. */
const SAMPLE = {
  company: 'RAZÓN SOCIAL DE EJEMPLO',
  ruc:     '00000000000',
  address: 'Dirección fiscal de ejemplo',
  number:  'B000-00000000',
};

const Row: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div className={`flex justify-between gap-4 ${strong ? 'text-base font-bold' : ''}`}><span>{label}</span><span className="text-right tabular-nums">{value}</span></div>
);

const ReceiptPreviewModal: React.FC<{ sale: Sale; patientDni?: string; onClose: () => void }> = ({ sale, patientDni, onClose }) => {
  useEscKey(onClose);
  const issued = new Date(sale.createdAt).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima' });
  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Boceto del comprobante" onClick={e => e.stopPropagation()} className="bg-slate-100 w-full max-w-sm rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between pl-5 pr-2 py-2 bg-white border-b border-slate-200">
          <h3 className="font-bold text-slate-900">Imprimir recibo</h3>
          <button autoFocus onClick={onClose} aria-label="Cerrar" className="p-3 rounded-lg text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="overflow-auto p-5">
          <p className="flex gap-2 text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2.5 mb-4">
            <Info size={16} className="shrink-0 mt-0.5" /> Boceto: los datos de la empresa son de ejemplo. Aún no imprime ni emite comprobantes.
          </p>
          <div className="relative bg-white px-5 py-6 text-[13px] leading-relaxed text-slate-800 shadow-sm overflow-hidden">
            <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center pointer-events-none select-none">
              <span className="-rotate-[30deg] text-6xl font-black text-slate-900/[0.06]">BOCETO</span>
            </span>
            <div className="text-center">
              <img src={logo} alt="Fisioterapi Chepén" className="h-14 mx-auto mb-2 object-contain" />
              <p className="font-bold">{SAMPLE.company}</p>
              <p>RUC {SAMPLE.ruc}</p>
              <p>{SAMPLE.address}</p>
              <p className="font-bold mt-3">BOLETA DE VENTA ELECTRÓNICA</p>
              <p className="font-bold">{SAMPLE.number}</p>
            </div>
            <div className="border-t border-dashed border-slate-400 mt-3 pt-3">
              <Row label="Fecha" value={issued} />
              <Row label="Cliente" value={sale.patientName} />
              <Row label="DNI" value={patientDni || '—'} />
            </div>
            <div className="border-t border-dashed border-slate-400 mt-3 pt-3 space-y-1.5">
              {saleItems(sale).map((item, i) => (
                <div key={i} className="flex justify-between gap-4">
                  <span>{item.qty} × {item.name}{item.covered && <span className="block text-slate-500">1 sesión con pack</span>}</span>
                  <span className="shrink-0 tabular-nums">{formatMoney(item.total)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-slate-400 mt-3 pt-3">
              {!!sale.discount && <><Row label="Subtotal" value={formatMoney(sale.subtotal ?? sale.total)} /><Row label="Descuento" value={`- ${formatMoney(sale.discount)}`} /></>}
              <Row label="TOTAL" value={formatMoney(sale.total)} strong />
              {sale.paymentMethod && <Row label="Pago" value={sale.paymentMethod} />}
              {!!sale.cashReceived && <><Row label="Recibido" value={formatMoney(sale.cashReceived)} /><Row label="Vuelto" value={formatMoney(sale.cashReceived - sale.total)} /></>}
            </div>
            <div className="text-center mt-4">
              <div className="w-24 h-24 mx-auto border-2 border-dashed border-slate-300 flex items-center justify-center text-slate-500">Código QR</div>
              <p className="mt-3">¡Gracias por su visita!</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReceiptPreviewModal;
