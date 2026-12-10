import mongoose from "mongoose";

/*
 * Lo único que este servicio lee de colecciones que no son suyas: users, roles y revoked_tokens,
 * para comprobar la sesión igual que la API (usuario y rol activos, tokenVersion y jti no revocado).
 * Un pago es una operación sensible: no basta con la firma del token.
 *
 * Solo lectura y con autoIndex apagado, como hace auth: los índices y los datos son de la API
 * (users, roles) y de auth (revoked_tokens). Solo se declaran los campos que se leen. Estos son los
 * únicos modelos de fuera que se pueden importar (lo vigila un test).
 *
 * Los nombres de modelo llevan el prefijo Session para no chocar con los modelos propios del
 * servicio; el de la colección es el de siempre.
 */
const readOnly = { autoIndex: false, autoCreate: false, strict: true, versionKey: false };

const userSchema = new mongoose.Schema(
  {
    name: String,
    email: String,
    roleId: { type: mongoose.Schema.Types.ObjectId, ref: "SessionRole" },
    isActive: Boolean,
    tokenVersion: { type: Number, select: false },
    deletedAt: Date,
  },
  { ...readOnly, collection: "users" }
);
userSchema.virtual("role", { ref: "SessionRole", localField: "roleId", foreignField: "_id", justOne: true });

const roleSchema = new mongoose.Schema(
  { name: String, isActive: Boolean, deletedAt: Date },
  { ...readOnly, collection: "roles" }
);

const revokedTokenSchema = new mongoose.Schema({ jti: String }, { ...readOnly, collection: "revokedtokens" });

export const SessionUser = mongoose.model("SessionUser", userSchema);
export const SessionRole = mongoose.model("SessionRole", roleSchema);
export const SessionRevokedToken = mongoose.model("SessionRevokedToken", revokedTokenSchema);
