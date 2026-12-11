import mongoose from "mongoose";

/*
 * Un documento no se repite en una misma salida (409 DUPLICATE_HOLDER). Para que dos compras a la vez
 * con el mismo DNI no pasen las dos, cada titular con documento "reserva" su clave aquí, en la misma
 * transacción que crea o cambia la entrada:
 *
 *   _id = "<departureId>:<documentHash>"   ticketId = la entrada que lo usa
 *
 * Dos transacciones con la misma clave chocan (WriteConflict) y el driver repite la segunda, que ya ve
 * la de la primera. Si la entrada a la que apunta ya no ocupa plaza (caducó, se canceló, se
 * reembolsó o cambió de titular), la clave se puede volver a usar: no hace falta borrarla en cada
 * cambio de estado. El borrado RGPD de la salida (30 días después) las borra.
 */
const holderLockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    departureId: { type: mongoose.Schema.Types.ObjectId, required: true },
    ticketId: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, collection: "holder_locks", versionKey: false }
);

holderLockSchema.index({ departureId: 1 });

export const HolderLock = mongoose.model("HolderLock", holderLockSchema);
