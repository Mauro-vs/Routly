import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CartItem } from '../../../../core/cart/cart.models';
import { cartItem } from '../../../../core/cart/testing/cart.fixtures';
import { CartItemDetailsComponent } from './cart-item-details.component';

describe('CartItemDetailsComponent', () => {
  function render(item: CartItem, pending = false) {
    TestBed.configureTestingModule({ imports: [CartItemDetailsComponent], providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(CartItemDetailsComponent);
    fixture.componentRef.setInput('item', item);
    fixture.componentRef.setInput('pending', pending);
    fixture.detectChanges();
    return fixture;
  }

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (element: HTMLElement, label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it('pinta la experiencia, la salida, el precio, las plazas y el subtotal, y enlaza con la salida elegida', () => {
    const element: HTMLElement = render(cartItem('a', { quantity: 2, subtotal: 240 })).nativeElement;
    expect(text(element.querySelector('h3'))).toBe('Pirineo en moto');
    expect(element.querySelector('h3 a')?.getAttribute('href')).toBe('/experiencias/pirineo-en-moto?salida=pirineo-2026-12-13-a');
    expect(text(element)).toContain('con Ana Rutas');
    expect(text(element.querySelector('.each'))).toContain('por persona');
    expect(text(element.querySelector('output'))).toBe('2 plazas');
    expect(text(element.querySelector('.subtotal'))).toContain('240');
    expect(element.querySelector('.note')).toBeNull();
  });

  it('− y + emiten la cantidad nueva, sin bajar de 1 ni pasar de las plazas libres', () => {
    const fixture = render(cartItem('a', { quantity: 2, stock: 3 }));
    const element: HTMLElement = fixture.nativeElement;
    const changes: number[] = [];
    fixture.componentInstance.quantityChange.subscribe((value) => changes.push(value));

    button(element, 'Una plaza menos').click();
    button(element, 'Una plaza más').click();
    expect(changes).toEqual([1, 3]);

    fixture.componentRef.setInput('item', cartItem('a', { quantity: 3, stock: 3 }));
    fixture.detectChanges();
    expect(button(element, 'Una plaza más').disabled).toBeTrue();
    fixture.componentRef.setInput('item', cartItem('a', { quantity: 1 }));
    fixture.detectChanges();
    expect(button(element, 'Una plaza menos').disabled).toBeTrue();
  });

  it('Quitar emite remove; mientras está pendiente, todo desactivado', () => {
    const fixture = render(cartItem('a', { quantity: 2 }));
    let removed = 0;
    fixture.componentInstance.remove.subscribe(() => removed++);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.remove')!.click();
    expect(removed).toBe(1);

    TestBed.resetTestingModule();
    const pending: HTMLElement = render(cartItem('a', { quantity: 2 }), true).nativeElement;
    expect([...pending.querySelectorAll('button')].every((item) => item.disabled)).toBeTrue();
  });

  it('cada estado con su aviso; la no disponible, atenuada, sin enlace y sin cambiar plazas', () => {
    expect(text(render(cartItem('a', { status: 'price_changed', price: 130, previousPrice: 120 })).nativeElement.querySelector('.note'))).toContain('El precio ha cambiado');
    TestBed.resetTestingModule();
    expect(text(render(cartItem('a', { status: 'not_enough_seats', quantity: 4, stock: 2 })).nativeElement.querySelector('.note'))).toContain('Solo quedan 2 plazas libres');
    TestBed.resetTestingModule();

    const element: HTMLElement = render(cartItem('a', { status: 'unavailable', quantity: 2 })).nativeElement;
    expect(text(element.querySelector('.note'))).toContain('ya no se puede reservar');
    expect(element.querySelector('.line')?.classList).toContain('is-off');
    expect(element.querySelector('h3 a')).toBeNull();
    expect(button(element, 'Una plaza menos').disabled).toBeTrue();
    expect(element.querySelector<HTMLButtonElement>('.remove')!.disabled).toBeFalse();
  });
});
