import { MongoClient } from "mongodb";

if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not defined in environment variables");
  throw new Error("Please add your Mongo URI to environment variables");
}

const uri = process.env.MONGODB_URI;

const options = {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 45000,
  retryWrites: true,
  w: "majority",
  wtimeoutMS: 30000,
  // Add monitorCommands for better debugging
  monitorCommands: true,
};

let client;
let clientPromise;

try {
  if (process.env.NODE_ENV === "development") {
    if (!globalThis._mongoClientPromise) {
      client = new MongoClient(uri, options);
      globalThis._mongoClientPromise = client.connect();
    }
    clientPromise = globalThis._mongoClientPromise;
  } else {
    client = new MongoClient(uri, options);
    clientPromise = client.connect();
  }
} catch (error) {
  console.error("MongoDB connection error:", error);
  throw error;
}

// Monitor the connection
if (client) {
  client.on("error", (error) => {
    console.error("MongoDB connection error:", error);
  });
}

export default clientPromise;
