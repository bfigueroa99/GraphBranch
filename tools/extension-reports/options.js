/* Las opciones de la extensión con informes de errores: un solo interruptor, apagado. Vale al momento (el fondo lo mira
   antes de cada envío). En Firefox 140 o posterior, prenderlo pide además el permiso de datos técnicos del navegador. */
(async function () {
  'use strict';
  document.documentElement.lang = chrome.i18n.getMessage('lang');
  for (const n of document.querySelectorAll('[data-msg]')) n.textContent = chrome.i18n.getMessage(n.dataset.msg);
  const DATA = { data_collection: ['technicalAndInteraction'] };
  const box = document.getElementById('reports');
  const collected = (await chrome.permissions.getAll()).data_collection; // solo Firefox lo trae
  const granted = !Array.isArray(collected) || collected.includes('technicalAndInteraction');
  box.checked = granted && (await chrome.storage.local.get('reports')).reports === true;
  box.addEventListener('change', async () => {
    // el permiso se pide en el mismo gesto: después de otra espera, Firefox ya no lo deja
    if (box.checked && Array.isArray(collected) && !(await chrome.permissions.request(DATA).catch(() => false))) box.checked = false;
    await chrome.storage.local.set({ reports: box.checked });
  });
})();
