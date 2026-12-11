import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export type CartStep = 'carrito' | 'asistentes' | 'pago';
export const CART_STEPS: readonly { id: CartStep; label: string }[] = [
  { id: 'carrito', label: 'Tu carrito' },
  { id: 'asistentes', label: 'Asistentes' },
  { id: 'pago', label: 'Pago' },
];

/**
 * Los tres pasos del carrito (UI): en cuál estás y a cuáles puedes volver. Cada paso es un enlace
 * a /carrito?paso=... (la URL manda). Con el pedido ya creado (locked), no se vuelve atrás: el
 * carrito ya está vacío y las plazas, apartadas.
 */
@Component({
  selector: 'app-checkout-steps',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkout-steps.component.html',
  styleUrl: './checkout-steps.component.css',
})
export class CheckoutStepsComponent {
  readonly current = input.required<CartStep>();
  /** El pedido ya existe: los pasos anteriores, cerrados */
  readonly locked = input(false);

  protected readonly steps = CART_STEPS;
  protected readonly index = computed(() => CART_STEPS.findIndex((step) => step.id === this.current()));
  protected readonly canGo = (position: number) => position < this.index() && !this.locked();
}
