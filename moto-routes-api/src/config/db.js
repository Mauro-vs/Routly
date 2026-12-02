import mongoose from "mongoose";

// Lo que se enseña si MongoDB no es un replica set: el carrito hace sus cambios en transacciones,
// y MongoDB solo las tiene en un replica set (aunque sea de un solo nodo)
export const REPLICA_SET_HELP =
  "MongoDB no es un replica set: el carrito necesita transacciones. Arráncalo con replSetName: rs0 " +
  "e inícialo una vez con rs.initiate() (lo explica la Puesta en marcha del README principal)";

/**
 * Comprueba que el servidor al que se ha conectado es parte de un replica set (hello trae su
 * setName). Si no, lanza REPLICA_SET_HELP. La usan server.js (por connectDB) y los tests.
 */
export async function assertReplicaSet(connection = mongoose.connection) {
  const hello = await connection.db.admin().command({ hello: 1 });
  if (!hello.setName) throw new Error(REPLICA_SET_HELP);
}

export const connectDB = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined in environment variables");
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  } catch (error) {
    // Con ?replicaSet=rs0 contra un MongoDB que no lo es, el driver no encuentra el replica set y
    // solo dice que se le ha acabado el tiempo: se añade el motivo más probable
    throw new Error(`${error.message}. Si MongoDB está en marcha: ${REPLICA_SET_HELP}`);
  }
  try {
    await assertReplicaSet();
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
  console.log("Connected to MongoDB");
};
