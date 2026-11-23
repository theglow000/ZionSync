/**
 * Sends the pastor's order of worship. Returns
 * { status: "saved", unplaced } or, when the server refuses a save from a
 * page loaded before the stored order changed, { status: "reload", message }.
 * Any other failure throws.
 */
export async function postOrderOfWorship(fetchFn, url, date, serviceData) {
  const response = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      date,
      content: serviceData.content,
      type: serviceData.type,
      setting: serviceData.setting,
      elements: serviceData.elements,
      loadedLineIds: serviceData.loadedLineIds,
    }),
  });
  if (response.status === 409) {
    const body = await response.json().catch(() => ({}));
    if (body?.reload) return { status: "reload", message: body.error || "" };
  }
  if (!response.ok) throw new Error("Failed to save service details");
  const result = await response.json().catch(() => ({}));
  return { status: "saved", unplaced: result?.unplaced || [] };
}
