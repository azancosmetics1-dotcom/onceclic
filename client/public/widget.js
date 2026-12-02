(function() {
  var script = document.currentScript || document.querySelector('script[data-org]') || document.querySelector('script[src*="widget.js"]');
  var cfg = window.ONCECLIC_CONFIG || {};
  var orgSlug = cfg.orgSlug || (script && script.getAttribute('data-org'));
  if (!orgSlug) return;

  var origin = script && script.src ? (new URL(script.src)).origin : window.location.origin;
  var scriptHost = script && script.src ? (new URL(script.src)).hostname : window.location.hostname;
  var apiOrigin = cfg.apiUrl || cfg.apiBase || (
    scriptHost === 'onceclic.com' || scriptHost.endsWith('.onceclic.com') || scriptHost.endsWith('.netlify.app')
      ? 'https://api.onceclic.com'
      : origin
  );

  var chatUrl = origin + "/chat/" + encodeURIComponent(orgSlug) + "?embed=true";
  var configUrl = apiOrigin + "/api/public/widget-config/" + encodeURIComponent(orgSlug);

  var container = document.createElement('div');
  container.id = 'onceclic-widget-container';
  container.innerHTML = [
    '<div id="onceclic-chat-modal" style="display:none;position:fixed;bottom:90px;right:24px;width:380px;height:600px;max-width:calc(100vw - 32px);max-height:calc(100vh - 120px);box-shadow:0 20px 40px rgba(0,0,0,0.35);border-radius:16px;overflow:hidden;z-index:999999;border:1px solid rgba(255,255,255,0.12);background:#0f172a;transition:all 0.25s ease;">',
    '  <iframe src="' + chatUrl + '" style="width:100%;height:100%;border:none;" allow="microphone"></iframe>',
    '</div>',
    '<button id="onceclic-launcher-btn" aria-label="Open chat widget" style="position:fixed;bottom:24px;right:24px;min-width:60px;height:60px;padding:0;border-radius:50%;background:linear-gradient(135deg,#059669,#10b981);color:#ffffff;border:none;box-shadow:0 8px 24px rgba(16,185,129,0.35);cursor:pointer;z-index:999999;display:flex;align-items:center;justify-content:center;gap:8px;transition:transform 0.2s ease,background 0.2s ease;">',
    '  <span id="onceclic-launcher-icon" style="display:flex;align-items:center;justify-content:center;">',
    '    <svg id="onceclic-icon-chat" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
    '  </span>',
    '  <span id="onceclic-launcher-label" style="display:none;font-family:system-ui,-apple-system,sans-serif;font-size:13px;font-weight:700;padding-right:4px;"></span>',
    '  <svg id="onceclic-icon-close" style="display:none;" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    '</button>'
  ].join('');

  document.body.appendChild(container);

  var modal = document.getElementById('onceclic-chat-modal');
  var btn = document.getElementById('onceclic-launcher-btn');
  var iconWrap = document.getElementById('onceclic-launcher-icon');
  var labelEl = document.getElementById('onceclic-launcher-label');
  var iconClose = document.getElementById('onceclic-icon-close');
  var isOpen = false;

  function applyTheme(payload) {
    if (!payload) return;
    if (payload.websiteChatEnabled === false) {
      container.style.display = 'none';
      return;
    }
    var ws = payload.widgetSettings;
    if (!ws) return;
    var isLeft = ws.position === 'bottom-left';
    modal.style.left = isLeft ? '24px' : 'auto';
    modal.style.right = isLeft ? 'auto' : '24px';
    btn.style.left = isLeft ? '24px' : 'auto';
    btn.style.right = isLeft ? 'auto' : '24px';
    if (ws.backgroundColor) modal.style.background = ws.backgroundColor;
    if (ws.accentColor) modal.style.borderColor = ws.accentColor;

    var btnBg = ws.buttonColor || ws.primaryColor || '#10b981';
    var secBg = ws.secondaryColor || btnBg;
    btn.style.background = 'linear-gradient(135deg,' + secBg + ',' + btnBg + ')';
    btn.style.color = ws.textColor || '#ffffff';
    if (ws.widgetTitle) btn.setAttribute('title', ws.widgetTitle);

    if (ws.launcherShape === 'pill') {
      btn.style.borderRadius = '9999px';
      btn.style.padding = '0 18px';
      btn.style.height = '52px';
      if (ws.buttonLabel) {
        labelEl.textContent = ws.buttonLabel;
        labelEl.style.display = isOpen ? 'none' : 'inline';
      }
    } else if (ws.launcherShape === 'rounded') {
      btn.style.borderRadius = '16px';
    }

    if (ws.logoUrl) {
      var img = document.createElement('img');
      img.src = ws.logoUrl;
      img.alt = ws.widgetTitle || 'Logo';
      img.style.width = '30px';
      img.style.height = '30px';
      img.style.borderRadius = '50%';
      img.style.objectFit = 'cover';
      iconWrap.innerHTML = '';
      iconWrap.appendChild(img);
    }
  }

  if (typeof fetch === 'function') {
    fetch(configUrl).then(function(r) { return r.ok ? r.json() : null; }).then(function(json) {
      if (json && json.success && json.data) applyTheme(json.data);
    }).catch(function() {});
  }

  btn.addEventListener('click', function() {
    isOpen = !isOpen;
    if (isOpen) {
      modal.style.display = 'block';
      iconWrap.style.display = 'none';
      labelEl.style.display = 'none';
      iconClose.style.display = 'block';
    } else {
      modal.style.display = 'none';
      iconWrap.style.display = 'flex';
      if (labelEl.textContent) labelEl.style.display = 'inline';
      iconClose.style.display = 'none';
    }
  });
})();
