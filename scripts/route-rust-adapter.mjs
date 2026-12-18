// Keep the original synchronous operation and caller execution order.
export function createNativeRoutePath(run) {
  return function routePath(route, curve, startTrim, endTrim, startReach, endReach) {
    const mode = curve === 'linear' ? 1 : curve === 'step' ? 2 : curve === 'stepBefore' ? 3 : curve === 'stepAfter' ? 4 : 0;
    return run(route, mode, startTrim, endTrim, startReach, endReach);
  };
}
export function createWasmRoutePath(run) {
  return function routePath(route, curve, startTrim, endTrim, startReach, endReach) {
    // Unknown curves mean smooth; avoid transporting opaque UTF-16 names.
    const mode = curve === 'linear' || curve === 'step' || curve === 'stepBefore' || curve === 'stepAfter' ? curve : undefined;
    return JSON.parse(run(JSON.stringify({ route, curve: mode, startTrim, endTrim, startReach, endReach })));
  };
}
