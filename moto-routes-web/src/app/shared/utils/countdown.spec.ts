import { countdown } from './countdown';

describe('countdown', () => {
  // Las 23:30 del 13 en la península
  const now = new Date('2026-12-13T22:30:00.000Z');

  it('cuenta días de calendario en la península, no bloques de 24 horas', () => {
    expect(countdown('2026-12-14T06:00:00.000Z', now)).toBe('Es mañana');
    expect(countdown('2026-12-27T06:00:00.000Z', now)).toBe('Faltan 14 días');
    expect(countdown('2026-12-13T22:45:00.000Z', now)).toBe('Es hoy');
    // Las 00:15 del 14 allí, aunque en UTC sea aún el 13
    expect(countdown('2026-12-13T23:15:00.000Z', now)).toBe('Es mañana');
  });
});
