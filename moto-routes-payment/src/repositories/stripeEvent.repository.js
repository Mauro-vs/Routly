import { STRIPE_EVENT_TTL_MS, StripeEvent } from "../models/stripeEvent.model.js";

// Solo consultas: las reglas están en payment.service.js (handleWebhookEvent)
export const stripeEventRepository = {
  exists(eventId) {
    return StripeEvent.exists({ eventId });
  },

  // Lo marca como tratado. Si ya lo estaba (el mismo evento dos veces a la vez), choca con el
  // índice único (11000)
  async record(event, { session, now = new Date() } = {}) {
    await StripeEvent.create(
      [
        {
          eventId: event.id,
          type: event.type,
          paymentIntentId: event.data?.object?.id,
          processedAt: now,
          expiresAt: new Date(now.getTime() + STRIPE_EVENT_TTL_MS),
        },
      ],
      { session }
    );
  },
};
