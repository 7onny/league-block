(async () => {
  'use strict';
  if (window.LEAGUE_OVERLAY_ONLY) document.body.classList.add('overlay-only');
  const response = await fetch('/fields.json');
  const fields = await response.json();
  const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
  values.bridgeUrl = location.origin;
  let savedSettings = {};
  try {
    const saved = await fetch('/api/settings', { cache: 'no-store' });
    if (saved.ok) savedSettings = await saved.json();
  } catch { /* Defaults remain available if settings cannot be loaded. */ }
  Object.assign(values, savedSettings);
  const params = new URLSearchParams(location.search);
  if (!Object.keys(savedSettings).length || !window.LEAGUE_OVERLAY_ONLY) {
    if (params.has('account')) values.accountName = params.get('account');
    if (params.has('region')) values.region = params.get('region');
    if (params.has('background')) values.backgroundColour = params.get('background');
    if (params.has('font')) values.font = params.get('font');
  }
  const byId = id => document.getElementById(id);
  byId('preview-account').value = values.accountName;
  byId('preview-colour').value = values.backgroundColour;
  byId('preview-font').value = values.font;
  for (const [value, label] of Object.entries(fields.region.options)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    byId('preview-region').append(option);
  }
  byId('preview-region').value = values.region;
  function apply() {
    values.accountName = byId('preview-account').value;
    values.region = byId('preview-region').value;
    values.riotApiKey = ''; // The bridge owns the key; never copy it into overlay settings.
    values.backgroundColour = byId('preview-colour').value;
    values.font = byId('preview-font').value;
    byId('overlay-link').href = '/overlay';
    window.dispatchEvent(new CustomEvent('onWidgetLoad', { detail: { fieldData: values } }));
  }
  byId('preview-form').addEventListener('submit', async event => {
    event.preventDefault();
    const settings = { accountName: byId('preview-account').value, region: byId('preview-region').value, backgroundColour: byId('preview-colour').value, font: byId('preview-font').value, riotApiKey: byId('preview-key').value };
    try {
      const result = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
      if (!result.ok) throw new Error('Save failed');
      byId('preview-key').value = '';
      apply();
      byId('preview-save-status').textContent = 'Saved · OBS updates within a few seconds.';
    } catch {
      byId('preview-save-status').textContent = 'Could not save settings. Restart the bridge and try again.';
    }
  });
  byId('preview-refresh').addEventListener('click', () => window.LeagueBlockWidget.refresh());
  byId('preview-new-block').addEventListener('click', () => {
    if (confirm('Start a new three-game block from now? This clears the current block.')) window.LeagueBlockWidget.startNewBlock();
  });
  apply();
  if (window.LEAGUE_OVERLAY_ONLY) {
    let polling = false;
    let lastSettings = JSON.stringify(savedSettings);
    setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await fetch('/api/settings', { cache: 'no-store', signal: AbortSignal.timeout(2500) });
        if (!response.ok) return;
        const settings = await response.json();
        const signature = JSON.stringify(settings);
        if (!Object.keys(settings).length || signature === lastSettings) return;
        lastSettings = signature;
        byId('preview-account').value = settings.accountName;
        byId('preview-region').value = settings.region;
        byId('preview-colour').value = settings.backgroundColour;
        byId('preview-font').value = settings.font;
        apply();
      } catch { /* Keep the current account during a bridge outage. */ }
      finally { polling = false; }
    }, 3000);
  }
})();
