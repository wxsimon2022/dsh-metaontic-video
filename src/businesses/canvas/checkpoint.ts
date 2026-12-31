export function checkpointWarning(ctx, kind: 'image' | 'video' | 'export' | 'submission') {
  // Never pass provider responses, task URLs or local paths to the logger.
  return () => {
    try { ctx?.logger?.warn?.('metaontic-video: canvas persistence failed (' + kind + ')'); }
    catch { /* Logging must not reject an already detached worker. */ }
  };
}
