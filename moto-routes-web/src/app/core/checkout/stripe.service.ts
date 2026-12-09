import { Injectable } from '@angular/core';
import type { Appearance, Stripe, StripeElements } from '@stripe/stripe-js';
import { loadStripe } from '@stripe/stripe-js/pure';

import { environment } from '../../../environments/environment';

/** Lo que responde Stripe al pagar: sin error, el cobro ha ido bien o está en marcha */
export interface StripePayResult {
  error?: { message?: string; type?: string };
}

/**
 * Stripe.js en la web, envuelto. Con la clave PUBLICABLE (environment.stripePublishableKey): solo
 * sirve para pintar el formulario de pago y mandar la tarjeta a Stripe; la tarjeta nunca pasa por
 * Routly. Se importa de '@stripe/stripe-js/pure': el script de Stripe se descarga la primera vez
 * que se necesita (al abrir /reserva), no al cargar la web.
 *
 * Los specs lo sustituyen por uno falso (testing/fake-stripe.ts): nunca cargan el script.
 */
@Injectable({ providedIn: 'root' })
export class StripeService {
  // Una sola carga para toda la web (la promesa se guarda)
  private stripe: Promise<Stripe | null> | null = null;

  load(): Promise<Stripe | null> {
    this.stripe ??= loadStripe(environment.stripePublishableKey);
    return this.stripe;
  }

  /** Los Elements de un pago (el Payment Element se monta con elements.create('payment')) */
  async elements(clientSecret: string, appearance?: Appearance): Promise<StripeElements> {
    const stripe = await this.requireStripe();
    return stripe.elements({ clientSecret, appearance, locale: 'es' });
  }

  /**
   * Paga con lo que hay en el formulario. redirect 'if_required': solo sale de la web si el método
   * lo exige (3D Secure de algunos bancos); entonces vuelve a returnUrl con ?payment_intent=...
   */
  async confirmPayment(elements: StripeElements, returnUrl: string): Promise<StripePayResult> {
    const stripe = await this.requireStripe();
    return stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: returnUrl } });
  }

  private async requireStripe(): Promise<Stripe> {
    const stripe = await this.load();
    if (!stripe) throw new Error('Stripe no se ha podido cargar');
    return stripe;
  }
}
