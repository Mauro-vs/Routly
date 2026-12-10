import mongoose from "mongoose";

// El mismo aviso que la API: el pedido, sus líneas, su pago y sus entradas se guardan en una
// transacción, y MongoDB solo las tiene en un replica set (aunque sea de un solo nodo)
export const REPLICA_SET_HELP =
  "MongoDB no es un replica set: los pedidos necesitan transacciones. Arráncalo con replSetName: rs0 " +
  "e inícialo una vez con rs.initiate() (lo explica la Puesta en marcha del README principal)";

/** Comprueba que el servidor es parte de un replica set (hello trae su setName). Si no, lanza. */
export async function assertReplicaSet(connection = mongoose.connection) {
  const hello = await connection.db.admin().command({ hello: 1 });
  if (!hello.setName) throw new Error(REPLICA_SET_HELP);
}

/** Conecta con MongoDB y comprueba que es un replica set. Lanza un Error legible si no. */
export async function connectDB(uri) {
  try {
    // 5 s para encontrar MongoDB: si no está en marcha, mejor decirlo pronto que esperar 30
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  } catch (error) {
    throw new Error(`Cannot connect to MongoDB (${error.message}). Si está en marcha: ${REPLICA_SET_HELP}`);
  }
  try {
    await assertReplicaSet();
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}

/** Para /payments/ready: MongoDB conectado y respondiendo a un ping. */
export async function databaseIsUp(connection = mongoose.connection) {
  if (connection.readyState !== 1) return false;
  try {
    await connection.db.admin().command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
