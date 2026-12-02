import '@testing-library/jest-dom/vitest';

// jsdom tidak punya scrollIntoView
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// Beberapa versi Node/jsdom tidak menyediakan localStorage yang berfungsi di lingkungan uji -> sediakan versi memori.
function memoryStorage() {
  let d = {};
  return {
    getItem: (k) => (k in d ? d[k] : null),
    setItem: (k, v) => { d[k] = String(v); },
    removeItem: (k) => { delete d[k]; },
    clear: () => { d = {}; },
    key: (i) => Object.keys(d)[i] ?? null,
    get length() { return Object.keys(d).length; },
  };
}
for (const name of ['localStorage', 'sessionStorage']) {
  let ok = false;
  try { globalThis[name].setItem('__t', '1'); globalThis[name].removeItem('__t'); ok = true; } catch { /* tidak berfungsi */ }
  if (!ok) Object.defineProperty(globalThis, name, { value: memoryStorage(), configurable: true, writable: true });
}
