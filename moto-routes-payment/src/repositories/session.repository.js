import mongoose from "mongoose";
import { SessionRevokedToken, SessionRole, SessionUser } from "../models/session.models.js";

/**
 * Lo que authenticate necesita saber del usuario del token, leído de users, roles y revoked_tokens
 * (solo lectura). Los tests de la fase 1 usan uno en memoria con la misma forma
 * (testing/memorySessions.js).
 */
export const sessionRepository = {
  /** { id, name, email, isActive, tokenVersion, role: { name, isActive } } o null. */
  async findUser(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    const user = await SessionUser.findOne({ _id: id, deletedAt: null }).select("+tokenVersion").lean();
    if (!user) return null;
    const role = await SessionRole.findOne({ _id: user.roleId, deletedAt: null }).lean();
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      isActive: user.isActive === true,
      tokenVersion: user.tokenVersion ?? 0,
      role: role ? { name: role.name, isActive: role.isActive === true } : null,
    };
  },

  async isRevoked(jti) {
    return Boolean(await SessionRevokedToken.exists({ jti }));
  },
};
