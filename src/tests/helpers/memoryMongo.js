import { MongoMemoryReplSet } from "mongodb-memory-server";
import os from "node:os";
import { MongoClient } from "mongodb";

// Every file using this starts its own mongod, and jest runs files in
// parallel, so a test can wait on a busy machine well past jest's default 5 s.
// Importing this helper raises that file's per-test limit to 30 s.
if (typeof jest !== "undefined") jest.setTimeout(30000);

// One single-node replica set per call (transactions need a replica set).
export async function startMemoryMongo() {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  // Driver 7 loads its `os` helper with a dynamic import(), which jest 29
  // cannot run (it silently leaves the handshake without client details and
  // the server refuses it). Hand the module over directly instead.
  const client = new MongoClient(replSet.getUri(), {
    runtimeAdapters: { os },
  });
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
