import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ProfileStore } from '../profile/profile.store';
import { myProfile } from '../profile/testing/profile.fixtures';
import { AttendeesStore } from './attendees.store';
import { cartItem } from './testing/cart.fixtures';

describe('AttendeesStore', () => {
  let store: AttendeesStore;
  let http: HttpTestingController;

  async function withProfile(canBuy: boolean): Promise<void> {
    const load = TestBed.inject(ProfileStore).load();
    http.expectOne('/api/profile/me').flush(myProfile(canBuy));
    await load;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting(), AttendeesStore],
    });
    store = TestBed.inject(AttendeesStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const useProfile = () => store.groups().map((group) => group.seats.map((seat) => seat.controls.useProfile.value));

  it('una plaza por asiento, agrupadas por salida; "Soy yo" en la primera de cada salida', async () => {
    await withProfile(true);
    store.sync([cartItem('a', { quantity: 2 }), cartItem('b')]);
    expect(store.groups().map((group) => [group.departureId, group.seats.length])).toEqual([
      ['dep-a', 2],
      ['dep-b', 1],
    ]);
    expect(useProfile()).toEqual([[true, false], [true]]);
    expect(store.valid()).toBeFalse();
  });

  it('sin poder comprar a mi nombre, nadie es "Soy yo"; al completar el perfil, se marca donde no hay nada escrito', async () => {
    await withProfile(false);
    store.sync([cartItem('a', { quantity: 2 })]);
    expect(useProfile()).toEqual([[false, false]]);
    store.setUseProfile('dep-a', 0, true);
    expect(useProfile()).toEqual([[false, false]]);

    store.groups()[0].seats[0].controls.fullName.setValue('Luis Pardo');
    const reload = TestBed.inject(ProfileStore).load({ force: true });
    http.expectOne('/api/profile/me').flush(myProfile(true));
    await reload;
    store.applyProfile();
    expect(useProfile()).toEqual([[false, true]]);
  });

  it('"Soy yo" una vez por salida: marcarlo en otra plaza lo quita de la anterior', async () => {
    await withProfile(true);
    store.sync([cartItem('a', { quantity: 3 })]);
    store.setUseProfile('dep-a', 2, true);
    expect(useProfile()).toEqual([[false, false, true]]);
    store.setUseProfile('dep-a', 2, false);
    expect(useProfile()).toEqual([[false, false, false]]);
  });

  it('valida a mano nombre, correo y documento; holders() lo manda normalizado', async () => {
    await withProfile(true);
    store.sync([cartItem('a', { quantity: 2 })]);
    const seat = store.groups()[0].seats[1];
    expect(store.submit()).toBeFalse();
    expect(store.submitted()).toBeTrue();
    expect(Object.keys(seat.errors ?? {})).toEqual(['fullName', 'email', 'document']);

    seat.patchValue({ fullName: '  Luis   Pardo ', email: 'Luis@Example.com', documentType: 'nie', documentNumber: 'x-1234567-l' });
    expect(store.valid()).toBeTrue();
    expect(store.holders()).toEqual([
      {
        departureId: 'dep-a',
        tickets: [{ useProfile: true }, { fullName: 'Luis Pardo', email: 'luis@example.com', documentType: 'nie', documentNumber: 'X1234567L' }],
      },
    ]);
  });

  it('al cambiar el carrito conserva lo escrito en las salidas que siguen', async () => {
    await withProfile(true);
    store.sync([cartItem('a', { quantity: 2 })]);
    store.groups()[0].seats[1].controls.fullName.setValue('Luis Pardo');
    store.sync([cartItem('a', { quantity: 3 }), cartItem('b')]);
    expect(store.groups()[0].seats[1].controls.fullName.value).toBe('Luis Pardo');
    expect(useProfile()).toEqual([[true, false, false], [true]]);
    store.reset();
    expect(store.groups()).toEqual([]);
  });
});
