import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfessionalsManager from '../../modules/professionals/ProfessionalsManager';
import { passwordResetErrorMessage } from '../../modules/auth/passwordReset';

const h = vi.hoisted(() => ({
  sendReset: vi.fn(), showToast: vi.fn(), session: { isTI: true }, auth: { languageCode: null as string | null },
}));

vi.mock('../../lib/firebase', () => ({ auth: h.auth, db: {} }));
vi.mock('firebase/auth', () => ({ sendPasswordResetEmail: h.sendReset }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock('../../context/AuthContext', () => {
  const none = { add: false, edit: false, delete: false };
  return {
    useAuth: () => ({ user: { uid: 'ti1' }, isTI: h.session.isTI, isViewer: false, permissions: { professionals: none } }),
  };
});
vi.mock('../../modules/professionals/professionalsService', () => ({
  subscribeToProfessionals: (onData: (d: unknown[]) => void) => { onData([]); return () => undefined; },
  fetchActiveUsers: async () => [{ uid: 'u2', email: 'ana@x.test', role: 'operador', active: true }],
  createProfessional: vi.fn(), updateProfessional: vi.fn(), deleteProfessional: vi.fn(),
  setUserActive: vi.fn(), setUserRole: vi.fn(),
}));

const openReset = async () => {
  render(<ProfessionalsManager />);
  fireEvent.click(screen.getByText('Usuarios Activos'));
  fireEvent.click(await screen.findByLabelText('Restablecer contraseña de ana@x.test'));
};

describe('Restablecer contraseña', () => {
  beforeEach(() => { vi.clearAllMocks(); h.session.isTI = true; h.sendReset.mockResolvedValue(undefined); });

  it('pide confirmación y luego envía el correo en español', async () => {
    await openReset();
    expect(h.sendReset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Enviar correo'));
    await waitFor(() => expect(h.sendReset).toHaveBeenCalledWith(h.auth, 'ana@x.test'));
    expect(h.auth.languageCode).toBe('es');
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith('Correo solicitado para ana@x.test'));
  });

  it('cancelar no envía nada', async () => {
    await openReset();
    fireEvent.click(screen.getByText('Cancelar'));
    expect(h.sendReset).not.toHaveBeenCalled();
    expect(screen.queryByText('Enviar correo')).toBeNull();
  });

  it('muestra el error si Firebase lo rechaza', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.sendReset.mockRejectedValue({ code: 'auth/too-many-requests' });
    await openReset();
    fireEvent.click(screen.getByText('Enviar correo'));
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith(expect.stringContaining('Demasiados'), 'error'));
  });

  it('quien no es TI no ve la gestión de usuarios', () => {
    h.session.isTI = false;
    render(<ProfessionalsManager />);
    expect(screen.queryByText('Usuarios Activos')).toBeNull();
  });

  it('traduce los errores conocidos y tiene mensaje genérico', () => {
    expect(passwordResetErrorMessage({ code: 'auth/user-not-found' })).toContain('No existe');
    expect(passwordResetErrorMessage(null)).toContain('No se pudo');
  });
});
