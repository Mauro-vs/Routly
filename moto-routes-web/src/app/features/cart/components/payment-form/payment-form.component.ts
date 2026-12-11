import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { Appearance, StripeElements, StripePaymentElement } from '@stripe/stripe-js';

import { StripeService } from '../../../../core/checkout/stripe.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { formatPrice } from '../../../../shared/utils/shop-format';

// Un color del tema (tokens.css), ya resuelto: Stripe no entiende var(--...)
function token(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** El aspecto del Payment Element con los colores del tema de Routly (claro u oscuro) */
function appearanceFor(theme: 'light' | 'dark'): Appearance {
  return {
    theme: theme === 'dark' ? 'night' : 'stripe',
    variables: {
      colorPrimary: token('--color-primary', '#1f6f5c'),
      colorBackground: token('--color-surface', theme === 'dark' ? '#1c1f24' : '#ffffff'),
      colorText: token('--color-text', theme === 'dark' ? '#f2f2f2' : '#1b1b1b'),
      colorDanger: token('--color-danger', '#c0392b'),
      fontFamily: token('--font-sans', 'system-ui, sans-serif'),
      borderRadius: token('--radius-md', '4px'),
    },
  };
}

/**
 * El formulario de pago (UI): el Payment Element de Stripe y el botón "Pagar". La tarjeta la
 * escribe el rider en un iframe de Stripe: nunca pasa por Routly. Al pulsar, avisa con pay y los
 * Elements; quien paga es CheckoutStore. No conoce el store: solo StripeService, para montar el
 * formulario.
 *
 * Se monta después de pintar (afterNextRender), en el div #slot, y se desmonta al salir. Si cambia
 * el tema, cambia también su aspecto.
 */
@Component({
  selector: 'app-payment-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payment-form.component.html',
  styleUrl: './payment-form.component.css',
})
export class PaymentFormComponent {
  private readonly stripe = inject(StripeService);
  private readonly theme = inject(ThemeService);
  private readonly slot = viewChild.required<ElementRef<HTMLElement>>('slot');

  readonly clientSecret = input.required<string>();
  /** Euros, para el botón: "Pagar 240 €" */
  readonly amount = input.required<number>();
  /** Pagando: el botón, desactivado */
  readonly paying = input(false);
  readonly pay = output<StripeElements>();

  protected readonly ready = signal(false);
  protected readonly loadError = signal(false);
  protected readonly price = formatPrice;

  private elements: StripeElements | null = null;
  private element: StripePaymentElement | null = null;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.mount());
    // El tema cambia: el formulario también
    effect(() => {
      const appearance = appearanceFor(this.theme.theme());
      untracked(() => this.elements?.update({ appearance }));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.element?.destroy();
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.elements && this.ready() && !this.paying()) this.pay.emit(this.elements);
  }

  private async mount(): Promise<void> {
    try {
      const elements = await this.stripe.elements(this.clientSecret(), appearanceFor(this.theme.theme()));
      if (this.destroyed) return;
      this.elements = elements;
      this.element = elements.create('payment', { layout: 'tabs' });
      this.element.on('ready', () => this.ready.set(true));
      this.element.mount(this.slot().nativeElement);
    } catch {
      this.loadError.set(true);
    }
  }
}
