import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CartLayoutComponent } from './cart-layout.component';

@Component({
  imports: [CartLayoutComponent],
  template: `<app-cart-layout [totalItems]="3" [total]="360" [canCheckout]="canCheckout" [checkoutAvailable]="available" checkoutReason="Aún no" [checkingOut]="checkingOut" (checkout)="checkouts = checkouts + 1" (clear)="cleared = cleared + 1"><p class="projected">línea</p></app-cart-layout>`,
})
class HostComponent {
  canCheckout = true;
  available = true;
  cleared = 0;
  checkingOut = false;
  checkouts = 0;
}

describe('CartLayoutComponent', () => {
  function render(canCheckout: boolean, available: boolean) {
    TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.canCheckout = canCheckout;
    fixture.componentInstance.available = available;
    fixture.detectChanges();
    return fixture;
  }

  const checkout = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('.checkout')!;

  it('proyecta las líneas y enseña las plazas y el total', () => {
    const element: HTMLElement = render(true, true).nativeElement;
    expect(element.querySelector('.lines .projected')).not.toBeNull();
    expect(element.querySelector('.summary dl')?.textContent).toContain('3');
    expect(element.querySelector('.total dd')?.textContent).toContain('360');
  });

  it('"Finalizar reserva" solo con las reservas disponibles y todo comprable; si no, el motivo', () => {
    expect(checkout(render(true, true).nativeElement).disabled).toBeFalse();
    TestBed.resetTestingModule();
    expect(checkout(render(false, true).nativeElement).disabled).toBeTrue();
    TestBed.resetTestingModule();
    const element: HTMLElement = render(true, false).nativeElement;
    expect(checkout(element).disabled).toBeTrue();
    expect(element.querySelector('#checkout-motivo')?.textContent).toContain('Aún no');
  });

  it('"Vaciar carrito" emite clear', () => {
    const fixture = render(true, true);
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((button) => button.textContent?.includes('Vaciar'))!.click();
    expect(fixture.componentInstance.cleared).toBe(1);
  });

  it('"Finalizar reserva" emite checkout; mientras se crea el pedido, desactivado y lo dice', () => {
    const fixture = render(true, true);
    const element: HTMLElement = fixture.nativeElement;
    checkout(element).click();
    expect(fixture.componentInstance.checkouts).toBe(1);
    expect(element.querySelector('#checkout-motivo')?.textContent).toContain('15 minutos');

    fixture.componentInstance.checkingOut = true;
    fixture.detectChanges();
    expect(checkout(element).disabled).toBeTrue();
    expect(checkout(element).textContent).toContain('Apartando tus plazas');
  });
});
