import { CheckoutRequest } from "../models/checkoutRequest.model.js";

// Las Idempotency-Key del checkout (models/checkoutRequest.model.js)
export const checkoutRequestRepository = {
  find(userId, key) {
    return CheckoutRequest.findOne({ userId, key }).lean();
  },

  /**
   * La guarda con su orderId nuevo, o devuelve la que ya había: con dos peticiones a la vez con la
   * misma clave, el índice único deja entrar a una y la otra recibe la misma (mismo orderId).
   * Devuelve { request, created }.
   */
  async findOrCreate({ userId, key, requestHash, orderId, expiresAt }) {
    let before;
    try {
      before = await CheckoutRequest.findOneAndUpdate(
        { userId, key },
        { $setOnInsert: { userId, key, requestHash, orderId, expiresAt, state: "in_progress" } },
        { upsert: true, returnDocument: "before" }
      ).lean();
    } catch (error) {
      // Dos upserts a la vez: el índice único deja entrar a uno, el otro lee el que ha quedado
      if (error?.code !== 11000) throw error;
      return { request: await this.find(userId, key), created: false };
    }
    if (before) return { request: before, created: false };
    return { request: await this.find(userId, key), created: true };
  },

  complete(userId, key, response, { session }) {
    return CheckoutRequest.updateOne({ userId, key, state: "in_progress" }, { state: "completed", response }, { session });
  },

  // La reserva falló sin crear nada (409 de la API, o se compensó): la clave queda libre
  remove(userId, key) {
    return CheckoutRequest.deleteOne({ userId, key, state: "in_progress" });
  },
};
