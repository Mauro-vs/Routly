import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiError } from '../../../../core/models/api-error.model';
import {
  DOCUMENT_TYPES,
  ORDER_STATES,
  PAYMENT_STATES,
  SaleDetail,
  SaleTicket,
  TICKET_STATES,
  TimelineEvent,
  TimelineEventType,
  centsToEuros,
} from '../../../../core/models/sale.model';
import { ErrorHandlerService } from '../../../../core/services/error-handler.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { ErrorStateComponent } from '../../../../shared/components/error-state/error-state.component';
import { FieldItem, FieldListComponent } from '../../../../shared/components/field-list/field-list.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { IconName } from '../../../../shared/components/icon/icons.generated';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { formatDate, formatDateTime, formatMoney } from '../../../../shared/utils/format';
import { SalesService } from '../../services/sales.service';

const euros = (cents: number) => formatMoney(centsToEuros(cents));

/** Lo que dice cada paso de la línea de tiempo */
export function describeEvent(event: TimelineEvent): { title: string; detail: string | null; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' } {
  switch (event.type) {
    case 'created':
      return { title: 'Pedido creado', detail: event.amountCents !== undefined ? `Total ${euros(event.amountCents)}` : null, tone: 'neutral' };
    case 'payment_failed':
      return { title: 'Pago rechazado', detail: event.detail ?? null, tone: 'warning' };
    case 'paid':
      return { title: 'Pagado', detail: event.amountCents !== undefined ? euros(event.amountCents) : null, tone: 'success' };
    case 'expired':
      return { title: 'Caducado sin pagar', detail: 'Las plazas volvieron a la salida.', tone: 'neutral' };
    case 'cancelled':
      return { title: 'Cancelado por el comprador', detail: 'Las plazas volvieron a la salida.', tone: 'neutral' };
    case 'refund': {
      const tickets = event.ticketCodes?.length ? ` · ${event.ticketCodes.join(', ')}` : '';
      const reason = event.reason ? `«${event.reason}»` : 'Sin motivo';
      return { title: `Reembolso de ${euros(event.amountCents ?? 0)}${event.automatic ? ' (automático)' : ''}`, detail: `${reason}${tickets}`, tone: 'danger' };
    }
    case 'check_in':
      return { title: `${event.holder ?? 'Un asistente'} ha entrado`, detail: `${event.ticketCode ?? ''}${event.method === 'manual' ? ' · con el código' : event.method === 'qr' ? ' · con el QR' : ''}`, tone: 'info' };
    case 'no_show':
      return { title: `${event.holder ?? 'Un asistente'} no vino`, detail: event.ticketCode ?? null, tone: 'neutral' };
  }
}

/** El icono de cada paso. El color lo pone su `tone` */
const EVENT_ICONS: Record<TimelineEventType, IconName> = {
  created: 'shopping-cart',
  payment_failed: 'warning',
  paid: 'credit-card',
  expired: 'clock',
  cancelled: 'x-circle',
  refund: 'arrow-counter-clockwise',
  check_in: 'check-circle',
  no_show: 'user-minus',
};

/** Por qué no se puede reembolsar, traducido */
const REFUND_CONFLICTS: Record<string, string> = {
  ORDER_NOT_PAID: 'Solo se puede reembolsar un pedido pagado.',
  TICKETS_NOT_REFUNDABLE: 'Alguna de esas entradas ya no se puede reembolsar: ya ha entrado, ya se devolvió o no es de este pedido.',
};

/**
 * Una venta: lo que se compró, las entradas con su titular y su check-in, la línea de tiempo y,
 * a la derecha, los importes y el reembolso. Se reembolsa todo lo que queda o las entradas
 * marcadas; siempre con confirmación y un motivo, que queda en la línea de tiempo. Solo las
 * entradas válidas (sin usar) se pueden devolver.
 */
