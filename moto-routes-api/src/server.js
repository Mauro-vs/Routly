import "dotenv/config";
import { createApp } from "./app.js";
import { loadAuthConfig } from "./config/auth.js";
import { loadCookieConfig } from "./config/cookies.js";
import { internalConfigFrom } from "./config/internal.js";
import { piiKey } from "./config/pii.js";
import { connectDB } from "./config/db.js";
import { Route } from "./models/route.model.js";
import { ratingService } from "./services/rating.service.js";
import { reservationService } from "./services/reservation.service.js";

// Sin una AUTH_JWKS_URL válida (la clave pública del servicio de auth), o con la cookie mal
// configurada, no se arranca: mejor fallar aquí que en la primera petición
loadAuthConfig();
loadCookieConfig();
let internal;
try {
  internal = internalConfigFrom();
  // Una PII_ENCRYPTION_KEY mal puesta para el arranque aquí, no al guardar el primer documento
  piiKey();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const PORT = process.env.PORT || 3000;
const app = createApp();

connectDB()
  // Las rutas de antes de existir difficultyLevel: una sola vez, luego no cambia nada
  .then(() => Route.syncDifficultyLevels())
  // Las notas de los documentos de antes de existir las opiniones: una sola vez, luego no hace nada
  .then(() => ratingService.fillMissing())
  .then(() => {
    // Cada minuto, la red de seguridad de las plazas de los pedidos de pagos: suelta las que no se
    // confirmaron ni soltaron a tiempo (expiresAt + RESERVATION_GRACE_MINUTES). El barrido de los
    // pedidos caducados es del servicio de pagos. unref: no retiene el proceso al cerrarlo. No va en
    // createApp: los tests lo lanzan cuando les toca
    setInterval(() => {
      reservationService
        .releaseStale()
        .then(({ released }) => released > 0 && console.log(`Released ${released} stale seat reservation(s)`))
        .catch((error) => console.error("Releasing stale reservations failed:", error.message));
    }, 60 * 1000).unref();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`  Tokens checked with ${loadAuthConfig().jwksUrl}`);
      console.log(
        internal.token
          ? `  Internal API for payments on /internal (grace ${internal.graceMinutes} min)`
          : "  INTERNAL_API_TOKEN not set: /internal is off (the payments service cannot hold seats)"
      );
      console.log(
        piiKey()
          ? "  Identity documents encrypted with PII_ENCRYPTION_KEY"
          : "  PII_ENCRYPTION_KEY not set: saving an identity document answers 503 PII_UNAVAILABLE"
      );
    });
  })
  .catch((err) => {
    console.error("Failed to connect to MongoDB:", err.message);
    process.exit(1);
  });
