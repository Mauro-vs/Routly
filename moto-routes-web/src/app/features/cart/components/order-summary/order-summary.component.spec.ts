import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { order } from '../../../../core/checkout/testing/checkout.fixtures';
import { OrderSummaryComponent } from './order-summary.component';

describe('OrderSummaryComponent', () => {
  function render(secondsLeft: number, counting: boolean) {
    TestBed.configureTestingModule({ imports: [OrderSummaryComponent], providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(OrderSummaryComponent);
    fixture.componentRef.setInput('order', order());
    fixture.componentRef.setInput('secondsLeft', secondsLeft);
    fixture.componentRef.setInput('counting', counting);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('el código, las líneas y el total', () => {
    const element = render(600, true);
    expect(element.querySelector('.code')?.textContent).toContain('RTL-ORD-261209-4KX7P');
    expect(element.querySelectorAll('.items li').length).toBe(1);
    expect(element.querySelector('.items')?.textContent).toContain('Pirineo en moto');
    expect(element.querySelector('.items')?.textContent).toContain('2 plazas');
    expect(element.querySelector('.total')?.textContent).toContain('240');
  });

  it('la cuenta atrás en minutos y segundos, y en aviso los dos últimos minutos', () => {
    let element = render(872, true);
    expect(element.querySelector('[role="timer"]')?.textContent).toBe('14:32');
    expect(element.querySelector('.timer.urgent')).toBeNull();
    TestBed.resetTestingModule();
    element = render(65, true);
    expect(element.querySelector('[role="timer"]')?.textContent).toBe('1:05');
    expect(element.querySelector('.timer.urgent')).not.toBeNull();
  });

  it('sin counting no hay cuenta atrás', () => {
    expect(render(600, false).querySelector('.timer')).toBeNull();
  });
});
