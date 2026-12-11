import { myDataService } from "../services/myData.service.js";
import { presentOwnUser } from "../services/profile.rules.js";
import { userService } from "../services/user.service.js";

// El perfil es del usuario: todo pasa por userService, nunca por profileService.
// "me" sale siempre de req.user (el token), nunca del body ni de la URL. Las respuestas llevan el
// perfil presentado (del documento, solo el tipo y los 4 últimos) y su completitud (completeness).
export const profileController = {
  async getMe(req, res) {
    res.json(presentOwnUser(await userService.getById(req.user.id)));
  },

  async updateMe(req, res) {
    res.json(presentOwnUser(await userService.update(req.user.id, req.body, req.user)));
  },

  async getByUserId(req, res) {
    res.json(presentOwnUser(await userService.getById(req.params.userId)));
  },

  async updateByUserId(req, res) {
    res.json(presentOwnUser(await userService.update(req.params.userId, req.body, req.user)));
  },

  // Descargar mis datos: un JSON como archivo, que no se guarda en ninguna caché
  async exportMe(req, res) {
    const data = await myDataService.export(req.user.id);
    const day = data.exportedAt.slice(0, 10);
    res.set("Cache-Control", "no-store");
    res.attachment(`routly-mis-datos-${day}.json`);
    res.type("application/json").send(JSON.stringify(data, null, 2));
  },
};
