// Run fn inside a transaction; the session is always ended.
export async function withTransaction(client, fn) {
  const session = client.startSession();
  try {
    return await session.withTransaction(() => fn(session));
  } finally {
    await session.endSession();
  }
}
