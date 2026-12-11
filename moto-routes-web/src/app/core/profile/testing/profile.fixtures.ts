import { MyProfile } from '../profile.models';

/** Mi perfil como lo manda GET /api/profile/me: completo (puedo comprar a mi nombre) o sin documento */
export function myProfile(canBuy = true, overrides: Partial<MyProfile> = {}): MyProfile {
  return {
    _id: 'u1',
    name: 'Marta',
    email: 'marta@routly.dev',
    role: 'rider',
    coverImage: null,
    profile: {
      firstName: 'Marta',
      lastName: 'Ruiz Gómez',
      preferences: { ticketEmails: true, reminders: true, marketing: false, language: 'es' },
      ...(canBuy && { document: { type: 'dni', last4: '678Z', verifiedAt: null } }),
    } as MyProfile['profile'],
    completeness: canBuy
      ? { percent: 70, missing: ['phone'], canBuy: true, missingToBuy: [] }
      : { percent: 40, missing: ['document', 'phone'], canBuy: false, missingToBuy: ['document'] },
    ...overrides,
  };
}
