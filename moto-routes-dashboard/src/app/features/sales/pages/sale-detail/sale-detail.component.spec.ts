import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ApiError } from '../../../../core/models/api-error.model';
import { ErrorHandlerService } from '../../../../core/services/error-handler.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { SalesService } from '../../services/sales.service';
import { sale, saleDetail, ticket } from '../../testing';
import { SaleDetailComponent, describeEvent } from './sale-detail.component';

describe('SaleDetailComponent', () => {
  let fixture: ComponentFixture<SaleDetailComponent>;
  let service: jasmine.SpyObj<SalesService>;
  let notifications: jasmine.SpyObj<NotificationService>;
  let errors: jasmine.SpyObj<ErrorHandlerService>;
  const el = () => fixture.nativeElement as HTMLElement;
  const buttons = () => Array.from(el().querySelectorAll<HTMLButtonElement>('.refund button'));

  async function render(detail = saleDetail()): Promise<void> {
    service.detail.and.resolveTo(detail);
    fixture = TestBed.createComponent(SaleDetailComponent);
    fixture.componentRef.setInput('id', 'o1');
    fixture.detectChanges();
    await fixture.whenStable();
    // La carga son promesas del store: un turno más para que lleguen
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  beforeEach(() => {
    service = jasmine.createSpyObj<SalesService>('SalesService', ['detail', 'refund']);
    service.refund.and.resolveTo(sale());
    notifications = jasmine.createSpyObj<NotificationService>('NotificationService', ['promptText', 'success']);
    errors = jasmine.createSpyObj<ErrorHandlerService>('ErrorHandlerService', ['handle']);
    errors.handle.and.callFake((error) => error as ApiError);
    TestBed.configureTestingModule({
      imports: [SaleDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: SalesService, useValue: service },
        { provide: NotificationService, useValue: notifications },
        { provide: ErrorHandlerService, useValue: errors },
      ],
    });
  });

  it('pinta las entradas con el documento enmascarado y la línea de tiempo', async () => {
    await render();
    expect(service.detail).toHaveBeenCalledWith('o1');
    expect(el().querySelector('h1')?.textContent).toContain('RTL-ORD-261210-AB12C');
    const tickets = el().querySelectorAll('.tickets li');
    expect(tickets.length).toBe(2);
    expect(tickets[0].textContent).toContain('DNI •••• 678Z');
    expect(el().querySelectorAll('.timeline li').length).toBe(2);
    expect(el().querySelector('.timeline')?.textContent).toContain('Pagado');
  });

  it('reembolsar las marcadas: pide el motivo y manda esas entradas', async () => {
    await render();
    const [selected, all] = buttons();
    expect(selected.disabled).toBeTrue();
    const box = el().querySelector<HTMLInputElement>('#ticket-t2')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(selected.textContent).toContain('Reembolsar 1');
    expect(all.textContent).toContain('180,00');

    notifications.promptText.and.resolveTo('No puede venir');
    selected.click();
    await fixture.whenStable();
    expect(notifications.promptText).toHaveBeenCalledWith(jasmine.objectContaining({ minLength: 3, danger: true, confirmText: jasmine.stringContaining('90,00') }));
    expect(service.refund).toHaveBeenCalledWith('o1', { ticketIds: ['t2'], reason: 'No puede venir' });
    expect(notifications.success).toHaveBeenCalled();
    expect(service.detail).toHaveBeenCalledTimes(2);
  });

  it('reembolsar todo va sin ticketIds; si cancela el diálogo, no se manda nada', async () => {
    await render();
    notifications.promptText.and.resolveTo(null);
    buttons()[1].click();
    await fixture.whenStable();
    expect(service.refund).not.toHaveBeenCalled();

    notifications.promptText.and.resolveTo('Se cancela la salida');
    buttons()[1].click();
    await fixture.whenStable();
    expect(service.refund).toHaveBeenCalledWith('o1', { reason: 'Se cancela la salida' });
  });

  it('un 409 TICKETS_NOT_REFUNDABLE sale traducido y recarga', async () => {
    await render();
    notifications.promptText.and.resolveTo('Motivo');
    service.refund.and.rejectWith(new ApiError({ status: 409, type: 'client', message: 'x', code: 'TICKETS_NOT_REFUNDABLE' }));
    buttons()[1].click();
    await fixture.whenStable();
    expect(errors.handle).toHaveBeenCalledWith(jasmine.any(ApiError), { conflictMessage: jasmine.stringContaining('ya no se puede reembolsar') });
    expect(service.detail).toHaveBeenCalledTimes(2);
  });

  it('sin entradas válidas o sin pagar, no hay botones y dice por qué', async () => {
    await render(saleDetail({ state: 'refunded', tickets: [ticket({ state: 'refunded' })] }));
    expect(buttons().length).toBe(0);
    expect(el().querySelector('.refund')?.textContent).toContain('ya está reembolsado');
    expect(el().querySelector('#ticket-t1')).toBeNull();
  });

  it('describeEvent: reembolso con motivo y entradas, check-in con el método', () => {
    expect(describeEvent({ type: 'refund', at: '', amountCents: 9000, reason: 'Baja', ticketCodes: ['T1'] })).toEqual(
      jasmine.objectContaining({ title: jasmine.stringContaining('90,00'), detail: '«Baja» · T1', tone: 'danger' }),
    );
    expect(describeEvent({ type: 'check_in', at: '', holder: 'Marta', ticketCode: 'T1', method: 'manual' }).detail).toBe('T1 · con el código');
  });
});
