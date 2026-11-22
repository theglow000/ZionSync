import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";

// One single-node replica set per call (transactions need a replica set).
export async function startMemoryMongo() {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const client = new MongoClient(replSet.getUri());
  await client.connect();
  const db = client.db("church");
  return {
    client,
    db,
    async stop() {
      await client.close();
      await replSet.stop();
    },
  };
}
