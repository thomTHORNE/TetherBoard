// Boot only. The stylesheet is imported first; the build puts it back in
// <head> where v1's <style> was (see vite.config.ts).
import './styles/app.css';
// v1's script, moved as-is. v1 ran it as a classic <script>, the last element
// of <body>, while document.readyState was still 'loading'. As a module it is
// deferred and runs at 'interactive', just before DOMContentLoaded. Every
// element v1 queries already exists in both cases, and v1 never reads readyState,
// document.currentScript or DOMContentLoaded, so nothing it does changes.
// It now runs in strict mode; it creates no implicit globals.
import './legacy/app.js';
