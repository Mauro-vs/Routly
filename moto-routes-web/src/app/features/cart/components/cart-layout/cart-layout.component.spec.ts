import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CartLayoutComponent } from './cart-layout.component';

@Component({
  imports: [CartLayoutComponent],
  template: `<app-cart-layout [totalItems]="3" [total]="360" [canCheckout]="canCheckout" [checkingOut]="checkingOut" (checkout)="checkouts = checkouts + 1" (clear)="cleared = cleared + 1"><p class="projected">línea</p></app-cart-layout>`,
})
class HostComponent {
  canCheckout = true;
  cleared = 0;
  checkingOut = false;
  checkouts = 0;
}

describe('CartLayoutComponent', () => {
  function render(canCheckout: boolean) {
    TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.canCheckout = canCheckout;
    fixture.detectChanges();
    return fixture;
  }

  const checkout = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('.checkout')!;

  it('proyecta las líneas y enseña las plazas y el total', () => {
    const element: HTMLElement = render(true).nativeElement;
    expect(element.querySelector('.lines .projected')).not.toBeNull();
    expect(element.querySelector('.summary dl')?.textContent).toContain('3');
    expect(element.querySelector('.total dd')?.textContent).toContain('360');
  });

  it('"Continuar" solo con todo comprable, y dice lo que viene después', () => {
    const element: HTMLElement = render(true).nativeElement;
    expect(checkout(element).disabled).toBeFalse();
    expect(checkout(element).textContent).toContain('Continuar');
    expect(element.querySelector('#checkout-motivo')?.textContent).toContain('asistente');
    TestBed.resetTestingModule();
    expect(checkout(render(false).nativeElement).disabled).toBeTrue();
  });

  it('"Vaciar carrito" emite clear', () => {
    const fixture = render(true);
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((button) => button.textContent?.includes('Vaciar'))!.click();
    expect(fixture.componentInstance.cleared).toBe(1);
  });

  it('"Continuar" emite checkout; ocupado, desactivado', () => {
    const fixture = render(true);
    const element: HTMLElement = fixture.nativeElement;
    checkout(element).click();
    expect(fixture.componentInstance.checkouts).toBe(1);
    fixture.componentInstance.checkingOut = true;
    fixture.detectChanges();
    expect(checkout(element).disabled).toBeTrue();
  });
});
