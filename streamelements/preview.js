(async () => {
  'use strict';
  if (window.LEAGUE_OVERLAY_ONLY) document.body.classList.add('overlay-only');
  const response = await fetch('/fields.json');
  const fields = await response.json();
  const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
  values.bridgeUrl = location.origin;
  const params = new URLSearchParams(location.search);
  if (params.has('account')) values.accountName = params.get('account');
  if (params.has('region')) values.region = params.get('region');
  if (params.has('background')) values.backgroundColour = params.get('background');
  if (params.has('font')) values.font = params.get('font');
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
    values.riotApiKey = byId('preview-key').value;
    values.backgroundColour = byId('preview-colour').value;
    values.font = byId('preview-font').value;
    const query = new URLSearchParams({ account: values.accountName, region: values.region, background: values.backgroundColour, font: values.font });
    byId('overlay-link').href = `/overlay?${query}`;
    window.dispatchEvent(new CustomEvent('onWidgetLoad', { detail: { fieldData: values } }));
  }
  byId('preview-form').addEventListener('submit', event => { event.preventDefault(); apply(); });
  byId('preview-refresh').addEventListener('click', () => window.LeagueBlockWidget.refresh());
  byId('preview-new-block').addEventListener('click', () => {
    if (confirm('Start a new three-game block from now? This clears the current block.')) window.LeagueBlockWidget.startNewBlock();
  });
  apply();
})();
