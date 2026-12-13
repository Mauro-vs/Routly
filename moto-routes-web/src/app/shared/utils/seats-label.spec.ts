import { seatsLabel } from './seats-label';

describe('seatsLabel', () => {
  it('avisa cuando quedan pocas, y sin dato no dice nada', () => {
    expect([8, 3, 1, 0].map((left) => seatsLabel(left)?.text)).toEqual(['8 plazas', 'Quedan 3', 'Queda 1', 'Completa']);
    expect([8, 3, 0].map((left) => seatsLabel(left)?.tone)).toEqual(['lime', 'warn', 'danger']);
    expect(seatsLabel(null)).toBeNull();
    expect(seatsLabel(undefined)).toBeNull();
  });
});