@Component({
  selector: 'app-sale-detail',
  imports: [RouterLink, ErrorStateComponent, FieldListComponent, IconComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sale-detail.component.html',
  styleUrls: ['./sale-detail.component.css', './sale-timeline.css'],
})
export class SaleDetailComponent implements OnInit {
  /** El :id de la ruta (withComponentInputBinding) */
  readonly id = input.required<string>();

  private readonly service = inject(SalesService);
  private readonly errors = inject(ErrorHandlerService);
  private readonly notifications = inject(NotificationService);

  protected readonly sale = signal<SaleDetail | null>(null);
  protected readonly loadError = signal<ApiError | null>(null);
  protected readonly busy = signal(false);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());

  protected readonly orderStates = ORDER_STATES;
  protected readonly paymentStates = PAYMENT_STATES;
  protected readonly ticketStates = TICKET_STATES;
  protected readonly euros = euros;
  protected readonly dateTime = formatDateTime;
  protected readonly date = formatDate;
  protected readonly describe = describeEvent;
  protected readonly icons = EVENT_ICONS;

  /** Las que se pueden devolver: válidas, de un pedido cobrado */
  protected readonly refundable = computed(() => {
    const sale = this.sale();
    if (!sale || sale.state !== 'paid') return [];
    return sale.tickets.filter((ticket) => ticket.state === 'valid');
  });

  protected readonly selectedTickets = computed(() => this.refundable().filter((ticket) => this.selected().has(ticket._id)));
  protected readonly selectedCents = computed(() => this.selectedTickets().reduce((sum, ticket) => sum + ticket.priceCents, 0));
  protected readonly refundableCents = computed(() => this.refundable().reduce((sum, ticket) => sum + ticket.priceCents, 0));

  protected readonly amounts = computed<FieldItem[]>(() => {
    const sale = this.sale();
    if (!sale) return [];
    const charged = sale.state === 'paid' || sale.state === 'refunded';
    return [
      { label: 'Total', value: euros(sale.totalCents) },
      { label: 'Reembolsado', value: euros(sale.refundedCents) },
      { label: 'Neto', value: charged ? euros(sale.totalCents - sale.refundedCents) : euros(0) },
      { label: 'Pago', value: sale.payment ? this.paymentStates[sale.payment.state] : 'Sin pago' },
      ...(sale.paidAt ? [{ label: 'Pagado', value: formatDateTime(sale.paidAt) }] : []),
    ];
  });

  protected readonly buyer = computed<FieldItem[]>(() => {
    const sale = this.sale();
    if (!sale) return [];
    return [
      { label: 'Nombre', value: sale.buyer.name },
      { label: 'Correo', value: sale.buyer.email },
      { label: 'Creado', value: formatDateTime(sale.createdAt) },
      ...(sale.state === 'pending' ? [{ label: 'Caduca', value: formatDateTime(sale.expiresAt) }] : []),
    ];
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadError.set(null);
    try {
      this.sale.set(await this.service.detail(this.id()));
      this.selected.set(new Set());
    } catch (error) {
      this.loadError.set(this.errors.handle(error, { pageLoad: true, notFoundMessage: 'Ese pedido no existe.', notFoundRedirect: '/sales' }));
    }
  }

  protected toggle(ticket: SaleTicket, checked: boolean): void {
    this.selected.update((current) => {
      const next = new Set(current);
      if (checked) next.add(ticket._id);
      else next.delete(ticket._id);
      return next;
    });
  }

  protected document(ticket: SaleTicket): string {
    const holder = ticket.holder;
    if (!holder?.documentType) return 'Sin documento';
    return `${DOCUMENT_TYPES[holder.documentType]} •••• ${holder.documentLast4 ?? ''}`.trim();
  }

  /** Reembolsa las marcadas o, sin `onlySelected`, todo lo que queda */
  protected async refund(onlySelected: boolean): Promise<void> {
    const sale = this.sale();
    const tickets = onlySelected ? this.selectedTickets() : this.refundable();
    if (!sale || !tickets.length || this.busy()) return;
    const amount = euros(tickets.reduce((sum, ticket) => sum + ticket.priceCents, 0));
    const count = tickets.length === 1 ? '1 entrada' : `${tickets.length} entradas`;
    const reason = await this.notifications.promptText({
      title: onlySelected ? `¿Reembolsar ${count}?` : '¿Reembolsar todo lo que queda?',
      text: `Se devuelven ${amount} a ${sale.buyer.name} por Stripe (${count}) y las plazas vuelven a la salida. No se puede deshacer.`,
      inputLabel: 'Motivo (queda en la línea de tiempo)',
      placeholder: 'Por ejemplo: se cancela la salida por el tiempo',
      minLength: 3,
      maxLength: 200,
      confirmText: `Reembolsar ${amount}`,
      danger: true,
    });
    if (reason === null) return;

    this.busy.set(true);
    try {
      // Todo lo que queda va sin ticketIds: el servicio devuelve todas las que sigan válidas
      await this.service.refund(sale._id, onlySelected ? { ticketIds: tickets.map((ticket) => ticket._id), reason } : { reason });
      void this.notifications.success(`Reembolsado: ${amount}.`);
      await this.load();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      this.errors.handle(error, { conflictMessage: (code && REFUND_CONFLICTS[code]) || undefined });
      await this.load();
    } finally {
      this.busy.set(false);
    }
  }
}
