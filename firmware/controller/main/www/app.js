/* Bramka Matter - logika panelu (bez zewnetrznych zaleznosci oprocz jsQR). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var busy = false, pairingNode = null, pairingAcceptedAt = 0;
  var knownDeviceUpdates = new Map();
  var latestStatus = null, deviceCache = [], rawLogs = "", logsPaused = false, statusPending = false;
  var suplaDirty = false, toastTimer;
  function toast(message) {
    var t = $("toast");
    t.textContent = message; t.hidden = false;
    if (t.classList) t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { if (t.classList) t.classList.remove("show"); t.hidden = true; }, 3200);
  }
  var panelToken = window.M2S_DEMO_TOKEN || "", authorized = false, keyTimer, keyDirty = false, authEpoch = 0;
  try { panelToken = panelToken || sessionStorage.getItem("m2s-panel-token") || ""; } catch (_) {}
  function lockPanel() {refreshDeviceList=false;Object.values(relayPending).forEach(function(p){p.cancelTimer();});relayPending={};busy=false;pairingNode=null;
    setMobileMenu(false,false);
    if(window.gatewayPanel)window.gatewayPanel.clear();
    ++discoveryEpoch;
    clearProposal();
    authorized = false; panelToken = ""; authEpoch++;
    $("panel-login-msg").textContent = window.M2S_DEMO_TOKEN ? "DEMO: hasło startowe to admin." : "Wpisz hasło panelu. Pierwsze wejście: admin.";
    try { sessionStorage.removeItem("m2s-panel-token"); } catch (_) {}
    $("panel-login").hidden = false;
    $("panel-token").type="password";
    $("panel-token-reveal").textContent="Pokaż";
    $("panel-token-reveal").setAttribute("aria-pressed","false");
    Array.prototype.forEach.call(document.body.children, function(el) { if (el.id !== "panel-login" && el.tagName !== "SCRIPT") el.inert = true; });
    $("supla-authkey").value = ""; $("wifi-pass").value = ""; $("code").value = ""; $("pair-pass").value = "";
    ["panel-password-new","panel-password-repeat","panel-setup-new","panel-setup-repeat"].forEach(function(id){$(id).value="";});
    $("panel-setup").hidden=true;
    deviceCache=[]; knownDeviceUpdates.clear(); $("devices").textContent="Zaloguj się, aby zobaczyć urządzenia.";
    latestStatus = null; rawLogs = ""; $("logs").textContent = "Zaloguj się, aby odczytać log.";
  }
  function request(url, options) {
    if (!panelToken) return Promise.reject(new Error("Zaloguj się do panelu."));
    var controller = new AbortController(), timer, requestEpoch = authEpoch;
    var timeout=(options && options.timeoutMs)||12000;if(options)delete options.timeoutMs;
    options = options || {}; options.signal = controller.signal;
    options.headers = Object.assign({}, options.headers || {}, {Authorization:"Bearer " + panelToken});
    var operation = window.fetch(url, options).then(function(r) {
      return r.text().then(function(text) {
        if (requestEpoch !== authEpoch) throw new Error("Sesja została zamknięta.");
        if (r.status === 401) { lockPanel(); throw new Error("Nieprawidłowe hasło lub token panelu."); }
        if (!r.ok) {
          var message = "HTTP " + r.status;
          try { message = JSON.parse(text).message || message; } catch (_) {}
          var rejection = new Error(message);
          rejection.responseReceived = true;
          throw rejection;
        }
        return {ok:true,status:r.status,text:function(){return Promise.resolve(text);},json:function(){return Promise.resolve().then(function(){return JSON.parse(text);});}};
      });
    });
    var deadline = new Promise(function(_,reject) { timer=setTimeout(function(){controller.abort();reject(new Error("Przekroczono czas odpowiedzi bramki."));},timeout); });
    return Promise.race([operation,deadline]).finally(function(){clearTimeout(timer);});
  }
  function download(name, contents, type) {
    var url = URL.createObjectURL(new Blob([contents], { type:type }));
    var a = document.createElement("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&"]/g, function (c) {
      return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c];
    });
  }
  function fmtUptime(sec) {
    sec = Math.floor(sec || 0);
    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600),
        m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (d) return d + " d " + h + " h";
    if (h) return h + " h " + m + " min";
    if (m) return m + " min " + s + " s";
    return s + " s";
  }
  function post(url, body, opts) {
    opts = opts || {};
    return request(url, {
      method: "POST",
      timeoutMs: opts.timeoutMs,
      headers: { "Content-Type": opts.contentType || "application/json" },
      body: opts.contentType === "text/plain" ? body : JSON.stringify(body || {}),
      cache: "no-store"
    }).then(function (r) { return r.json(); }).then(function(j) { if (!j || j.ok !== true) {
      var rejection = new Error(j && j.message || "Bramka odrzuciła polecenie.");
      rejection.responseReceived = true;
      throw rejection;
    }
    return j; });
  }

  /* ---- zakladki ---------------------------------------------------------- */
  // Mobile navigation is a left drawer; desktop keeps its permanent sidebar.
  var menuMedia = window.matchMedia ? window.matchMedia("(max-width:760px)") : {matches:false};
  var menuOpen = false;
  function setMobileMenu(open,returnFocus) {
    var wasOpen=menuOpen;
    menuOpen=!!open && menuMedia.matches;
    document.documentElement.dataset.navOpen=menuOpen?"true":"false";
    $("mobile-menu-toggle").setAttribute("aria-expanded",menuOpen?"true":"false");
    $("mobile-menu-backdrop").hidden=!menuOpen;
    $("main-navigation").inert=menuMedia.matches&&!menuOpen;
    if(menuMedia.matches)$("main-navigation").setAttribute("aria-hidden",menuOpen?"false":"true");
    else $("main-navigation").removeAttribute("aria-hidden");
    var target=menuOpen?$("mobile-menu-close"):(wasOpen&&returnFocus?$("mobile-menu-toggle"):null);
    if(target&&typeof target.focus==="function")target.focus({preventScroll:true});
  }
  $("mobile-menu-toggle").addEventListener("click",function(){setMobileMenu(!menuOpen,true);});
  $("mobile-menu-close").addEventListener("click",function(){setMobileMenu(false,true);});
  $("mobile-menu-backdrop").addEventListener("click",function(){setMobileMenu(false,true);});
  if(menuMedia.addEventListener)menuMedia.addEventListener("change",function(){setMobileMenu(false,false);});
  else if(menuMedia.addListener)menuMedia.addListener(function(){setMobileMenu(false,false);});
  if(document.addEventListener)document.addEventListener("keydown",function(e){
    if(!menuOpen)return;
    if(e.key==="Escape"){e.preventDefault();setMobileMenu(false,true);return;}
    if(e.key!=="Tab")return;
    var controls=Array.prototype.filter.call($("main-navigation").querySelectorAll("button:not([disabled]),a[href],[tabindex=\"0\"]"),function(el){return el.offsetParent!==null;});
    if(!controls.length)return;
    var first=controls[0],last=controls[controls.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  });
  setMobileMenu(false,false);

  var tabs = document.querySelectorAll("#tabs button");
  function openTab(name) {
    setMobileMenu(false,true);
    Array.prototype.forEach.call(tabs, function (b) {
      var selected = b.dataset.tab === name;
      b.classList.toggle("active", selected);
      if (selected) { b.setAttribute("aria-current", "page"); $("breadcrumb-page").textContent = name === "add" ? "Dodaj urządzenie" : b.textContent.trim(); }
      else b.removeAttribute("aria-current");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) { t.classList.toggle("active", t.id === "tab-" + name); });
    if (name === "devices") loadDevices();
    if (name === "settings") loadWifiInfo();
    if (name === "diagnostics") loadLogs();
    if(window.gatewayPanel && ["diagnostics","maintenance","integrations","settings"].indexOf(name)>=0)window.gatewayPanel.refresh(name);
    if (name === "supla") loadSupla();
    window.scrollTo(0, 0);
  }
  Array.prototype.forEach.call(tabs, function (b) {
    b.addEventListener("click", function () {
      openTab(b.dataset.tab);
    });
  });
  function activeTab() {
    var b = document.querySelector("#tabs button.active");
    return b ? b.dataset.tab : "status";
  }

  /* ---- status ------------------------------------------------------------- */
  function tick() {
    if (!authorized || statusPending || document.hidden) return;
    if (activeTab()==="devices") {
      if (relayRequestsInFlight || telemetryPending) return;
      if (refreshDeviceList || Object.keys(relayPending).length || Date.now()<nextDevicesStatusAt) {
        loadDeviceTelemetry();
        return;
      }
      nextDevicesStatusAt=Date.now()+6000;
    }
    statusPending = true;
    request("/api/status", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (j) {
      if(j.setup_required) {
        $("panel-setup").hidden=false;
        $("panel-login-msg").textContent="Ustaw własne hasło, aby otworzyć panel.";
        return;
      }
      $("panel-setup").hidden=true;
      if (!j.system || !j.wifi) throw new Error("Niepełny status");
      latestStatus = j;
      var name = j.system && j.system.gateway_name;
      $("gateway-label").textContent = (name || "Matter2Supla") + " /";
      $("gateway-sidebar-label").textContent = name && name !== "Matter Gateway" ? name : "Centrum bramki";
      var w = j.wifi || {};
      if (w.mode === "ap") {
        $("st-wifi").textContent = "tryb konfiguracji (AP: " + (w.ssid || "?") + ")";
        $("hdr-info").textContent = "AP: " + (w.ssid || "");
      } else if (w.connected) {
        $("st-wifi").textContent = (w.ssid || "?") + " - " + w.ip + " (" + w.rssi + " dBm)";
        $("hdr-info").textContent = w.ip || "";
      } else {
        $("st-wifi").textContent = "brak połączenia";
        $("hdr-info").textContent = "";
      }
      if(w.config_error){$("wifi-msg").textContent="Błąd konfiguracji: " + w.config_error + ". Sprawdź konsolę; dane mogły nie zostać utrwalone.";$("wifi-msg").className="msg err";}
      var t = j.thread || {};
      $("st-thread").textContent = t.role === "busy" ? "Thread chwilowo zajęty" : t.dataset
        ? t.role + " - kanał " + t.channel + " - sieć gotowa"
        : "brak sieci Thread (połącz Wi-Fi)";
      var p = j.pairing || {};
      $("st-pair").textContent = p.state === "idle" ? "bezczynne" : (p.message || p.state);
      $("st-elapsed").textContent = p.elapsed ? p.elapsed + " s" : "—";
      var su = j.supla || {};
      $("st-supla").textContent = suplaLabel(su.state);
      if (activeTab() === "supla") { loadSupla(); }
      var s = j.system || {};
      $("sys-ver").textContent = s.version || "—";
      var radioVersion = typeof window.shortRcpVersion === "function" ? window.shortRcpVersion(s.rcp_version) : "";
      if ($("sys-rcp")) {
        $("sys-rcp").textContent = radioVersion || "—";
        $("sys-rcp").title = s.rcp_version || "";
      }
      $("sys-up").textContent = fmtUptime(s.uptime);
      $("sys-heap").textContent = s.heap ? Math.round(s.heap / 1024) + " kB" : "—";
      var activePartition = $("sys-partition");
      if (activePartition) {
        var shortRole = {leader:"Leader", router:"Router", child:"Child"}[t.role];
        $("st-wifi-detail").textContent = w.connected ? [w.ssid, w.ip].filter(Boolean).join(" · ") : (w.mode === "ap" ? w.ssid || "Punkt dostępowy" : "Sieć domowa bramki");
        $("st-wifi").textContent = w.connected ? w.rssi + " dBm" : (w.mode === "ap" ? "Konfiguracja" : "Rozłączona");
        var suplaDetails = su.server || "Połączenie z serwerem";
        if (Number.isInteger(su.mapped_channels)) suplaDetails += " · " + su.mapped_channels + " kanałów";
        $("st-thread-detail").textContent = radioVersion ? "ESP32-C6 · " + radioVersion : "Radio ESP32-C6 / C5";
        $("st-thread-detail").title = s.rcp_version || "";
        $("st-thread").textContent = t.dataset && shortRole ? shortRole + " · Ch " + t.channel : (t.role === "busy" ? "Zajęte" : "Niegotowe");
        $("st-supla-detail").textContent = suplaDetails;
        $("st-supla").textContent = su.state === "connected" ? "Zarejestrowana" + (Number.isInteger(su.code) ? " [" + su.code + "]" : "") : suplaLabel(su.state);
        $("st-elapsed").textContent = p.elapsed ? p.elapsed + " s" : "Gotowe do dodawania urządzeń";
        $("st-pair").textContent = p.state === "idle" ? "Bezczynne" : (p.state || "—");
        var memory = (bytes, unit, scale) => Number.isFinite(bytes) ?
          (bytes / scale).toLocaleString("pl-PL", {maximumFractionDigits:1}) + " " + unit : "—";
        $("sys-heap").textContent = memory(s.internal_heap, "KiB", 1024) + " / " + memory(s.psram_free, "MiB", 1048576);
        $("sys-ver").textContent = (s.version || "—") + (Number.isInteger(s.build) ? " (build " + s.build + ")" : "");
        $("sys-dev-limit").textContent = Number.isInteger(s.registry_limit) ? "/ " + s.registry_limit : "";
        var deviceSummary = [];
        if (Number.isInteger(s.online)) deviceSummary.push(s.online + " online");
        if (Number.isInteger(s.subscriptions)) {
          var numSubs = s.subscriptions;
          var subLabel = numSubs === 1 ? "subskrypcja"
            : numSubs % 10 >= 2 && numSubs % 10 <= 4 && (numSubs % 100 < 12 || numSubs % 100 > 14) ? "subskrypcje" : "subskrypcji";
          deviceSummary.push(numSubs + " " + subLabel);
        }
        $("metric-devices").textContent = deviceSummary.join(" · ") || "Oczekiwanie na dane";
        var systemIndicators = [];
        if (s.cpu && Number.isFinite(s.cpu.load_pct)) systemIndicators.push("CPU " + s.cpu.load_pct.toLocaleString("pl-PL", {maximumFractionDigits:1}) + "%");
        if (Number.isInteger(s.restarts)) systemIndicators.push(s.restarts + " restartów");
        $("metric-system").textContent = systemIndicators.join(" · ") || "Oczekiwanie na dane";
        $("st-wifi").classList.toggle("ok", !!w.connected);
        $("st-thread").classList.toggle("ok", !!shortRole && !!t.dataset);
        activePartition.textContent = s.running_partition ? s.running_partition + (s.running_partition_state ? " (" + s.running_partition_state + ")" : "") : "—";
      }
      $("sys-dev").textContent = s.devices != null ? s.devices : "—";
      $("metric-rssi").textContent = w.connected ? w.rssi + " dBm" : "—";
      $("metric-ssid").textContent = w.connected ? w.ssid : (w.mode === "ap" ? "Tryb konfiguracji" : "Brak połączenia");
      $("metric-thread").textContent = {leader:"Leader",router:"Router",child:"Child",detached:"Rozłączona",disabled:"Wyłączona",busy:"Chwilowo zajęta"}[t.role] || "—";
      $("metric-channel").textContent = t.dataset ? "kanał " + t.channel : "brak aktywnej sieci";
      var healthy = w.connected && t.dataset && ["leader","router","child"].indexOf(t.role) >= 0 && su.state === "connected";
      $("hero-state").textContent = healthy ? "Połączenia gotowe do pracy" : "Sprawdź konfigurację połączeń";
      if ($("arch-dev-count")) $("arch-dev-count").textContent = (s.devices != null ? s.devices : 0) + " aktywnych węzłów";
      if ($("arch-thread-ch")) $("arch-thread-ch").textContent = t.dataset ? ("Thread · Ch " + t.channel) : "Thread";
      if ($("arch-gw-ver")) $("arch-gw-ver").textContent = "S3 " + (s.version || "—") + " · " + (w.ip || "ESP32-S3 + C6");
      if ($("arch-wifi-lbl")) $("arch-wifi-lbl").textContent = w.connected ? ("Wi-Fi · " + w.rssi + " dBm") : "Wi-Fi";
      if ($("arch-supla-srv")) $("arch-supla-srv").textContent = (su.server || "SUPLA Cloud") + (su.state === "connected" ? " · Online" : "");
      if (activePartition) {
        $("metric-ssid").textContent = w.connected ? [w.ssid, w.ip].filter(Boolean).join(" · ") : $("metric-ssid").textContent;
        $("metric-channel").textContent = t.dataset ? "Kanał " + t.channel +
          (Number.isInteger(t.neighbors) ? " · " + t.neighbors + " sąsiadów" : "") : "Brak aktywnej sieci";
        $("arch-dev-count").textContent = Number.isInteger(s.online) ? s.online + " aktywnych węzłów" : "—";
        $("arch-gw-ver").textContent = "S3 " + (s.version || "—") + " · C6 " + (radioVersion || "—");
        $("arch-gw-ver").title = s.rcp_version || "";
        $("arch-supla-srv").textContent = suplaDetails;
        $("hero-badge").classList.toggle("ok", healthy);
        $("hero-state").textContent = healthy ? "Wszystko działa prawidłowo" : "Sprawdź konfigurację połączeń";
      } else {
        $("hero-dot").classList.toggle("live", healthy);
      }
      document.querySelector(".topology-hero").classList.toggle("is-connected", healthy);
      $("health-badge").textContent = healthy ? (activePartition ? "Online" : "Połączono") : "Wymaga uwagi";
      $("health-badge").classList.toggle("ok", healthy);
      $("connection-dot").classList.add("live"); $("side-dot").classList.add("live");
      $("side-state").textContent = "Bramka odpowiada";
      $("st-supla").classList.toggle("ok", su.state === "connected");
      var updatedAt = new Date().toLocaleTimeString("pl-PL");
      $("last-sync").textContent = (activePartition ? "Synchronizacja: " : "") + updatedAt;
      $("footer-sync").textContent = "Zaktualizowano o " + updatedAt;
      updatePairingStatus(p);
    }).catch(function () {
      $("st-wifi").textContent = "brak łączności z bramką";
      $("hdr-info").textContent = "Brak łączności";
      $("hero-state").textContent = "Brak odpowiedzi — dane mogą być nieaktualne";
      if ($("hero-badge")) $("hero-badge").classList.remove("ok");
      document.querySelector(".topology-hero").classList.remove("is-connected");
      if ($("hero-dot")) $("hero-dot").classList.remove("live");
      $("connection-dot").classList.remove("live"); $("side-dot").classList.remove("live");
      $("side-state").textContent = "Brak odpowiedzi";
      $("health-badge").textContent = "Brak łączności"; $("health-badge").classList.remove("ok");
      $("footer-sync").textContent = "Utracono połączenie z bramką";
    }).finally(function () { statusPending = false; });
  }
  setInterval(tick, 2000); tick();

  /* ---- dodawanie: skaner QR ----------------------------------------------- */
  function normalizePayload(text) {
    if (!text) return null;
    text = String(text).trim();
    var m = text.match(/MT:[^\s]+/i);
    if (m) return "MT:" + m[0].slice(3);
    var digits = text.replace(/[\s-]/g, "");
    if (/^(?:\d{11}|\d{21})$/.test(digits)) return digits;
    return null;
  }

  var qrDecoderLoad;
  function loadQrDecoder() {
    if(typeof window.jsQR==="function")return Promise.resolve();
    if(!qrDecoderLoad)qrDecoderLoad=new Promise(function(resolve,reject){
      var script=document.createElement("script");
      script.src="jsQR.js";
      var timer=setTimeout(failed,18000);
      function failed(){
        clearTimeout(timer);
        script.remove();
        reject(new Error("Nie udało się pobrać skanera QR. Spróbuj ponownie lub wpisz kod ręcznie."));
      }
      script.onerror=failed;
      script.onload=function(){
        if(typeof window.jsQR!=="function"){failed();return;}
        clearTimeout(timer);
        resolve();
      };
      document.head.appendChild(script);
    }).catch(function(e){qrDecoderLoad=null;throw e;});
    return qrDecoderLoad;
  }
  function decodeImage(img) {
    var scales = [1600, 1100, 700];
    var i = 0;
    function attempt() {
      if (i >= scales.length) return Promise.resolve(null);
      var max = scales[i++];
      var w = img.naturalWidth, h = img.naturalHeight;
      var k = Math.min(1, max / Math.max(w, h));
      var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
      var c = document.createElement("canvas");
      c.width = cw; c.height = ch;
      var ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, cw, ch);
      var data;
      try { data = ctx.getImageData(0, 0, cw, ch); } catch (e) { return Promise.resolve(null); }
      var res = null;
      try { res = window.jsQR(data.data, cw, ch, { inversionAttempts: "attemptBoth" }); } catch (e) { res = null; }
      if (res && res.data) return Promise.resolve(res.data);
      return attempt();
    }
    return loadQrDecoder().then(attempt);
  }

  $("btn-scan").addEventListener("click", function () { $("file-scan").click(); });
  $("file-scan").addEventListener("change", function (ev) {
    var file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    $("scan-msg").textContent = "Odczytuję zdjęcie...";
    $("scan-msg").className = "msg";
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      $("scan-preview").src = url;
      $("scan-preview").style.display = "block";
      decodeImage(img).then(function (payload) {
        URL.revokeObjectURL(url);
        var code = normalizePayload(payload);
        if (!code) {
          $("scan-msg").textContent = payload
            ? "Znalazłem kod, ale to nie kod Matter: " + payload
            : "Nie udało się odczytać kodu ze zdjęcia. Spróbuj bliżej, ostro, cały kod w kadrze.";
          $("scan-msg").className = "msg err";
          return;
        }
        $("scan-msg").textContent = "Kod Matter odczytany.";
        $("scan-msg").className = "msg ok";
        addDevice(code);
      }).catch(function(e){
        URL.revokeObjectURL(url);
        $("scan-msg").textContent=e.message;
        $("scan-msg").className="msg err";
      });
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      $("scan-msg").textContent = "Nie udało się wczytać zdjęcia.";
      $("scan-msg").className = "msg err";
    };
    img.src = url;
  });

  var pairGuides = {
    thread: {
      title: "Dodawanie przez Thread (BLE)",
      steps: [
        ["Przygotuj urządzenie", "Włącz tryb parowania zgodnie z instrukcją (zwykle reset lub przytrzymanie przycisku). Czujnik bateryjny wybudź tuż przed parowaniem."],
        ["Podaj kod Matter", "Zrób zdjęcie etykiety QR albo rozwiń „Mam kod — wpiszę go ręcznie” i wpisz kod 11/21 cyfr."],
        ["Poczekaj na połączenie", "Bramka przekaże przez BLE dane Twojej sieci Thread i doda urządzenie. Kanały SUPLI powstaną po odczycie obsługiwanych klastrów."]
      ],
      hint: "Wymaga sprawnego radia ESP32-C6 (Thread). Atestacja DCL korzysta z internetu."
    },
    wifi: {
      title: "Dodawanie przez Wi-Fi (BLE)",
      steps: [
        ["Podaj domową sieć Wi-Fi 2,4 GHz", "Wpisz nazwę (SSID) i hasło tej samej domowej sieci Wi-Fi 2,4 GHz, z którą połączona jest bramka Matter2Supla (możesz użyć „Skanuj Wi-Fi”)."],
        ["Włącz tryb parowania i podaj kod Matter", "Uruchom tryb parowania w urządzeniu, a następnie zeskanuj kod QR lub wpisz kod ręcznie poniżej."],
        ["Poczekaj na połączenie", "Bramka przekaże dane Wi-Fi przez Bluetooth (BLE). Urządzenie połączy się z routerem i pojawi na liście urządzeń."]
      ],
      hint: "Urządzenie musi być w zasięgu Bluetooth bramki oraz obsługiwać Wi-Fi 2,4 GHz (nie 5 GHz). Podaj dane swojej domowej sieci Wi-Fi, nie sieci urządzenia."
    },
    lan: {
      title: "Dodawanie urządzenia już w sieci (LAN / Multi-Admin)",
      steps: [
        ["Otwórz aplikację, w której urządzenie już działa", "Np. Apple Home, Google Home, Home Assistant lub aplikację producenta."],
        ["Wygeneruj nowy kod parowania", "W ustawieniach urządzenia wybierz „Włącz tryb parowania” lub „Udostępnij urządzenie (Matter)” i skopiuj wygenerowany 11-cyfrowy kod (stary kod z naklejki nie zadziała)."],
        ["Wpisz kod i zatwierdź", "Rozwiń „Mam kod — wpiszę go ręcznie”, wklej nowy kod i kliknij „Rozpocznij parowanie”. Urządzenie dołączy bez resetowania."]
      ],
      hint: "Urządzenie i bramka muszą być w tej samej sieci lokalnej (LAN/Wi-Fi). Okno parowania w innej aplikacji zwykle trwa 3–15 minut."
    }
  };
  var bentoPairGuides = {
  thread:{
    pill:"Thread (BLE)",
    hint:"Wymaga sprawnego radia ESP32-C6 (Thread). Atestacja DCL korzysta z internetu.",
    steps:[
      ["Przygotuj urządzenie","Włącz tryb parowania zgodnie z instrukcją. Czujnik bateryjny powinien być wybudzony."],
      ["Podaj kod Matter","Zrób zdjęcie QR lub wpisz kod ręcznie (11/21 cyfr) po lewej stronie."],
      ["Poczekaj na potwierdzenie","Bramka przekaże dane sieci Thread przez BLE. Po dodaniu kanały SUPLA powstaną automatycznie."]
    ]
  },
  wifi:{
    pill:"Wi-Fi 2,4 GHz",
    hint:"Urządzenie musi być w zasięgu Bluetooth bramki S3 (1–3 m), a router musi działać w paśmie 2,4 GHz.",
    steps:[
      ["Włącz tryb parowania Wi-Fi","Zresetuj urządzenie fabrycznie, aż zacznie migać dioda parowania."],
      ["Wpisz SSID i hasło 2,4 GHz","Podaj dane tej samej sieci Wi-Fi 2,4 GHz, do której podłączona jest bramka."],
      ["Zeskanuj QR lub wpisz kod","Bramka przekaże dane Wi-Fi po Bluetooth, a urządzenie pojawi się na liście Urządzenia."]
    ]
  },
  lan:{
    pill:"LAN (Multi-Admin)",
    hint:"Kod z naklejki nie zadziała dla już sparowanego urządzenia — użyj tymczasowego kodu Udostępnij (ważny 15 min).",
    steps:[
      ["Wygeneruj kod Multi-Admin","W Home Assistant / Apple Home / Google Home wybierz „Udostępnij urządzenie” / „Włącz tryb parowania”."],
      ["Wpisz kod tymczasowy","Wklej wygenerowany kod 11-cyfrowy (lub zeskanuj QR z ekranu tamtej aplikacji)."],
      ["Automatyczne wykrycie mDNS","Bramka odnajdzie urządzenie w LAN bez Bluetooth i bez podawania hasła Wi-Fi."]
    ]
  }
};
  function updatePairGuide(mode) {
    if (typeof location !== "undefined" && location.pathname === "/v6") {
      var layout = bentoPairGuides[mode] || bentoPairGuides.thread;
      $("pair-guide-pill").textContent = mode === "thread" ? "Thread" : layout.pill;
      $("pair-guide-hint").textContent = layout.hint;
      $("pair-guide-steps").innerHTML = layout.steps.map(function (step, index) {
        return '<div class="step-item"><span class="step-num">' + (index + 1) +
          '</span><div><strong>' + esc(step[0]) + '</strong><span>' + esc(step[1]) + '</span></div></div>';
      }).join("");
      return;
    }
    var g = pairGuides[mode] || pairGuides.thread;
    var titleEl = $("pair-guide-title"), stepsEl = $("pair-guide-steps"), hintEl = $("pair-guide-hint");
    if (titleEl) titleEl.textContent = g.title;
    if (stepsEl) stepsEl.innerHTML = g.steps.map(function (s) { return "<li><strong>" + esc(s[0]) + "</strong>" + esc(s[1]) + "</li>"; }).join("");
    if (hintEl) hintEl.textContent = g.hint;
  }
  $("pair-network").addEventListener("change", function () {
    $("pair-wifi").hidden = this.value !== "wifi";
    if (this.value !== "wifi") $("pair-pass").value = "";
    updatePairGuide(this.value);
  });
  updatePairGuide($("pair-network").value);
  var btnPairWifiScan = $("btn-pair-wifi-scan");
  if (btnPairWifiScan) {
    btnPairWifiScan.addEventListener("click", function () {
      var msg = $("pair-wifi-msg"), list = $("pair-wifi-networks");
      if (msg) msg.textContent = "Skanuję sieci Wi-Fi…";
      request("/api/wifi/scan", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
        var nets = j.networks || [];
        if (!nets.length) { if (msg) msg.textContent = "Nie znaleziono sieci."; if (list) list.innerHTML = ""; return; }
        if (msg) msg.textContent = "Kliknij domową sieć Wi-Fi 2,4 GHz, aby wpisać jej nazwę:";
        if (list) {
          list.innerHTML = nets.map(function (n) {
            return '<button class="wifi" type="button" data-ssid="' + esc(n.ssid) + '"><span>' + esc(n.ssid) + '</span><span class="rssi">' + n.rssi + ' dBm' + (n.auth === "open" ? " · otwarta" : "") + '</span></button>';
          }).join("");
          Array.prototype.forEach.call(list.querySelectorAll(".wifi"), function (el) {
            el.addEventListener("click", function () {
              $("pair-ssid").value = el.getAttribute("data-ssid");
              $("pair-pass").focus();
            });
          });
        }
      }).catch(function () { if (msg) msg.textContent = "Błąd skanowania Wi-Fi."; });
    });
  }

  function updatePairingStatus(p) {
    var running = p.state === "started" || p.state === "commissioning" || p.state === "removing";
    var notice = $("add-msg");
    if (pairingNode !== null && p.node === pairingNode) {
      if (p.state === "success" || p.state === "failed") {
        var success = p.state === "success";
        var result = success ? "Urządzenie zostało sparowane." : "Nie udało się sparować urządzenia.";
        notice.textContent = p.message ? result + " " + p.message : result;
        notice.className = "msg " + (success ? "ok" : "err");
        if (activeTab() !== "add") toast(result);
        pairingNode = null;
        busy = false;
        if (success && activeTab() === "devices") loadDevices();
      } else if (p.state === "started" || p.state === "commissioning") {
        notice.textContent = p.message || "Trwa parowanie urządzenia…";
        notice.className = "msg";
      }
    } else if (pairingNode !== null && Date.now() - pairingAcceptedAt > 5000) {
      pairingNode = null;
      busy = false;
      notice.textContent = "Bramka nie potwierdziła wyniku parowania. Sprawdź listę urządzeń przed ponowieniem.";
      notice.className = "msg err";
      if (activeTab() !== "add") toast(notice.textContent);
    }
    $("btn-add").disabled = busy || running;
    $("btn-scan").disabled = busy || running;
  }

  function addDevice(code) {
    if (busy || $("btn-add").disabled) return;
    var epoch = authEpoch;
    var network = $("pair-network").value || "thread";
    var payload = { code: code, network: network };
    if (network === "wifi") {
      payload.ssid = $("pair-ssid").value;
      payload.password = $("pair-pass").value;
      if (!payload.ssid) {
        $("add-msg").textContent = "Podaj nazwę sieci Wi-Fi urządzenia.";
        $("add-msg").className = "msg err";
        return;
      }
    }
    busy = true;
    $("btn-add").disabled = true;
    $("btn-scan").disabled = true;
    $("add-msg").textContent = "Wysyłam kod do bramki...";
    $("add-msg").className = "msg";
    post("/api/matter/pair", payload).then(function (j) {
      if (!authorized || authEpoch !== epoch) return;
      if (!Number.isSafeInteger(j.node) || j.node < 1) throw new Error("Bramka nie podała numeru parowanego urządzenia.");
      pairingNode = j.node;
      pairingAcceptedAt = Date.now();
      $("add-msg").textContent = j.message || "Trwa parowanie urządzenia…";
      $("add-msg").className = "msg";
      $("code").value = "";
      $("pair-pass").value = "";
      tick();
    }).catch(function (error) {
      if (!authorized || authEpoch !== epoch) return;
      $("add-msg").textContent = error.message;
      $("add-msg").className = "msg err";
      busy = false;
      $("btn-add").disabled = false;
      $("btn-scan").disabled = false;
    });
  }
  $("btn-add").addEventListener("click", function () {
    var v = ($("code").value || "").trim();
    if (v) addDevice(v);
  });

  /* ---- urzadzenia ---------------------------------------------------------- */

  function ageLabel(value) { return typeof value==="number" && value>=0 ? (value<60?value+" s":Math.floor(value/60)+" min")+" temu" : "brak danych"; }
  function energyText(raw) {
    if(typeof raw!=="string" || !/^-?\d{1,19}$/.test(raw))return null;
    var negative=raw[0]==="-";if(negative)raw=raw.slice(1);
    raw=raw.padStart(7,"0");
    var whole=raw.slice(0,-6).replace(/^0+(?=\d)/,"");
    var fraction=raw.slice(-6).replace(/0+$/,"");
    return (negative?"−":"")+whole.replace(/\B(?=(\d{3})+(?!\d))/g,"\u00a0")+(fraction?","+fraction:"")+" kWh";
  }

  var isV6Page = (typeof location !== "undefined" && location.pathname === "/v6");
  var relayPending={}, relayRequestsInFlight=0, nextDevicesStatusAt=0, openDiagDetails={};
  var devicesViewMode=(function(){if(!isV6Page)return "tiles";try{return localStorage.getItem("m2s_devices_view")==="tiles"?"tiles":"v2";}catch(_){return "v2";}})();
  if($("devices-view-mode")){
    $("devices-view-mode").value=devicesViewMode;
    $("devices-view-mode").addEventListener("change",function(){
      devicesViewMode=this.value==="tiles"?"tiles":"v2";
      try{localStorage.setItem("m2s_devices_view",devicesViewMode);}catch(_){}
      paintDeviceTelemetry();
      toast("Zmieniono wygląd zakładki Urządzenia.");
    });
  }
  function mountRenameBar(container) {
    if (!container || !container.querySelector) return;
    var bar = container.querySelector('.dev-rename-bar');
    var slot = container.querySelector('.supla-rename-host');
    if (bar && slot && slot.appendChild) slot.appendChild(bar);
  }
  function paintDeviceTelemetry(){
    Array.prototype.forEach.call(document.querySelectorAll('.live-diag-more'),function(det){var n=det.getAttribute('data-diag-node');if(n)openDiagDetails[n]=det.open;});
    Array.prototype.forEach.call(document.querySelectorAll('.device-live'),function(el){
      var node=Number(el.getAttribute('data-live-node')),d=deviceCache.find(function(x){return x.node===node});
      var card=el.parentElement;
      var savedBar=card&&card.querySelector?card.querySelector('.dev-rename-bar'):null;
      if(savedBar&&el.contains&&el.contains(savedBar)&&card.appendChild)card.appendChild(savedBar);
      el.innerHTML=d?liveMarkup(d.telemetry,node):'<p class="small muted">Urządzenie usunięto. Odśwież listę.</p>';
      mountRenameBar(card);
    });
    updateDeviceSummaryAndChips();
    Array.prototype.forEach.call(document.querySelectorAll('.dev-card'),function(card){
      var node=Number(card.getAttribute('data-node')),d=deviceCache.find(function(x){return x.node===node});
      if(!d)return;
      var online=deviceIsOnline(d);
      card.classList.toggle('offline',!online);
      var st=card.querySelector('.dev-online-pill');
      if(st){st.className='dev-pill pill dev-online-pill '+(online?'ok':'err');st.textContent=online?'Online':'Offline';}
      var sub=card.querySelector('.dev-sub');
      if(sub)sub.innerHTML=deviceSubtitleMarkup(d);
      var met=card.querySelector('.dev-metrics');
      if(met)met.innerHTML=deviceInlineMetrics(d);
      var sw=card.querySelector('.dev-switch');
      var r=devicePrimaryRelay(d);
      if(r){
        if(!sw){
          var q=card.querySelector('.dev-quick');
          if(q){
            sw=document.createElement('button');
            sw.type='button';
            sw.className='dev-switch switch';
            sw.title='Przełącz przekaźnik';
            sw.setAttribute('aria-label','Przełącz przekaźnik');
            sw.setAttribute('data-quick-ep',String(r.endpoint));
            sw.addEventListener('click',function(e){
              e.stopPropagation();
              var cur=devicePrimaryRelay(deviceCache.find(function(x){return x.node===node;}));
              if(cur)controlRelay(node,cur.endpoint,cur.value!==1);
            });
            q.insertBefore(sw,q.firstChild);
          }
        }
        if(sw){
          sw.classList.toggle('on',r.value===1);
          sw.disabled=!!relayPending[node+':'+r.endpoint];
          sw.setAttribute('aria-pressed',r.value===1?'true':'false');
        }
        var ic=card.querySelector('.dev-icon');
        if(ic){ic.className='dev-icon plug';ic.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 2v6m-4-4v4m8-4v4M6 8h12v4a6 6 0 0 1-12 0V8Zm6 10v4"/></svg>';}
      }
    });
  }
  function confirmRelayReports(){
    deviceCache.forEach(function(d){((d.telemetry||{}).values||[]).forEach(function(v){var key=d.node+':'+v.endpoint,p=relayPending[key];if(p&&v.kind==='onoff'&&v.valid&&v.value===(p.on?1:0)){p.cancelTimer();delete relayPending[key];toast('Stan urządzenia: '+(p.on?'włączone':'wyłączone'));}});});
  }
  function controlRelay(node,endpoint,on){
    if(!authorized)return Promise.resolve();
    var d=deviceCache.find(function(x){return x.node===node}),v=d&&((d.telemetry||{}).values||[]).find(function(x){return x.kind==='onoff'&&x.endpoint===endpoint&&x.valid&&(x.value===0||x.value===1)}),key=node+':'+endpoint;
    if(!Number.isSafeInteger(node)||node<1||!Number.isInteger(endpoint)||endpoint<1||endpoint>=65535||typeof on!=='boolean'||!v||relayPending[key])return Promise.resolve();
    var pending={on:on,epoch:authEpoch,phase:"sending"};
    relayPending[key]=pending;
    ++relayRequestsInFlight;
    paintDeviceTelemetry();
    function stillPending(){return authorized&&pending.epoch===authEpoch&&relayPending[key]===pending;}
    var confirmationTimer=setTimeout(function(){
      if(!stillPending())return;
      delete relayPending[key];
      paintDeviceTelemetry();
      toast('Brak potwierdzenia stanu gniazdka. Sprawdź odczyt przed ponowieniem.');
    },30000);
    pending.cancelTimer=function(){clearTimeout(confirmationTimer);};
    return post('/api/device/control',{node:node,endpoint:endpoint,on:on},{timeoutMs:18000}).then(function(){
      if(!stillPending())return;
      pending.phase="accepted";
      paintDeviceTelemetry();
    }).catch(function(e){
      if(!stillPending())return;
      if(e.responseReceived) {
        pending.cancelTimer();
        delete relayPending[key];
        toast(e.message);
      } else {
        pending.phase="uncertain";
        toast('Brak odpowiedzi na polecenie. Sprawdzam stan gniazdka.');
      }
      paintDeviceTelemetry();
    }).finally(function(){
      --relayRequestsInFlight;
      if(stillPending())loadDeviceTelemetry();
    });
  }
  $('devices').addEventListener('click',function(e){var b=e.target.closest('button[data-relay-on]');if(!b||b.disabled)return;var box=b.closest('.device-live');if(box)controlRelay(Number(box.getAttribute('data-live-node')),Number(b.getAttribute('data-relay-ep')),b.getAttribute('data-relay-on')==='1');});

  function liveMarkup(t,node) {
    if(!t)return '<p class="small muted">Oczekiwanie na diagnostykę urządzenia.</p>';
    var titles={temperature:"Temperatura",humidity:"Wilgotność",battery:"Bateria",onoff:"Stan gniazdka",voltage:"Napięcie",current:"Prąd",active_power:"Moc czynna",imported_energy:"Energia pobrana",exported_energy:"Energia oddana"};
    var units={temperature:"°C",humidity:"%",battery:"%",voltage:"V",current:"A",active_power:"W",imported_energy:"kWh",exported_energy:"kWh"};
    var order=Object.keys(titles),values=(t.values||[]).filter(function(v){return Object.prototype.hasOwnProperty.call(titles,v.kind)});
    var electrical=values.some(function(v){return ["onoff","voltage","current","active_power","imported_energy","exported_energy"].indexOf(v.kind)>=0});
    if(!electrical && values.length && !values.some(function(v){return v.kind==="battery"}))values.push({kind:"battery",valid:false});
    values.sort(function(a,b){return order.indexOf(a.kind)-order.indexOf(b.kind) || Number(a.endpoint||0)-Number(b.endpoint||0)});
    var signal=t.thread||{};
    var roles={leader:"lider Thread",router:"router Thread",sleepy_end_device:"uśpione urządzenie końcowe Thread",
      end_device:"urządzenie końcowe Thread",router_eligible:"urządzenie zdolne do pracy jako router Thread"};
    var link="";
    if(signal.source==="c6_child" || signal.direct_child)link="Bramka C6";
    if(signal.source==="c6_router")link="Bramka C6";
    if(signal.source==="matter_parent" && /^[0-9]+$/.test(String(signal.parent_node))){
      var parent=deviceCache.find(function(d){return String(d.node)===String(signal.parent_node);});
      link=parent&&parent.name?parent.name:"Router Thread (węzeł "+signal.parent_node+")";
    }
    var hasRssi=link && typeof signal.average_rssi_dbm==="number";
    var hasQual=link && typeof signal.quality==="number";
    var qualPct=hasQual?Math.max(0,Math.min(100,Math.round(signal.quality/3*100))):0;
    var qualColor=signal.quality>=3?"var(--accent)":signal.quality===2?"#f0b85b":"var(--red)";
    var qualLabel=signal.quality>=3?"Doskonały":signal.quality===2?"Dobry":"Słaby";
    var qualPillCls=signal.quality>=3?"ok":signal.quality===2?"warn":"err";
    if(devicesViewMode==="tiles"){
      var tilesHtml='<div class="live-values'+(electrical?' electrical':'')+'">'+values.map(function(v){
        var value="—",energy=v.kind==="imported_energy" || v.kind==="exported_energy";
        if(v.valid && typeof v.value==="number" && isFinite(v.value)) {
          if(v.kind==="onoff")value=v.value===1?"Włączone":"Wyłączone";
          else value=(energy?energyText(v.raw):null) || v.value.toLocaleString("pl-PL",{maximumFractionDigits:energy?6:3})+" "+units[v.kind];
        }
        var endpoint = v.endpoint!==undefined?' · EP '+esc(v.endpoint):'';
        var detail = '<small>Odebrano: '+esc(ageLabel(v.received_age_s))+'<br>Zmiana: '+esc(ageLabel(v.changed_age_s))+
          (v.supla_channel!==undefined?'<br>Kanał SUPLA '+esc(v.supla_channel)+': obsłużono '+esc(ageLabel(v.applied_age_s)):'')+'</small>';
        if (v.kind!=='onoff') return '<div class="live-value"><small>'+titles[v.kind]+endpoint+'</small><strong>'+esc(value)+'</strong>'+detail+'</div>';
        var known = v.valid && (v.value===0 || v.value===1);
        var pending = relayPending[node+':'+v.endpoint];
        var controllable = Number.isSafeInteger(node)&&Number.isInteger(v.endpoint)&&v.endpoint>0&&v.endpoint<65535;
        var controls = '';
        if (controllable) {
          var buttons = [true,false].map(function(on) {
            var selected=known&&v.value===(on?1:0);
            return '<button type="button" class="btn relay-button'+(selected?' relay-selected':'')+'" data-relay-ep="'+v.endpoint+'" data-relay-on="'+(on?'1':'0')+'" aria-pressed="'+selected+'"'+(!known||pending||selected?' disabled':'')+'>'+(on?'Włącz':'Wyłącz')+'</button>';
          }).join('');
          controls = '<div class="relay-controls" role="group" aria-label="Sterowanie gniazdkiem EP '+v.endpoint+'"><div class="relay-buttons">'+buttons+'</div><small class="relay-feedback">'+(pending?(pending.phase==="sending"?'Wysyłam polecenie…':pending.phase==="uncertain"?'Sprawdzam stan…':'Czekam na potwierdzenie'):known?'Stan z ostatniego odczytu':'Brak potwierdzonego stanu')+'</small></div>';
        }
        var relayDetails = '<small class="relay-details"><span>Odebrano: '+esc(ageLabel(v.received_age_s))+'</span><span>Zmiana: '+esc(ageLabel(v.changed_age_s))+'</span>'+(v.supla_channel!==undefined?'<span>SUPLA '+esc(v.supla_channel)+': obsłużono '+esc(ageLabel(v.applied_age_s))+'</span>':'')+'</small>';
        return '<div class="live-value live-state"><div class="relay-state"><small>'+titles[v.kind]+endpoint+'</small><strong>'+esc(value)+'</strong></div>'+controls+relayDetails+'</div>';
      }).join("")+'</div>';
      if(!values.length)tilesHtml='<p class="small muted">Oczekiwanie na pierwszy odczyt urządzenia.</p>';
      var rf=link?"Łącze z "+link:"Łącze Thread niepotwierdzone";
      if(hasRssi)rf+=" · RSSI "+signal.average_rssi_dbm+" dBm"; else rf+=" · RSSI niedostępne";
      if(hasQual)rf+=" · jakość "+signal.quality+"/3";
      if(link && typeof signal.last_heard_s==="number")rf+=" · kontakt radiowy "+ageLabel(signal.last_heard_s);
      tilesHtml+='<div class="live-details"><span>Subskrypcja: '+(t.subscription_active?"aktywna":"oczekiwanie / odczyty awaryjne")+'</span><span>Raport Matter: '+esc(ageLabel(t.last_report_age_s))+'</span>'+(roles[signal.role]?'<span>Rola: '+esc(roles[signal.role])+'</span>':'')+'<span>'+esc(rf)+'</span></div>';
      if(hasQual)tilesHtml+='<div class="live-signal" aria-label="Jakość wskazanego łącza Thread"><span style="width:'+qualPct+'%"></span></div>';
      if(t.truncated)tilesHtml+='<p class="small err">Część diagnostyki nie mieści się w buforze.</p>';
      return tilesHtml;
    }

    var devObj = deviceCache.find(function (d) { return d.node === Number(node); });
    var devName = devObj && devObj.name ? devObj.name : ("node " + node);
    var qCls = hasQual ? (signal.quality >= 3 ? "q3" : signal.quality === 2 ? "q2" : "q1") : "";
    var routeHtml = link
      ? '<div class="route-pill"><span class="route-node">Bramka C6</span>' +
        (signal.source === "matter_parent" ? '<span class="route-hop"><span class="route-line">──▶</span>' +
          '<span class="route-node">' + esc(link) + '</span></span>' : '') +
        '<span class="route-hop"><span class="route-line">── ' + (hasRssi ? (signal.average_rssi_dbm + ' dBm') : 'Thread') + ' ──▶</span>' +
        '<span class="route-node">' + esc(devName) + '</span></span></div>'
      : '<div class="route-pill"><span class="small muted">Łącze Thread niepotwierdzone · RSSI niedostępne</span></div>';
    var shortRole = signal.role === "router" ? "Router" : signal.role === "leader" ? "Leader" : signal.role ? "Końcowe" : "Brak danych";

    var leftCard = '<div class="bento-card">' +
      '<div class="bento-head"><h3>Łącze Thread i łączność</h3>' +
        (hasQual ? '<span class="pill dev-pill ' + qualPillCls + '">' + qualLabel + ' · LQI ' + signal.quality + '/3</span>' : '') +
      '</div>' +
      '<div class="sig-hero"><div class="sig-hero-left">' +
        '<div class="sig-bars ' + qCls + '" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div><div class="sig-dbm">' + (hasRssi ? (signal.average_rssi_dbm + ' dBm') : '— dBm') + '</div>' +
        '<div class="sig-sub">' + (hasRssi ? 'Średnia siła sygnału radiowego' : link ? 'RSSI niedostępne' : 'Oczekiwanie na potwierdzenie łącza') + '</div></div>' +
      '</div></div>' +
      routeHtml +
      '<div class="kv-grid">' +
        '<div class="kv-item"><small>Subskrypcja Matter</small><b><span class="dot ' + (t.subscription_active ? 'live' : 'off') + '" style="margin:0"></span>' + (t.subscription_active ? 'Aktywna' : 'Awaryjna') + '</b></div>' +
        '<div class="kv-item"><small>Rola Thread</small><b>' + esc(shortRole) + '</b></div>' +
        '<div class="kv-item"><small>Raport Matter</small><b>' + esc(ageLabel(t.last_report_age_s)) + '</b></div>' +
        '<div class="kv-item"><small>Kontakt radiowy</small><b>' + esc(link && typeof signal.last_heard_s === "number" ? ageLabel(signal.last_heard_s) : 'brak danych') + '</b></div>' +
      '</div></div>';

    var shortTitles = {temperature:"Temp",humidity:"Wilg.",battery:"Bateria",onoff:"Przekaźnik",voltage:"Napięcie",current:"Prąd",active_power:"Moc",imported_energy:"Energia",exported_energy:"Oddana"};
    var rowsHtml = !values.length
      ? '<p class="small muted">Oczekiwanie na pierwszy odczyt urządzenia.</p>'
      : '<div class="supla-rows">' + values.map(function (v) {
          var epTag = v.endpoint !== undefined ? '<span class="ep-badge">EP ' + esc(v.endpoint) + '</span>' : '';
          var suplaTag = v.supla_channel !== undefined ? '<span class="pill ok">SUPLA #' + esc(v.supla_channel) + '</span>' : '<span class="pill">lokalnie</span>';
          var fb = '';
          if (v.kind === 'onoff') {
            var pending = relayPending[node + ':' + v.endpoint];
            if (pending) fb = '<span class="relay-feedback">' + (pending.phase === "sending" ? 'Wysyłam…' : pending.phase === "uncertain" ? 'Sprawdzam stan…' : 'Czekam…') + '</span>';
          }
          return '<div class="supla-row"><div class="supla-row-left">' + epTag + '<strong>' + (shortTitles[v.kind] || titles[v.kind]) + '</strong>' + suplaTag + fb + '</div>' +
            '<div class="supla-row-right">odebrano ' + esc(ageLabel(v.received_age_s)) + ' · zmiana ' + esc(ageLabel(v.changed_age_s)) + '</div></div>';
        }).join("") + '</div>';

    var rightCard = '<div class="bento-card">' +
      '<div class="bento-head"><h3>Kanały SUPLA i tożsamość</h3>' +
        (devObj && devObj.vid ? '<span class="pill mono">VID 0x' + devObj.vid.toString(16) + ' · PID 0x' + (devObj.pid || 0).toString(16) + '</span>' : '') +
      '</div>' +
      rowsHtml +
      (t.truncated ? '<p class="small err">Część diagnostyki nie mieści się w buforze.</p>' : '') +
      '<div class="supla-rename-host"></div>' +
      '</div>';

    return '<div class="bento-2 device-link-grid">' + leftCard + rightCard + '</div>';
  }
  var telemetryPending=false, refreshDeviceList=false;
  function loadDeviceTelemetry() {
    if(!authorized || telemetryPending || statusPending || relayRequestsInFlight)return;
    var epoch=authEpoch, renderList=refreshDeviceList;
    telemetryPending=true;
    refreshDeviceList=false;
    request("/api/devices",{cache:"no-store"}).then(function(r){return r.json();}).then(function(j){
      if(!authorized || epoch!==authEpoch)return;
      var devices=j.devices||[];
      deviceCache=devices;
      if(renderList){
        renderDevices();
      } else {
        confirmRelayReports();
        paintDeviceTelemetry();
      }
    }).catch(function(){
      if(!renderList || epoch!==authEpoch)return;
      $("devices-msg").textContent="Nie udało się pobrać listy. Sprawdź połączenie i odśwież.";
      $("devices-msg").className="msg err";
    }).finally(function(){telemetryPending=false;});
  }

  function loadDevices() {
    refreshDeviceList=true;
    loadDeviceTelemetry();
  }
  var discoveryEpoch = 0, discoveryNode = null, pendingProposal = null, otaCandidate = null, otaOperation = null;
  var discoveryOwner = null;
  function stashMatterCapabilities() {
    var panel=$("matter-capabilities"),home=$("matter-panel-home");
    var btnSlot=$("matter-disc-btn-slot"),dngSlot=$("matter-danger-slot");
    if(btnSlot)btnSlot.innerHTML="";
    if(dngSlot)dngSlot.innerHTML="";
    if(panel.parentElement&&panel.parentElement!==home)home.appendChild(panel);
  }
  function placeMatterCapabilities(card,node) {
    if(node!==discoveryOwner)return;
    card.appendChild($("matter-capabilities"));
  }
  function clearClusterCards() {
    var grid = $("matter-ep-grid");
    if (grid) {
      grid.textContent = "";
      grid.hidden = true;
    }
  }
  function clearProposal() {
    stashMatterCapabilities();
    discoveryOwner = null;
    clearClusterCards();
    $("matter-discovery-result").textContent="";
    $("matter-ota-status").textContent="";
    discoveryNode = null;
    pendingProposal = null;
    otaCandidate = null;
    $("matter-merge-box").hidden = true;
    $("matter-meter-box").hidden = true;
    $("matter-meter-pair").checked=false;
    setOtaOperation(null);
    $("matter-ota-install").disabled = true;
    $("matter-prepare").disabled = true;
    $("matter-backup").disabled = true;
    $("matter-commit").disabled = true;
    $("matter-proposal").textContent = "";
  }
  $("matter-prepare").addEventListener("click", function () {
    var node = discoveryNode, epoch = discoveryEpoch;
    if (node === null) return;
    $("matter-prepare").disabled = true;
    $("matter-commit").disabled = true;
    $("matter-backup").disabled = true;
    pendingProposal = null;
    $("matter-proposal").textContent = "Sprawdzam mapę i zapisuję kopię…";
    var payload={node:node};
    if($("matter-merge").checked)payload.thermohygrometer={
      temperature_endpoint:Number($("matter-temp-ep").value),humidity_endpoint:Number($("matter-hum-ep").value)};
    if($("matter-meter-pair").checked)payload.electricity_meter={
      relay_endpoint:Number($("matter-relay-ep").value),meter_endpoint:Number($("matter-meter-ep").value)};
    post("/api/matter/channels/prepare",payload).then(function (proposal) {
      if (epoch !== discoveryEpoch) return;
      pendingProposal = proposal;
      var kinds = ["","On/Off","Temperatura / wilgotność","Licznik energii"];
      var roles = ["On/Off","temperatura","wilgotność","napięcie","prąd","moc","energia pobrana","energia oddana"];
      var lines = proposal.channels.map(function (channel) {
        return "#" + channel.number + " " + kinds[channel.kind] + (channel.retired ? " · archiwalny, bez nowych pomiarów" : "") + " · " + channel.sources.map(function (source) {
          return roles[source.role] + " EP " + source.ep;
        }).join(", ");
      });
      (proposal.relations || []).forEach(function (relation) {
        lines.push("Powiązanie przekaźnika #" + relation.relay + " z licznikiem #" + relation.meter);
      });
      lines.push(proposal.history_note || "Numery, typy i historia obecnych kanałów zostają. Nowe kanały zaczną zbierać własną historię.");
      $("matter-proposal").textContent = lines.join("\n");
      $("matter-backup").disabled = false;
      $("matter-commit").disabled = false;
    }).catch(function (error) {
      if (epoch === discoveryEpoch) {
        $("matter-proposal").textContent = error.message;
        $("matter-prepare").disabled = false;
      }
    });
  });
  $("matter-backup").addEventListener("click", function () {
    if (!pendingProposal) return;
    download("matter2supla-mapa-kopia.json", JSON.stringify({
      encoding:"hex", mapping:pendingProposal.backup_hex, sha256:pendingProposal.backup_sha256
    },null,2), "application/json");
  });
  $("matter-commit").addEventListener("click", function () {
    if (!pendingProposal || !confirm("Zastosować pokazany plan kanałów i uruchomić bramkę ponownie? Historia nie jest przenoszona między kanałami.")) return;
    var token = pendingProposal.token, epoch = discoveryEpoch;
    $("matter-commit").disabled = true;
    post("/api/matter/channels/commit",{token:token}).then(function (result) {
      if (epoch === discoveryEpoch) $("matter-proposal").textContent = result.message;
    }).catch(function (error) {
      if (epoch === discoveryEpoch) {
        $("matter-proposal").textContent = error.message;
        $("matter-prepare").disabled = false;
      }
    });
  });
  function renderDiscovery(node, epoch, remaining) {
    request("/api/matter/discovery", {cache:"no-store"}).then(function (r) { return r.json(); }).then(function (j) {
      if (epoch !== discoveryEpoch || discoveryOwner !== String(node)) return;
      var box = $("matter-discovery-result");
      if (j.node !== node) {
        clearClusterCards();
        discoveryNode = null;
        $("matter-prepare").disabled = true;
        $("matter-merge-box").hidden = true;
        $("matter-meter-box").hidden = true;
        $("matter-ota-check").disabled = true;
        $("matter-backup").disabled = true;
        $("matter-commit").disabled = true;
        pendingProposal = null;
        $("matter-proposal").textContent = "";
        box.textContent = "Kliknij „Odśwież klastry”, aby odczytać możliwości tego urządzenia.";
        return;
      }
      discoveryNode = j.state === "complete" ? node : null;
      $("matter-prepare").disabled = discoveryNode === null;
      var temps=(j.endpoints||[]).filter(function(ep){return ep.servers.indexOf(1026)>=0});
      var hums=(j.endpoints||[]).filter(function(ep){return ep.servers.indexOf(1029)>=0});
      var canChoosePair = temps.length && hums.length &&
        (temps.length > 1 || hums.length > 1 || temps[0].id !== hums[0].id);
      $("matter-merge-box").hidden=!(discoveryNode && canChoosePair);
      $("matter-merge").checked=false;
      if(discoveryNode && temps.length && hums.length) {
        $("matter-temp-ep").value=temps[0].id;$("matter-hum-ep").value=hums[0].id;
        $("matter-merge").checked=temps.length===1 && hums.length===1 && temps[0].id!==hums[0].id;
      }
      var relays=(j.endpoints||[]).filter(function(ep){return ep.servers.indexOf(6)>=0});
      var meters=(j.endpoints||[]).filter(function(ep){return ep.servers.indexOf(145)>=0});
      $("matter-meter-box").hidden=!(discoveryNode && relays.length && meters.length);
      $("matter-meter-pair").checked=!!(discoveryNode && relays.length===1 && meters.length===1);
      if(relays.length)$("matter-relay-ep").value=relays[0].id;
      if(meters.length)$("matter-meter-ep").value=meters[0].id;
      $("matter-ota-check").disabled=discoveryNode===null||otaOperation!==null;

      var states = {reading:"Odczytuję możliwości…", complete:"Odczytano listy klastrów", incomplete:"Odczyt niepełny", failed:"Urządzenie nie odpowiedziało", capacity_exceeded:"Przekroczono limit diagnostyki"};
      var labels = {3:"Identify",4:"Groups",6:"On/Off",8:"Ściemnianie",29:"Descriptor",40:"BasicInfo",42:"OTA Requestor",47:"PowerSource",48:"GeneralDiag",53:"ThreadDiag",69:"Kontakt",1026:"Temperatura",1029:"Wilgotność",1030:"Obecność",768:"Kolor",513:"Termostat",258:"Osłona okienna",144:"Moc",145:"Energia"};
      var epGrid = $("matter-ep-grid");
      if (epGrid) {
        var eps = j.endpoints || [];
        var devForEp = deviceCache.find(function (x) { return x.node === Number(node); });
        var epSuplaMap = {};
        if (devForEp && devForEp.telemetry && devForEp.telemetry.values) {
          devForEp.telemetry.values.forEach(function (tv) {
            if (tv.endpoint !== undefined && tv.supla_channel !== undefined && epSuplaMap[tv.endpoint] === undefined) {
              epSuplaMap[tv.endpoint] = tv.supla_channel;
            }
          });
        }
        epGrid.hidden = !eps.length;
        epGrid.innerHTML = eps.map(function (ep) {
          var chips = (ep.servers || []).map(function (id) {
            var cls = (id === 6 || id === 47 || id === 144 || id === 145) ? "pwr" : (id === 1026 || id === 1029 || id === 69 || id === 1030) ? "cli" : "sys";
            return '<span class="c-chip ' + cls + '">' + esc((labels[id] ? labels[id] + " " : "") + "(0x" + id.toString(16) + ")") + '</span>';
          }).join("");
          var rightPill = ep.id === 0 ? '<span class="pill">Systemowy</span>'
            : (epSuplaMap[ep.id] !== undefined ? '<span class="pill ok">SUPLA CH ' + esc(epSuplaMap[ep.id]) + '</span>'  : '<span class="pill">Endpoint</span>');
          return '<div class="ep-card"><div class="ep-top"><span class="ep-badge">EP ' + esc(ep.id) + '</span>' + rightPill + '</div><div class="cluster-chips">' + chips + '</div></div>';
        }).join("");
      }
      box.textContent = "Węzeł " + node + " — " + (states[j.state] || j.state) + "\n" +
        (j.endpoints || []).map(function (ep) {
          return "EP " + ep.id + ": " + ep.servers.map(function (id) {
            return (labels[id] ? labels[id] + " " : "") + "(0x" + id.toString(16) + ")";
          }).join(", ");
        }).join("\n");
      var fields = {voltage_mv:"Napięcie [mV]",active_current_ma:"Prąd czynny [mA]",
        active_power_mw:"Moc czynna [mW]",imported_mwh:"Energia pobrana [mWh]",
        exported_mwh:"Energia oddana [mWh]",power_mode:"Tryb pomiaru",
        power_features:"FeatureMap mocy",energy_features:"FeatureMap energii"};
      (j.electrical || []).forEach(function (entry) {
        var readings = Object.keys(fields).filter(function (key) {
          return Object.prototype.hasOwnProperty.call(entry,key);
        }).map(function (key) {
          var value = entry[key];
          return fields[key] + ": " + (value === null ? "brak wartości" : value === false ? "błąd odczytu" : value);
        });
        if (readings.length) box.textContent += "\nEP " + entry.endpoint + " — " + readings.join(" · ");
      });
      if (j.electrical_truncated) box.textContent += "\nPrzekroczono limit endpointów pomiarowych.";
      if (j.state === "reading" && remaining > 0) setTimeout(function () {
        if (epoch === discoveryEpoch) renderDiscovery(node, epoch, remaining - 1);
      }, 2000);
    }).catch(function (error) {
      if (epoch === discoveryEpoch) $("matter-discovery-result").textContent = error.message;
    });
  }
  function setOtaOperation(operation) {
    otaOperation=operation;
    var button=$("matter-ota-check");
    button.disabled=discoveryNode===null||operation!==null;
    if(isV6Page&&$("matter-ota-check-lbl"))$("matter-ota-check-lbl").textContent=operation==="check"?"Sprawdzam…":"Sprawdź firmware";
    else button.textContent=operation==="check"?"Sprawdzam…":"Sprawdź firmware";
    button.setAttribute("aria-busy",operation==="check"?"true":"false");
    var cancelBtn=$("matter-ota-cancel");
    if(cancelBtn)cancelBtn.hidden=operation===null;
    if(operation===null){var prog=$("matter-ota-progress");if(prog)prog.hidden=true;}
  }
  function formatMatterVersion(ver, str) {
    if (str) return str;
    if (typeof ver !== "number" || !Number.isFinite(ver)) return String(ver);
    var v = ver >>> 0;
    var maj = (v >>> 24) & 255, min = (v >>> 16) & 255, pat = v & 65535;
    if (maj >= 1 && maj <= 99 && min <= 99 && pat <= 9999) return maj + "." + min + "." + pat + " (" + v + ")";
    return String(ver);
  }
  function pollOta(node,epoch,remaining) {
    request("/api/matter/ota?node="+node,{cache:"no-store"}).then(function(r){if(!r.ok)throw Error("Błąd odczytu OTA");return r.json()}).then(function(j){
      if(epoch!==discoveryEpoch || node!==discoveryNode)return;
      otaCandidate=j.state==="available"?j:null;
      if(isV6Page){
        var offer=j.state==="available"&&(j.available_version_string||
          (j.available_version!==undefined?formatMatterVersion(j.available_version):""));
        if(offer)knownDeviceUpdates.set(node,offer);
        else knownDeviceUpdates.delete(node);
        var badge=document.querySelector('.dev-card[data-node="'+node+'"] .dev-ota-summary');
        setOtaBadge(badge,offer);
        updateDeviceSummaryAndChips();
      }
      $("matter-ota-install").disabled=!otaCandidate;
      var active=j.state==="waiting"||j.state==="authorized"||j.state==="downloading"||j.state==="transferring"||j.state==="downloaded"||j.state==="applying";
      var labels={idle:"Aktualizacja nie była sprawdzana",waiting:"Oczekiwanie na urządzenie i katalog DCL…",up_to_date:"Masz już najnowszą wersję firmware.",available:"Dostępna aktualizacja",authorized:"Zezwolono na jedną aktualizację. Oczekiwanie na zapytanie urządzenia…",downloading:"Pobieranie obrazu firmware z serwera producenta (HTTPS)…",transferring:"Wysyłanie firmware do urządzenia (Thread/BDX)…",downloaded:"Przesłano obraz. Oczekiwanie na potwierdzenie instalacji przez urządzenie…",applying:"Urządzenie wgrywa aktualizację i uruchamia się ponownie…",applied:"Aktualizacja zakończona pomyślnie! Odczytaj ponownie klastry, aby potwierdzić nową wersję.",failed:"Aktualizacja przerwana",no_confirmed_update:"Nie otrzymano potwierdzonej propozycji. Może nie być aktualizacji albo urządzenie lub katalog nie odpowiedziały."};
      var progressLine="";
      var prog=$("matter-ota-progress"), progressBox=$("matter-ota-progress-box");
      if(progressBox)progressBox.hidden=j.state!=="transferring";
      if(j.state==="transferring"||j.state==="downloaded"||j.state==="applying"||j.state==="applied"){
        var pct=j.percent!==undefined?j.percent:(j.state==="applied"||j.state==="downloaded"||j.state==="applying"?100:0);
        progressLine="\nPostęp: "+pct+"%"+(j.bytes_sent!==undefined&&j.image_bytes?" ("+j.bytes_sent+" / "+j.image_bytes+" B)":"");
        if(prog){prog.hidden=!!progressBox;prog.value=pct;}
        if(progressBox){
          $("matter-ota-progress-fill").style.width=Math.max(0,Math.min(100,pct))+"%";
          $("matter-ota-progress-meta").textContent=progressLine.slice("\nPostęp: ".length);
        }
      }else if(j.state==="downloading"){
        if(prog){prog.hidden=!!progressBox;prog.removeAttribute("value");}
      }else if(prog){prog.hidden=true;}
      var curEl=$("matter-ota-cur-ver"), curSub=$("matter-ota-cur-sub"), avEl=$("matter-ota-avail-ver"), avSub=$("matter-ota-avail-sub"), avCard=$("matter-ota-avail-card"), badgeEl=$("matter-ota-badge"), stp=$("matter-ota-stepper"), stepPill=$("matter-ota-step-pill"), instLbl=$("matter-ota-install-lbl");
      if(curEl){
        var curStr=j.current_version_string||(j.current_version!==undefined?formatMatterVersion(j.current_version):null);
        curEl.textContent=curStr?(curStr.indexOf("v")===0?curStr:"v"+curStr):"—";
      }
      if(curSub)curSub.textContent=j.current_version!==undefined?String(j.current_version):"—";
      var availVer=j.available_version!==undefined?j.available_version:j.latest_version;
      var availStr=j.available_version_string||j.latest_version_string;
      if(avEl){
        var stA=j.state||"idle";
        avEl.textContent=j.state==="available"&&availVer!==undefined?("v"+(availStr||formatMatterVersion(availVer))):(stA==="up_to_date"||stA==="applied"?"Aktualna":"—");
        if(avEl.style)avEl.style.color=j.state==="available"?"var(--amber)":(stA==="up_to_date"||stA==="applied")?"var(--accent)":"";
      }
      if(avSub){
        avSub.textContent=j.state==="available"&&j.image_bytes?(Math.round(j.image_bytes/1024)+" KB · MainNet"):(j.catalog||"CSA DCL MainNet");
      }
      if(instLbl){
        instLbl.textContent=j.state==="available"&&availStr?("Zainstaluj v"+availStr):"Zainstaluj";
      }
      if(avCard){
        var stC=j.state||"idle";
        avCard.className="ota-ver-card"+(stC==="available"?" highlight":(stC==="up_to_date"||stC==="applied")?" up2date":"");
      }
      if(badgeEl){
        var st=j.state||"idle";
        badgeEl.className="pill "+(st==="available"?"warn":(st==="up_to_date"||st==="applied")?"ok":st==="failed"?"err":"");
        badgeEl.textContent=st==="available"?"Nowa wersja":st==="up_to_date"||st==="applied"?"Aktualne":st==="transferring"?(Number(j.percent||0)+"%"):st==="failed"?"Błąd":st==="waiting"?"Sprawdzanie…":"Gotowe";
      }
      if(stp && stp.querySelectorAll){
        var st2=j.state||"idle";
        var s1=st2==="waiting"?"active":(st2!=="idle"&&st2!=="failed"?"done":"");
        var s2=st2==="available"?"active":(st2==="authorized"||st2==="downloading"||st2==="transferring"||st2==="downloaded"||st2==="applying"||st2==="applied"?"done":"");
        var s3=(st2==="downloading"||st2==="transferring"||st2==="downloaded"||st2==="applying")?"active":(st2==="applied"?"done":"");
        var smap={"1":s1,"2":s2,"3":s3};
        Array.prototype.forEach.call(stp.querySelectorAll(".ota-step,.ota-tl-item"),function(el){
          var k=el.getAttribute("data-step"), c=smap[k]||"";
          var baseCls=el.classList&&el.classList.contains("ota-tl-item")?"ota-tl-item":"ota-step";
          el.className=baseCls+(c?" "+c:"");
          var numSp=el.querySelector?el.querySelector(".num"):null;
          if(numSp)numSp.textContent=c==="done"?"✓":k;
        });
        if(stepPill){
          stepPill.textContent=st2==="transferring"?(Number(j.percent||0)+"%"):("Krok "+(s3==="done"?3:s2==="done"?3:s1==="done"?2:1)+"/3");
        }
      }
      var cancelBtn=$("matter-ota-cancel");
      if(cancelBtn)cancelBtn.hidden=!active;
      var otaStatusText=labels[j.state]||j.state;
      if(isV6Page){
        if(j.state==="idle")otaStatusText="Kliknij „Sprawdź firmware”, aby zapytać urządzenie i katalog CSA DCL MainNet (bez skanowania klastrów).";
        if(j.state==="waiting")otaStatusText="Oczekiwanie na odpowiedź urządzenia i katalogu CSA DCL…";
        if(j.state==="available"&&availStr)otaStatusText="Znaleziono nową wersję: v"+availStr+
          (j.image_bytes?" ("+Math.round(j.image_bytes/1024)+" KB)":"")+". Wymaga Twojego potwierdzenia.";
        if(j.state==="transferring")otaStatusText="Wysyłanie obrazu przez Thread BDX… Nie odłączaj zasilania urządzenia.";
        if($("matter-ota-avail-label"))$("matter-ota-avail-label").textContent=j.state==="available"?"Dostępna w DCL":"Status w DCL";
      }
      $("matter-ota-status").textContent=otaStatusText+
        (j.error?"\nBłąd: "+j.error:"")+
        (isV6Page ? "" : progressLine+
        (j.current_version!==undefined?"\nObecnie: "+formatMatterVersion(j.current_version,j.current_version_string):"")+
        (j.available_version!==undefined?"\nNowa wersja: "+formatMatterVersion(j.available_version,j.available_version_string)+" · "+(j.image_bytes?j.image_bytes+" B":"rozmiar niepodany"):"")+
        "\nŹródło: "+j.catalog);
      if(active){
        if(remaining>0){
          setTimeout(function(){if(epoch===discoveryEpoch)pollOta(node,epoch,remaining-1)},3000);
          return;
        }
        $("matter-ota-status").textContent="Nie udało się potwierdzić wyniku w wyznaczonym czasie.";
      }
      setOtaOperation(null);
    }).catch(function(e){finishOtaError(node,epoch,e);});
  }
  function finishOtaError(node,epoch,error) {
    if(epoch!==discoveryEpoch||node!==discoveryNode)return;
    $("matter-ota-status").textContent=error.message;
    setOtaOperation(null);
  }
  $("matter-ota-check").addEventListener("click",function(){
    if(discoveryNode===null||otaOperation!==null)return;
    var node=discoveryNode,epoch=discoveryEpoch;
    setOtaOperation("check");
    otaCandidate=null;$("matter-ota-install").disabled=true;
    $("matter-ota-status").textContent="Zlecam sprawdzenie aktualizacji…";
    post("/api/matter/ota",{node:node,action:"check"}).then(function(){
      if(epoch===discoveryEpoch)pollOta(node,epoch,40);
    }).catch(function(e){finishOtaError(node,epoch,e);});
  });
  $("matter-ota-install").addEventListener("click",function(){
    if(!otaCandidate || discoveryNode!==otaCandidate.node || otaOperation!==null)return;
    var candidate=otaCandidate,node=discoveryNode,epoch=discoveryEpoch;
    if(!confirm("Zaktualizować firmware urządzenia do "+(candidate.available_version_string||candidate.available_version)+"? Funkcja testowa: pełna instalacja nie była jeszcze sprawdzona na tym urządzeniu. Pozostaw zasilanie bramki i urządzenia oraz wybudź czujnik. Po zakończeniu trzeba ponownie odczytać wersję firmware."))return;
    setOtaOperation("install");
    $("matter-ota-install").disabled=true;otaCandidate=null;
    post("/api/matter/ota",{node:node,action:"install",version:candidate.available_version}).then(function(){
      if(epoch===discoveryEpoch)pollOta(node,epoch,600);
    }).catch(function(e){finishOtaError(node,epoch,e);});
  });
  if($("matter-replace-btn"))$("matter-replace-btn").addEventListener("click",function(){
    if(discoveryNode===null)return;
    var oldNode=Number($("matter-replace-old")?$("matter-replace-old").value:0);
    if(!oldNode||oldNode===discoveryNode){$("matter-replace-msg").textContent="Wybierz inne (stare) urządzenie do zastąpienia.";return;}
    if(!confirm("Przejąć kanały SUPLA z node "+oldNode+" na node "+discoveryNode+"? Bramka zapisze nową mapę i uruchomi się ponownie."))return;
    $("matter-replace-msg").textContent="Podmieniam właściciela kanałów SUPLA…";
    post("/api/device/replace",{old_node:oldNode,new_node:discoveryNode}).then(function(j){
      $("matter-replace-msg").textContent=j.message||"Zapisano podmianę. Restart bramki…";
      $("matter-replace-msg").className="msg ok";
    }).catch(function(e){
      $("matter-replace-msg").textContent=e.message||"Nie udało się podmienić kanałów.";
      $("matter-replace-msg").className="msg err";
    });
  });
  if($("matter-ota-cancel"))$("matter-ota-cancel").addEventListener("click",function(){
    if(discoveryNode===null)return;
    var node=discoveryNode;
    discoveryEpoch++;
    setOtaOperation(null);
    $("matter-ota-install").disabled=true;otaCandidate=null;
    $("matter-ota-status").textContent="Anulowano oczekiwanie na aktualizację.";
    post("/api/matter/ota",{node:node,action:"cancel"}).catch(function(){});
  });
  var openDevices={}, activeDeviceSubtab={}, deviceFilter="all";
  function deviceIsOnline(d) {
    var t = d && d.telemetry;
    if (!t) return false;
    if (t.subscription_active === true) return true;
    if (typeof t.last_report_age_s === "number" && t.last_report_age_s >= 0 && t.last_report_age_s < 3600) return true;
    if (t.thread && typeof t.thread.last_heard_s === "number" && t.thread.last_heard_s >= 0 && t.thread.last_heard_s < 3600) return true;
    return false;
  }
  function deviceIsRelay(d) {
    return !!(d && d.telemetry && (d.telemetry.values || []).some(function (v) { return v.kind === "onoff"; }));
  }
  function devicePrimaryRelay(d) {
    if (!d || !d.telemetry) return null;
    return (d.telemetry.values || []).find(function (v) { return v.kind === "onoff" && v.valid && (v.value === 0 || v.value === 1); }) || null;
  }
  function deviceRssi(d) {
    var th = d && d.telemetry && d.telemetry.thread;
    return th && typeof th.average_rssi_dbm === "number" ? th.average_rssi_dbm : null;
  }
  function deviceSubtitleMarkup(d) {
    var parts = [];
    var vm = [d.vendor, d.model].filter(Boolean).join(" ").trim();
    if (vm) parts.push('<span>' + esc(vm) + '</span>');
    parts.push('<span class="dev-mono mono">node ' + esc(d.node) + '</span>');
    if (d.sw_version) {
      parts.push('<span class="dev-mono mono">v' + esc(d.sw_version) + '</span>');
    } else if (d.vid) {
      parts.push('<span class="dev-mono mono">VID 0x' + d.vid.toString(16) + ' / PID 0x' + (d.pid || 0).toString(16) + '</span>');
    }
    var rssi = deviceRssi(d);
    if (rssi !== null) parts.push('<span>' + rssi + ' dBm</span>');
    return parts.join('<span>·</span>');
  }
  function deviceInlineMetrics(d) {
    var t = d.telemetry || {}, vals = t.values || [], chips = [];
    var fmt = function (n, digits) { return Number(n).toLocaleString("pl-PL", { maximumFractionDigits: digits }); };
    var order = ["active_power", "current", "voltage", "imported_energy", "temperature", "humidity", "battery"];
    vals.slice().sort(function (a, b) {
      var ia = order.indexOf(a.kind), ib = order.indexOf(b.kind);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).forEach(function (v) {
      if (!v.valid || typeof v.value !== "number" || !isFinite(v.value)) return;
      if (v.kind === "active_power") chips.push('<div class="metric-chip"><span>Moc:</span><b>' + esc(fmt(v.value, 1)) + ' W</b></div>');
      else if (v.kind === "current") chips.push('<div class="metric-chip"><span>Prąd:</span><b>' + esc(fmt(v.value, 3)) + ' A</b></div>');
      else if (v.kind === "voltage") chips.push('<div class="metric-chip"><span>Napięcie:</span><b>' + esc(fmt(v.value, 1)) + ' V</b></div>');
      else if (v.kind === "imported_energy") {
        var et = energyText(v.raw) || (fmt(v.value, 2) + " kWh");
        chips.push('<div class="metric-chip"><span>Energia:</span><b>' + esc(et) + '</b></div>');
      }
      else if (v.kind === "temperature") chips.push('<div class="metric-chip"><span>Temp:</span><b>' + esc(fmt(v.value, 1)) + ' °C</b></div>');
      else if (v.kind === "humidity") chips.push('<div class="metric-chip"><span>Wilg.:</span><b>' + esc(fmt(v.value, 0)) + ' %</b></div>');
      else if (v.kind === "battery") chips.push('<div class="metric-chip"><span>Bateria:</span><b>' + esc(fmt(v.value, 0)) + ' %</b></div>');
    });
    if (!chips.length && d.telemetry) {
      var r = devicePrimaryRelay(d);
      if (r) chips.push('<div class="metric-chip"><span>Stan:</span><b>' + (r.value === 1 ? 'Włączone' : 'Wyłączone') + '</b></div>');
    }
    return chips.slice(0, 4).join("");
  }
  function setOtaBadge(badge, offer) {
    if (!badge) return;
    badge.textContent = offer ? "OTA " + offer : "";
    badge.hidden = !offer;
  }
  function updateDeviceSummaryAndChips() {
    var sum = $("device-summary"), chips = $("device-filter-chips");
    var total = deviceCache.length;
    var online = deviceCache.filter(deviceIsOnline).length;
    var relays = deviceCache.filter(deviceIsRelay).length;
    var sensors = total - relays;
    var updates = deviceCache.filter(function(d){return knownDeviceUpdates.has(d.node);}).length;
    if (sum) {
      sum.innerHTML =
        '<div class="dev-mini mini-stat"><div><small>Wszystkie urządzenia</small><strong>' + total + '</strong></div><span class="pill">Matter</span></div>' +
        '<div class="dev-mini mini-stat"><div><small>Online</small><strong style="color:var(--accent)">' + online + ' / ' + total + '</strong></div><span class="dot' + (online ? ' live' : '') + '"></span></div>' +
        '<div class="dev-mini mini-stat"><div><small>Routery Thread (sieciowe)</small><strong>' + relays + '</strong></div><span class="dev-pill">mesh</span></div>' +
        '<div class="dev-mini mini-stat"><div><small>Dostępne aktualizacje OTA</small><strong style="color:var(--amber)">' +
          updates + '</strong></div><span class="pill' + (updates ? ' warn">do wgrania' : '">sprawdź OTA') + '</span></div>';
    }
    if (chips) {
      var defs = [["all","Wszystkie ("+total+")"],["online","Online ("+online+")"],["relay","Sieciowe ("+relays+")"],["sensor","Bateryjne ("+sensors+")"],["ota","Aktualizacja OTA ("+updates+")"]];
      chips.innerHTML = defs.map(function (c) {
        return '<button type="button" class="dev-chip chip' + (deviceFilter === c[0] ? ' active' : '') + '" data-df="' + c[0] + '">' + c[1] + '</button>';
      }).join("");
      if (chips.querySelectorAll) Array.prototype.forEach.call(chips.querySelectorAll(".dev-chip"), function (b) {
        b.addEventListener("click", function () { deviceFilter = b.getAttribute("data-df"); renderDevices(); });
      });
    }
  }
  function populateReplaceSelect(currentNode) {
    var sel = $("matter-replace-old"), btn = $("matter-replace-btn"), typePill = $("matter-replace-type-pill");
    if (!sel) return;
    var cur = deviceCache.find(function (d) { return d.node === Number(currentNode); });
    var tgt = $("matter-replace-target");
    if (tgt) tgt.innerHTML = '<strong>' + esc(cur && cur.name ? cur.name : "Urządzenie") + '</strong> <span class="dev-mono mono" style="color:var(--muted)">(node ' + esc(currentNode) + ')</span>';
    var curIsRelay = deviceIsRelay(cur);
    if (typePill) typePill.textContent = curIsRelay ? "Przekaźniki" : "Czujniki";
    var compat = deviceCache.filter(function (d) {
      return d.node !== Number(currentNode) && deviceIsRelay(d) === curIsRelay;
    });
    if (!compat.length) {
      sel.innerHTML = '<option value="">Brak innego urządzenia tego typu</option>';
      if (btn) btn.disabled = true;
      return;
    }
    if (btn) btn.disabled = false;
    sel.innerHTML = '<option value="">Wybierz stare urządzenie…</option>' +
      compat.map(function (d) {
        return '<option value="' + d.node + '">' + esc(d.name || "Urządzenie") + ' (node ' + d.node + ')</option>';
      }).join("");
  }
  function showMatterPanelForTab(host, node, tab) {
    var panel = $("matter-capabilities");
    if (!panel || !host) return;
    var sDisc = $("matter-section-discovery"), sOta = $("matter-section-ota"), sRep = $("matter-section-replace");
    if (sDisc) sDisc.hidden = (tab !== "advanced");
    if (sOta) sOta.hidden = (tab !== "ota");
    if (sRep) sRep.hidden = (tab !== "advanced");
    panel.open = true;
    host.appendChild(panel);
    if (tab === "advanced" && host.parentElement) {
      var btnSlot = $("matter-disc-btn-slot"), dngSlot = $("matter-danger-slot");
      var scanBtn = host.parentElement.querySelector ? host.parentElement.querySelector(".scan-dev") : null;
      var dngZone = host.parentElement.querySelector ? host.parentElement.querySelector(".dev-danger-zone") : null;
      if (btnSlot) { btnSlot.innerHTML = ""; if (scanBtn && btnSlot.appendChild) btnSlot.appendChild(scanBtn); }
      if (dngSlot) { dngSlot.innerHTML = ""; if (dngZone && dngSlot.appendChild) dngSlot.appendChild(dngZone); }
    }
  }
  function renderDevices() {
    stashMatterCapabilities();
    if (!isV6Page) {
      Array.prototype.forEach.call(document.querySelectorAll("details.device"), function (el) { openDevices[el.getAttribute("data-node")] = el.open; });
      $("devices-msg").textContent = "";
      var q0 = $("device-search").value.toLocaleLowerCase("pl").trim();
      var list0 = deviceCache.filter(function (d) { return (String(d.name || "") + " " + d.node).toLocaleLowerCase("pl").indexOf(q0) >= 0; });
      list0.sort(function (a, b) { return $("device-sort").value === "name" ? String(a.name).localeCompare(String(b.name), "pl") : a.node - b.node; });
      if (!list0.length) {
        $("devices").innerHTML = '<div class="empty">' + (q0 ? 'Brak urządzeń pasujących do wyszukiwania.' : 'Jeszcze tu pusto. Dodaj pierwsze urządzenie Matter.') + '</div>';
        return;
      }
      $("devices").innerHTML = list0.map(function (d) {
        return '<details class="device" data-node="' + d.node + '"' + (openDevices[d.node] ? ' open' : '') + '>' +
          '<summary class="head"><span>' + esc(d.name || "Urządzenie") + '</span><span class="node-tag">node ' + d.node + ' · rozwiń</span></summary>' +
          '<div class="meta">' + (d.vid ? "Vendor 0x" + d.vid.toString(16) + " / Product 0x" + (d.pid || 0).toString(16) : "Producent: brak danych") + '</div>' +
          '<div class="device-live" data-live-node="' + d.node + '">' + liveMarkup(d.telemetry, d.node) + '</div>' +
          '<div class="actions">' +
            '<input class="dev-name" type="text" maxlength="39" aria-label="Nazwa urządzenia node ' + d.node + '" value="' + esc(d.name || "") + '">' +
            '<button class="btn small-btn save-dev">Zapisz</button>' +
            '<button class="btn small-btn scan-dev">Sprawdź klastry</button>' +
            '<button class="btn small-btn ota-dev">Firmware OTA</button>' +
            '<button class="btn small-btn danger del-dev">Usuń z bramki</button>' +
          '</div></details>';
      }).join("");
      Array.prototype.forEach.call(document.querySelectorAll(".device"), function (el) {
        var node = el.getAttribute("data-node");
        placeMatterCapabilities(el, node);
        el.addEventListener("toggle", function () {
          openDevices[node] = el.open;
          if (el.open && !el.querySelector(".live-values")) loadDeviceTelemetry();
        });
        el.querySelector(".save-dev").addEventListener("click", function () {
          if (!el.querySelector("input.dev-name").value.trim()) { toast("Nazwa urządzenia nie może być pusta."); return; }
          post("/api/device/rename", { node: Number(node), name: el.querySelector("input.dev-name").value })
            .then(function (j) { if (j.ok) { loadDevices(); toast("Zapisano nazwę urządzenia."); } else toast(j.message || "Nie zapisano nazwy."); }).catch(function () { toast("Brak odpowiedzi bramki."); });
        });
        el.querySelector(".ota-dev").addEventListener("click", function () {
          var epoch = ++discoveryEpoch;
          clearProposal();
          discoveryOwner = node;
          discoveryNode = Number(node);
          var device = deviceCache.find(function (d) { return d.node === Number(node); });
          $("matter-capabilities-heading").textContent = "Firmware OTA · " + (device && device.name ? device.name : "node " + node);
          $("matter-capabilities").open = true;
          placeMatterCapabilities(el, node);
          setOtaOperation(null);
          $("matter-ota-status").textContent = "Odczytuję stan aktualizacji…";
          pollOta(Number(node), epoch, 0);
          if ($("matter-ota-check") && $("matter-ota-check").scrollIntoView) $("matter-ota-check").scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
        el.querySelector(".scan-dev").addEventListener("click", function () {
          var epoch = ++discoveryEpoch;
          clearProposal();
          discoveryOwner = node;
          var device = deviceCache.find(function (d) { return d.node === Number(node); });
          $("matter-capabilities-heading").textContent = "Możliwości Matter · " + (device && device.name ? device.name : "node " + node);
          $("matter-capabilities").open = true;
          placeMatterCapabilities(el, node);
          $("matter-discovery-result").textContent = "Zlecam odczyt klastrów…";
          post("/api/matter/discovery", { node: Number(node) }).then(function () {
            renderDiscovery(Number(node), epoch, 31);
          }).catch(function (error) {
            if (epoch === discoveryEpoch) $("matter-discovery-result").textContent = error.message;
          });
        });
        el.querySelector(".del-dev").addEventListener("click", function () {
          if (!confirm("Usunąć urządzenie (node " + node + ") z bramki Matter? Jeśli zechcesz je dodać ponownie, trzeba będzie je sparować.")) return;
          post("/api/device/remove", { node: Number(node) }).then(function (j) {
            if (!j.ok) alert(j.message || "Błąd usuwania");
            loadDevices(); tick();
          }).catch(function () { toast("Nie udało się zlecić usunięcia urządzenia."); });
        });
      });
      return;
    }
    $("devices-msg").textContent = "";
    updateDeviceSummaryAndChips();
    var query = $("device-search").value.toLocaleLowerCase("pl").trim();
    var list = deviceCache.filter(function (d) {
      if (deviceFilter === "online" && !deviceIsOnline(d)) return false;
      if (deviceFilter === "relay" && !deviceIsRelay(d)) return false;
      if (deviceFilter === "sensor" && deviceIsRelay(d)) return false;
      if (deviceFilter === "ota" && !knownDeviceUpdates.has(d.node)) return false;
      return (String(d.name || "") + " " + String(d.vendor || "") + " " + String(d.model || "") + " " + d.node).toLocaleLowerCase("pl").indexOf(query) >= 0;
    });
    var sortBy = $("device-sort").value;
    list.sort(function (a, b) {
      if (sortBy === "name") return String(a.name).localeCompare(String(b.name), "pl");
      if (sortBy === "rssi") return (deviceRssi(b) ?? -999) - (deviceRssi(a) ?? -999);
      return a.node - b.node;
    });
    if (!list.length) {
      $("devices").innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">' + (query || deviceFilter !== "all" ? 'Brak urządzeń pasujących do filtra.' : 'Jeszcze tu pusto. Dodaj pierwsze urządzenie Matter.') + '</div>';
      return;
    }
    $("devices").innerHTML = list.map(function (d) {
      var isOpen = !!openDevices[d.node];
      var tab = activeDeviceSubtab[d.node] || "overview";
      var online = deviceIsOnline(d);
      var relay = devicePrimaryRelay(d);
      var isRelay = deviceIsRelay(d);
      var isClimate = !isRelay && d.telemetry && (d.telemetry.values || []).some(function (v) { return v.kind === "temperature" || v.kind === "humidity"; });
      var iconCls = isRelay ? "plug" : isClimate ? "climate" : "contact";
      var iconSvg = isRelay
        ? '<svg viewBox="0 0 24 24"><path d="M12 2v6m-4-4v4m8-4v4M6 8h12v4a6 6 0 0 1-12 0V8Zm6 10v4"/></svg>'
        : isClimate
        ? '<svg viewBox="0 0 24 24"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0Z"/></svg>'
        : '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="16" rx="1.5"/><rect x="14" y="4" width="6" height="16" rx="1.5"/></svg>';
      var switchHtml = relay
        ? '<button type="button" class="dev-switch switch' + (relay.value === 1 ? ' on' : '') + '" data-quick-ep="' + relay.endpoint + '" title="Przełącz przekaźnik" aria-label="Przełącz przekaźnik" aria-pressed="' + (relay.value === 1 ? 'true' : 'false') + '"' + (relayPending[d.node + ':' + relay.endpoint] ? ' disabled' : '') + '></button>'
        : '';
      return '<div class="dev-card' + (isOpen ? ' open' : '') + (online ? '' : ' offline') + '" data-node="' + d.node + '">' +
        '<div class="dev-header">' +
          '<div class="dev-id">' +
            '<div class="dev-icon ' + iconCls + '">' + iconSvg + '</div>' +
            '<div class="dev-title-wrap">' +
              '<div class="dev-name-row"><span class="dev-title dev-name">' + esc(d.name || "Urządzenie") + '</span><span class="dev-pill pill dev-online-pill ' + (online ? 'ok' : 'err') + '">' + (online ? 'Online' : 'Offline') + '</span><span class="pill warn dev-ota-summary"' +
                (knownDeviceUpdates.has(d.node) ? '>OTA ' + esc(knownDeviceUpdates.get(d.node)) : ' hidden>') + '</span></div>' +
              '<div class="dev-sub">' + deviceSubtitleMarkup(d) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="dev-metrics">' + deviceInlineMetrics(d) + '</div>' +
          '<div class="dev-quick">' +
            switchHtml +
            '<button type="button" class="btn sm ghost identify-dev" title="Mignij diodą (Identify 10 s)">Lokalizuj</button>' +
            '<svg class="dev-chevron chevron" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>' +
          '</div>' +
        '</div>' +
        (isOpen ? (
          '<div class="dev-body">' +
            '<div class="dev-subtabs subtabs">' +
              '<button type="button" class="dev-subtab subtab' + (tab === 'overview' ? ' active' : '') + '" data-subtab="overview">Łącze, SUPLA i nazwa</button>' +
              '<button type="button" class="dev-subtab subtab' + (tab === 'ota' ? ' active' : '') + '" data-subtab="ota">Firmware OTA</button>' +
              '<button type="button" class="dev-subtab subtab' + (tab === 'advanced' ? ' active' : '') + '" data-subtab="advanced">Klastry, SUPLA i podmiana</button>' +
            '</div>' +
            (tab === 'overview' ? (
              '<div class="device-live" data-live-node="' + d.node + '">' + liveMarkup(d.telemetry, d.node) + '</div>' +
              '<div class="dev-rename-bar rename-inline">' +
                '<input class="dev-name" type="text" maxlength="39" aria-label="Nazwa urządzenia node ' + d.node + '" value="' + esc(d.name || "") + '" placeholder="Nazwa urządzenia…">' +
                '<button type="button" class="btn sm primary save-dev">Zapisz nazwę</button>' +
              '</div>'
            ) : '') +
            (tab === 'ota' ? '<div class="matter-slot-ota"></div>' : '') +
            (tab === 'advanced' ? (
              '<button type="button" class="btn sm scan-dev">Odśwież klastry</button>' +
              '<div class="matter-slot-adv"></div>' +
              '<div class="dev-danger-zone danger-zone">' +
                '<div><strong style="font-size:12.5px;color:var(--red)">Usuń urządzenie z bramki</strong><div class="danger-detail">Rozparowuje węzeł Matter (wymaga ponownego QR).</div></div>' +
                '<button type="button" class="btn sm danger del-dev">Usuń</button>' +
              '</div>'
            ) : '') +
          '</div>'
        ) : '') +
      '</div>';
    }).join("");

    Array.prototype.forEach.call(document.querySelectorAll(".dev-card"), function (card) {
      var node = card.getAttribute("data-node"), numNode = Number(node);
      var tab = activeDeviceSubtab[node] || "overview";

      card.querySelector(".dev-header").addEventListener("click", function () {
        openDevices[node] = !openDevices[node];
        activeDeviceSubtab[node] = "overview";
        if (!openDevices[node] && discoveryOwner === node) {
          ++discoveryEpoch;
          clearProposal();
        }
        renderDevices();
        if (openDevices[node]) loadDeviceTelemetry();
      });

      var sw = card.querySelector(".dev-switch");
      if (sw) sw.addEventListener("click", function (e) {
        e.stopPropagation();
        var ep = Number(sw.getAttribute("data-quick-ep"));
        var d = deviceCache.find(function (x) { return x.node === numNode; });
        var r = devicePrimaryRelay(d);
        if (r) controlRelay(numNode, ep, r.value !== 1);
      });

      var idBtn = card.querySelector(".identify-dev");
      if (idBtn) idBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        post("/api/device/identify", { node: numNode, seconds: 10 })
          .then(function (j) { toast(j.message || "Wysłano Identify (miga 10 s)."); })
          .catch(function (err) { toast(err.message || "Nie udało się wysłać Identify."); });
      });

      Array.prototype.forEach.call(card.querySelectorAll(".dev-subtab"), function (btn) {
        btn.addEventListener("click", function () {
          var nextTab = btn.getAttribute("data-subtab");
          activeDeviceSubtab[node] = nextTab;
          if (nextTab === "ota") {
            Object.keys(activeDeviceSubtab).forEach(function (k) {
              if (k !== node && (activeDeviceSubtab[k] === "ota" || activeDeviceSubtab[k] === "advanced")) activeDeviceSubtab[k] = "overview";
            });
            var epoch = ++discoveryEpoch;
            clearProposal();
            discoveryOwner = node;
            discoveryNode = numNode;
            populateReplaceSelect(node);
            var dev = deviceCache.find(function (d) { return d.node === numNode; });
            $("matter-capabilities-heading").textContent = "Firmware OTA · " + (dev && dev.name ? dev.name : "node " + node);
            setOtaOperation(null);
            $("matter-ota-status").textContent = "Odczytuję stan aktualizacji…";
            renderDevices();
            pollOta(numNode, epoch, 0);
            return;
          }
          if (nextTab === "advanced") {
            var advEpoch = ++discoveryEpoch;
            Object.keys(activeDeviceSubtab).forEach(function (k) {
              if (k !== node && (activeDeviceSubtab[k] === "ota" || activeDeviceSubtab[k] === "advanced")) activeDeviceSubtab[k] = "overview";
            });
            if (discoveryOwner !== node) {
              clearProposal();
              discoveryOwner = node;
              discoveryNode = numNode;
            }
            populateReplaceSelect(node);
            var dev2 = deviceCache.find(function (d) { return d.node === numNode; });
            $("matter-capabilities-heading").textContent = "Klastry, SUPLA i podmiana · " + (dev2 && dev2.name ? dev2.name : "node " + node);
            renderDevices();
            renderDiscovery(numNode, advEpoch, 0);
            return;
          }
          renderDevices();
        });
      });

      if (openDevices[node]) {
        mountRenameBar(card);
        if (tab === "ota" && discoveryOwner === node) showMatterPanelForTab(card.querySelector(".matter-slot-ota"), node, "ota");
        if (tab === "advanced" && discoveryOwner === node) showMatterPanelForTab(card.querySelector(".matter-slot-adv"), node, "advanced");
      }

      var saveBtn = card.querySelector(".save-dev");
      if (saveBtn) saveBtn.addEventListener("click", function () {
        var inp = card.querySelector("input.dev-name");
        if (!inp || !inp.value.trim()) { toast("Nazwa urządzenia nie może być pusta."); return; }
        post("/api/device/rename", { node: numNode, name: inp.value })
          .then(function (j) { if (j.ok) { loadDevices(); toast("Zapisano nazwę urządzenia."); } else toast(j.message || "Nie zapisano nazwy."); })
          .catch(function () { toast("Brak odpowiedzi bramki."); });
      });

      var scanBtn = card.querySelector(".scan-dev");
      if (scanBtn) scanBtn.addEventListener("click", function () {
        var epoch = ++discoveryEpoch;
        clearProposal();
        discoveryOwner = node;
        populateReplaceSelect(node);
        var dev = deviceCache.find(function (d) { return d.node === numNode; });
        $("matter-capabilities-heading").textContent = "Możliwości Matter · " + (dev && dev.name ? dev.name : "node " + node);
        showMatterPanelForTab(card.querySelector(".matter-slot-adv"), node, "advanced");
        $("matter-discovery-result").textContent = "Zlecam odczyt klastrów…";
        post("/api/matter/discovery", { node: numNode }).then(function () {
          renderDiscovery(numNode, epoch, 31);
        }).catch(function (error) {
          if (epoch === discoveryEpoch) $("matter-discovery-result").textContent = error.message;
        });
      });

      var delBtn = card.querySelector(".del-dev");
      if (delBtn) delBtn.addEventListener("click", function () {
        if (!confirm("Usunąć urządzenie (node " + node + ") z bramki Matter? Jeśli zechcesz je dodać ponownie, trzeba będzie je sparować.")) return;
        post("/api/device/remove", { node: numNode }).then(function (j) {
          if (!j.ok) alert(j.message || "Błąd usuwania");
          loadDevices(); tick();
        }).catch(function () { toast("Nie udało się zlecić usunięcia urządzenia."); });
      });
    });
  }

  /* ---- wifi ----------------------------------------------------------------- */
  function loadWifiInfo() {
    request("/api/status", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      var w = j.wifi || {};
      $("wifi-current").textContent = w.mode === "ap"
        ? "Tryb konfiguracji: bramka wystawia własną sieć \"" + (w.ssid || "") + "\". Połącz się z nią i wybierz docelową sieć poniżej. Panel: https://192.168.4.1"
        : (w.connected
          ? "Połączono z: " + w.ssid + " (" + w.ip + ", " + w.rssi + " dBm)"
          : "Brak połączenia z Wi-Fi.");
      if ($("set-wifi-ssid")) $("set-wifi-ssid").textContent = w.connected ? (w.ssid || "—") : (w.mode === "ap" ? ("AP: " + (w.ssid || "")) : "Brak połączenia");
      if ($("set-wifi-ip")) $("set-wifi-ip").textContent = w.ip || "—";
      if ($("set-wifi-rssi-pill")) $("set-wifi-rssi-pill").textContent = w.connected ? (w.rssi + " dBm") : "Wi-Fi";
      if (!$("wifi-ssid").dataset.dirty) $("wifi-ssid").value = w.mode === "ap" ? "" : (w.ssid || "");
    }).catch(function () { $("wifi-current").textContent = "Brak odpowiedzi bramki."; });
  }
  $("btn-wifi-scan").addEventListener("click", function () {
    $("wifi-msg").textContent = "Skanuję...";
    $("wifi-msg").className = "msg";
    request("/api/wifi/scan", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      var nets = j.networks || [];
      if (!nets.length) { $("wifi-msg").textContent = "Nie znaleziono sieci."; return; }
      $("wifi-msg").textContent = "Kliknij sieć na liście, aby wpisać nazwę.";
      $("wifi-networks").innerHTML = nets.map(function (n) {
        return '<button class="wifi" type="button" data-ssid="' + esc(n.ssid) + '"><span>' + esc(n.ssid) + '</span><span class="rssi">' + n.rssi + ' dBm' + (n.auth === "open" ? " · otwarta" : "") + '</span></button>';
      }).join("");
      Array.prototype.forEach.call($("wifi-networks").querySelectorAll(".wifi"), function (el) {
        el.addEventListener("click", function () {
          $("wifi-ssid").value = el.getAttribute("data-ssid");
          $("wifi-ssid").dataset.dirty = "1";
          $("wifi-pass").focus();
        });
      });
    }).catch(function () { $("wifi-msg").textContent = "Błąd skanowania."; });
  });
  $("btn-wifi-connect").addEventListener("click", function () {
    var ssid = $("wifi-ssid").value;
    var pass = $("wifi-pass").value;
    if (new TextEncoder().encode(ssid).length > 32 || (pass && !(/^[0-9a-f]{64}$/i.test(pass) || (new TextEncoder().encode(pass).length >= 8 && new TextEncoder().encode(pass).length <= 63)))) { toast("SSID: maks. 32 bajty. Hasło: 8–63 bajty lub 64 znaki hex."); return; }
    if (!ssid) { $("wifi-msg").textContent = "Podaj nazwę sieci."; $("wifi-msg").className = "msg err"; return; }
    $("wifi-msg").textContent = "Łączę z \"" + ssid + "\"...";
    $("wifi-msg").className = "msg";
    post("/api/wifi/connect", { ssid: ssid, pass: $("wifi-pass").value }).then(function (j) {
      $("wifi-msg").textContent = j.message || (j.ok ? "Łączę..." : "Błąd");
      $("wifi-msg").className = "msg " + (j.ok ? "ok" : "err");
      setTimeout(tick, 3000);
    }).catch(function () { $("wifi-msg").textContent = "Brak odpowiedzi bramki. Sprawdź adres IP po zmianie sieci."; $("wifi-msg").className = "msg err"; });
  });
  $("btn-wifi-forget").addEventListener("click", function () {
    if (!confirm("Usunąć zapisane Wi-Fi i zrestartować bramkę w trybie konfiguracji (własna sieć AP)?")) return;
    post("/api/wifi/forget", {}).then(function (j) {
      $("wifi-msg").textContent = j.message || "Restart...";
      $("wifi-msg").className = "msg ok";
    }).catch(function(e){$("wifi-msg").textContent=e.message;$("wifi-msg").className="msg err";});
  });

  /* ---- supla ------------------------------------------------------------------ */
  function suplaLabel(state) {
    switch (state) {
      case "connected": return "połączone z chmurą";
      case "connecting": return "łączenie z chmurą...";
      case "starting": return "start...";
      case "error": return "błąd - sprawdź dane";
      default: return "nieskonfigurowane";
    }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  function copySuplaField(inputId) {
    var text = ($(inputId).value || "").trim();
    if (!text) {
      $("supla-msg").textContent = "Pole jest puste.";
      $("supla-msg").className = "msg err";
      return;
    }
    function done(ok) {
      $("supla-msg").textContent = ok
        ? "Skopiowano do schowka."
        : "Nie udało się skopiować - zaznacz pole i skopiuj ręcznie.";
      $("supla-msg").className = "msg " + (ok ? "ok" : "err");
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
    } else {
      done(fallbackCopy(text));
    }
  }
  function loadSupla() {
    request("/api/supla", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP"); return r.json(); }).then(function (j) {
      var registered = j.state === "connected";
      var statusClass = j.state === "error" ? "err" : registered ? "ok" : "";
      var status = $("supla-state"), registration = $("supla-registration");
      var description = suplaLabel(j.state) + (j.message ? " (" + j.message + ")" : "");
      status.textContent = registration && registered && j.server
        ? j.server + (Number.isInteger(j.code) ? " · [" + j.code + "]" : "")
        : description;
      status.className = (isV6Page ? "pill " : "hint ") + statusClass;
      if (registration) {
        registration.textContent = registered ? "Zarejestrowana" : suplaLabel(j.state);
        registration.className = "pill " + statusClass;
      }
      if (!suplaDirty) {
        $("supla-server").value = j.server || ""; $("supla-email").value = j.email || "";
        $("supla-guid").value = j.guid || ""; $("supla-authkey").placeholder = j.authkey_set ? "Zapisany — Pokaż lub wpisz nowy" : "32 znaki hex";
      }
    }).catch(function () {
      var status = $("supla-state"), registration = $("supla-registration");
      status.textContent = "Nie można odczytać statusu SUPLI.";
      status.className = isV6Page ? "pill" : "hint";
      if (registration) {
        registration.textContent = "Brak potwierdzenia";
        registration.className = "pill";
      }
    });
  }
  $("btn-supla-copy-guid").addEventListener("click", function () { copySuplaField("supla-guid"); });
  $("btn-supla-copy-key").addEventListener("click", function () { revealKey().then(function(){copySuplaField("supla-authkey");}).catch(function(e){toast(e.message);}); });
  $("btn-supla-save").addEventListener("click", function () {
    if (!$("supla-server").value.trim() || /\s|\//.test($("supla-server").value.trim())) { toast("Wpisz adres serwera bez https:// i spacji."); return; }
    if (!$("supla-email").value.trim() || !$("supla-email").checkValidity()) { toast("Wpisz prawidłowy e-mail konta."); return; }
    if (["supla-guid","supla-authkey"].some(function(id) { return $(id).value && !/^[0-9a-f]{32}$/i.test($(id).value.trim()); })) { toast("GUID i AuthKey muszą mieć po 32 znaki hex."); return; }
    $("supla-msg").textContent = "Zapisuję...";
    $("supla-msg").className = "msg";
    post("/api/supla/config", {
      server: $("supla-server").value.trim(),
      email: $("supla-email").value.trim(),
      guid: $("supla-guid").value.trim(),
      authkey: $("supla-authkey").value.trim()
    }).then(function (j) {
      $("supla-msg").textContent = j.message || (j.ok ? "Zapisano." : "Błąd");
      $("supla-msg").className = "msg " + (j.ok ? "ok" : "err");
      if (j.ok) {
        suplaDirty = false; keyDirty = false; $("supla-authkey").value = "";
        if (j.guid) { $("supla-guid").value = j.guid; }
        if (j.authkey) { keyDirty=false; $("supla-authkey").value = j.authkey; expireKey(); }
      }
      if (j.ok && j.restart) {
        setTimeout(function () {
          $("supla-msg").textContent = "Bramka się restartuje... odśwież stronę za ~20 s.";
        }, 1300);
      } else {
        loadSupla();
      }
    }).catch(function () {
      $("supla-msg").textContent = "Błąd połączenia z bramką.";
      $("supla-msg").className = "msg err";
    });
  });
  $("btn-supla-newid").addEventListener("click", function () {
    if (!confirm("Wygenerować nowe GUID + AuthKey? Stare dane w cloud.supla.org przestaną pasować.")) return;
    post("/api/supla/new_identity", {}).then(function (j) {
      $("supla-msg").textContent = j.message || (j.ok ? "OK" : "Błąd");
      $("supla-msg").className = "msg " + (j.ok ? "ok" : "err");
      if (j.ok) {
        if (j.guid) { $("supla-guid").value = j.guid; }
        if (j.authkey) { keyDirty=false; $("supla-authkey").value = j.authkey; expireKey(); }
        if (j.restart) {
          setTimeout(function () {
            $("supla-msg").textContent = "Bramka się restartuje... odśwież stronę za ~20 s.";
          }, 1300);
        }
      }
    }).catch(function () {
      $("supla-msg").textContent = "Błąd połączenia z bramką.";
      $("supla-msg").className = "msg err";
    });
  });

  /* ---- system --------------------------------------------------------------- */
  $("btn-reboot").addEventListener("click", function () {
    if (!confirm("Zrestartować bramkę?")) return;
    post("/api/system/reboot", {}).then(function () {
      $("sys-msg").textContent = "Przyjęto polecenie restartu. Odśwież stronę za ~15 s.";
      $("sys-msg").className = "msg ok";
    }).catch(function(e){$("sys-msg").textContent=e.message;$("sys-msg").className="msg err";});
  });

  /* ---- logi ------------------------------------------------------------------ */
  function loadLogs() {
    if (logsPaused) return;
    request("/api/logs?tail=300", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP"); return r.text(); }).then(function (t) {
      rawLogs = t; renderLogs();
    }).catch(function () { $("log-state").textContent = "Nie można pobrać logu — sprawdź połączenie"; });
  }
  function renderLogs() {
      var pre = $("logs");
      var atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      var filter = $("log-filter").value.toLowerCase();
      pre.textContent = rawLogs.split("\n").filter(function(line) { return line.toLowerCase().indexOf(filter) >= 0; }).join("\n") || "Brak pasujących wpisów.";
      if (atBottom) pre.scrollTop = pre.scrollHeight;
      $("log-state").textContent = logsPaused ? "Odświeżanie wstrzymane" : "Odświeżanie co 3 sekundy";
  }
  setInterval(function () { if (!document.hidden && activeTab() === "diagnostics") loadLogs(); }, 3000);
  Array.prototype.forEach.call(document.querySelectorAll("[data-open],[data-jump]"), function (b) { b.addEventListener("click", function () { openTab(b.dataset.open || b.dataset.jump); }); });
  ["supla-server","supla-email","supla-guid","supla-authkey"].forEach(function(id) { $(id).addEventListener("input", function () { suplaDirty = true; }); });
  $("supla-authkey").addEventListener("input",function(){keyDirty=true;});
  $("wifi-ssid").addEventListener("input", function () { this.dataset.dirty = "1"; });
  $("device-search").addEventListener("input", renderDevices);
  $("device-sort").addEventListener("change", renderDevices);
  $("devices-refresh").addEventListener("click", loadDevices);
  $("log-filter").addEventListener("input", renderLogs);
  $("log-pause").addEventListener("click", function () { logsPaused = !logsPaused; this.textContent = logsPaused ? "Wznów" : "Wstrzymaj"; $("log-badge").textContent = logsPaused ? "Wstrzymano" : "Na żywo"; renderLogs(); if (!logsPaused) loadLogs(); });
  $("log-download").addEventListener("click", function () { if (!rawLogs) { toast("Brak logu do pobrania."); return; } download("matter2supla-log.txt", rawLogs, "text/plain;charset=utf-8"); });
  function expireKey() {
    clearTimeout(keyTimer); keyTimer=setTimeout(function(){ if (!keyDirty) $("supla-authkey").value=""; $("supla-authkey").type="password"; $("toggle-authkey").textContent="Pokaż"; },30000);
  }
  function revealKey() {
    if ($("supla-authkey").value) { expireKey(); return Promise.resolve(); }
    return post("/api/supla/reveal_key",{}).then(function(j){ $("supla-authkey").value=j.authkey || ""; expireKey(); });
  }
  $("toggle-authkey").addEventListener("click",function(){
    if ($("supla-authkey").type === "text") { $("supla-authkey").type="password"; this.textContent="Pokaż"; return; }
    revealKey().then(function(){ $("supla-authkey").type="text"; $("toggle-authkey").textContent="Ukryj"; }).catch(function(e){toast(e.message);});
  });
  $("export-diagnostics").addEventListener("click", function () {
    if (!latestStatus) { toast("Poczekaj na odpowiedź bramki."); return; }
    var j = latestStatus;
    request("/api/devices", {cache:"no-store"}).then(function(r) { if (!r.ok) throw new Error("HTTP"); return r.json(); }).then(function(list) {
      var report = {exported_at:new Date().toISOString(), system:j.system,
        wifi:{connected:j.wifi.connected,mode:j.wifi.mode,ssid:j.wifi.ssid,ip:j.wifi.ip,rssi:j.wifi.rssi},
        thread:{role:j.thread.role,channel:j.thread.channel,dataset:j.thread.dataset},
        supla:{state:j.supla.state,code:j.supla.code}, devices:(list.devices||[]).map(function(d) { return {node:d.node,name:d.name,vid:d.vid,pid:d.pid}; })};
      download("matter2supla-diagnostyka.json",JSON.stringify(report,null,2),"application/json"); toast("Pobrano diagnostykę.");
    }).catch(function () { toast("Nie udało się pobrać diagnostyki."); });
  });
  if(window.initGatewayPanel)window.gatewayPanel=window.initGatewayPanel({request:request,post:post,epoch:function(){return authEpoch;},authorized:function(){return authorized;},activeTab:activeTab,download:download});
  var loginPending=false;
  $("panel-token-reveal").addEventListener("click",function(){
    var field=$("panel-token"),shown=field.type==="password";
    field.type=shown?"text":"password";
    this.textContent=shown?"Ukryj":"Pokaż";
    this.setAttribute("aria-pressed",shown?"true":"false");
  });
  function login() {
    if(loginPending)return;
    if (!/^[!-~]{5,64}$/.test(panelToken)) { lockPanel(); $("panel-login-msg").textContent="Wpisz hasło panelu (pierwsze wejście: admin) lub token."; return; }
    loginPending=true;
    $("panel-submit").disabled=true;
    $("panel-login-msg").textContent="Sprawdzam dostęp…";
    request("/api/status",{cache:"no-store"}).then(function(r){return r.json();}).then(function(j){
      if(j.setup_required) {
        $("panel-setup").hidden=false;
        $("panel-login-msg").textContent="Ustaw własne hasło, aby otworzyć panel.";
        return;
      }
      $("panel-setup").hidden=true;
      if (!j.system || !j.wifi) throw new Error("Nieprawidłowa odpowiedź bramki.");
      authorized=true; $("panel-login").hidden=true; $("panel-token").value="";
      Array.prototype.forEach.call(document.body.children,function(el){el.inert=false;});
      setMobileMenu(false,false);
      try{sessionStorage.setItem("m2s-panel-token",panelToken);}catch(_){} tick();
    }).catch(function(e){lockPanel();$("panel-login-msg").textContent=e.message;}).finally(function(){
      loginPending=false;
      $("panel-submit").disabled=false;
    });
  }
  $("panel-login-form").addEventListener("submit",function(e){
    e.preventDefault();
    if(loginPending)return;
    panelToken=$("panel-token").value.trim();
    login();
  });
  function savePanelPassword(firstSetup) {
    var prefix=firstSetup?"panel-setup":"panel-password", next=$(prefix+"-new").value;
    var message=$(firstSetup?"panel-login-msg":"panel-password-msg");
    if(!/^[!-~]{8,64}$/.test(next)) { message.textContent="Użyj 8–64 znaków ASCII, bez spacji."; return; }
    if(next!==$(prefix+"-repeat").value) { message.textContent="Hasła muszą być identyczne."; return; }
    post("/api/panel/password",{password:next}).then(function(){
      lockPanel();
      $(prefix+"-new").value=""; $(prefix+"-repeat").value="";
      $("panel-setup").hidden=true;
      $("panel-login-msg").textContent="Hasło zapisane. Zaloguj się nowym hasłem.";
    }).catch(function(e){message.textContent=e.message;});
  }
  $("btn-panel-password").addEventListener("click",function(){savePanelPassword(false);});
  $("btn-panel-setup").addEventListener("click",function(){savePanelPassword(true);});
  $("panel-logout").addEventListener("click",lockPanel);
  if(panelToken) login(); else lockPanel();
  var isV6Page = (typeof location !== "undefined" && location.pathname === "/v6");
  var themeKey = isV6Page ? "m2s-v6-theme" : "m2s-theme";
  var defaultTheme = isV6Page ? "dark" : "light";
  function applyTheme(theme) {
    if (["light", "dark", "thread"].indexOf(theme) < 0) theme = defaultTheme;
    document.documentElement.dataset.theme = theme;
    $("theme-toggle").value = theme;
  }
  var savedTheme = defaultTheme;
  try { savedTheme = localStorage.getItem(themeKey) || defaultTheme; } catch (_) {}
  applyTheme(savedTheme);
  $("theme-toggle").addEventListener("change", function () {
    applyTheme(this.value);
    try { localStorage.setItem(themeKey, this.value); } catch (_) {}
  });
  [["backup-file", "fn-backup"], ["update-file", "fn-ota"]].forEach(function (ids) {
    var input = $(ids[0]), output = $(ids[1]);
    if (input && output) input.addEventListener("change", function () {
      output.textContent = input.files.length ? input.files[0].name : "Nie wybrano pliku";
    });
  });
  var uiSkinSel = $("ui-skin-select");
  if (uiSkinSel) {
    var curSkin = (typeof location !== "undefined" && location.pathname === "/v6") ? "v6" : "classic";
    uiSkinSel.value = curSkin;
    uiSkinSel.addEventListener("change", function () {
      var target = this.value === "v6" ? "v6" : "classic";
      try { localStorage.setItem("m2s-ui-skin", target); } catch (_) {}
      if (typeof location !== "undefined" && location.assign) {
        location.assign(target === "v6" ? "/v6" : "/");
      }
    });
  }
  function applyPanelLayout(layout) {
    if (layout !== "bento") layout = "classic";
    document.documentElement.dataset.layout = layout;
    if ($("panel-layout-mode")) $("panel-layout-mode").value = layout;
  }
  applyPanelLayout(document.documentElement.dataset.layout === "classic" ? "classic" : "bento");
  if ($("panel-layout-mode")) $("panel-layout-mode").addEventListener("change", function () {
    applyPanelLayout(this.value);
    try { localStorage.setItem("m2s-panel-layout", this.value); } catch (_) {}
    toast(this.value === "bento" ? "Włączono Motyw v2." : "Przywrócono układ klasyczny.");
  });
  var modeCards = $("bento-mode-cards"), pairNet = $("pair-network");
  if (modeCards && modeCards.querySelectorAll && pairNet) {
    var syncModeCards = function () {
      var v = pairNet.value;
      Array.prototype.forEach.call(modeCards.querySelectorAll(".mode-tile,.bento-mode-card"), function (btn) {
        if (btn.classList) btn.classList.toggle("active", btn.getAttribute("data-mode") === v);
      });
    };
    Array.prototype.forEach.call(modeCards.querySelectorAll(".mode-tile,.bento-mode-card"), function (btn) {
      btn.addEventListener("click", function () {
        pairNet.value = btn.getAttribute("data-mode");
        syncModeCards();
        if (typeof Event === "function" && pairNet.dispatchEvent) pairNet.dispatchEvent(new Event("change"));
      });
    });
    pairNet.addEventListener("change", syncModeCards);
    syncModeCards();
  }
})();
