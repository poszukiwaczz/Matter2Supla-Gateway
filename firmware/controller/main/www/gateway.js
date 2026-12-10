(function(){"use strict";
const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64=a=>{let s="";for(const n of new Uint8Array(a))s+=String.fromCharCode(n);return btoa(s);};
const bytes=s=>{if(typeof s!=="string"||s.length>160000)throw Error("Niepoprawny plik kopii.");return Uint8Array.from(atob(s),c=>c.charCodeAt(0));};
async function key(password,salt,usage){if(typeof password!=="string"||password.length<12||password.length>256)throw Error("Hasło kopii: od 12 do 256 znaków.");const seed=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:300000},seed,{name:"AES-GCM",length:256},false,usage);}
const aad=encoder.encode("Matter2Supla encrypted backup v1");
async function encrypt(snapshot,password){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));const k=await key(password,salt,["encrypt"]);const plain=encoder.encode(JSON.stringify(snapshot));try{const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},k,plain);return {format:"Matter2Supla encrypted backup",version:1,kdf:"PBKDF2-SHA256",iterations:300000,salt:b64(salt),iv:b64(iv),data:b64(ciphertext)};}finally{plain.fill(0);}}
async function decrypt(file,password){if(!file||file.format!=="Matter2Supla encrypted backup"||file.version!==1||file.kdf!=="PBKDF2-SHA256"||file.iterations!==300000)throw Error("Nieobsługiwany format kopii.");const salt=bytes(file.salt),iv=bytes(file.iv),ciphertext=bytes(file.data);if(salt.length!==16||iv.length!==12||ciphertext.length>100000)throw Error("Uszkodzona kopia.");const k=await key(password,salt,["decrypt"]);let plain;try{plain=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad},k,ciphertext));const snapshot=JSON.parse(decoder.decode(plain));if(!snapshot||snapshot.format!==3||typeof snapshot.image!=="string")throw Error("Niepoprawna zawartość kopii.");return snapshot;}catch(e){throw Error("Błędne hasło albo uszkodzona kopia.");}finally{if(plain)plain.fill(0);}}
window.GatewayBackup={encrypt,decrypt};
function shortRcpVersion(value) {
 const raw=typeof value==="string"?value.trim():"";
 const build=raw.match(/^m2s-rcp:(\d{5,6}):/);
 if(build){
  const n=Number(build[1]);
  return [Math.floor(n/10000),Math.floor(n/100)%100,n%100].join(".");
 }
 const version=raw.match(/^v?(\d+\.\d+\.\d+)(?:\b|[-+])/i);
 if(version)return version[1];
 const openThread=raw.match(/\bopenthread[^\s/]*\/([0-9a-f]{7,})/i);
 return openThread?openThread[1].slice(0,8):"";
}
window.shortRcpVersion=shortRcpVersion;
window.initGatewayPanel=function(api){const $=id=>document.getElementById(id);let restoreData=null,lastBackup=false,backupRequired=false,active=false,tab=null;
const clear=()=>{restoreData=null;lastBackup=false;backupRequired=false;$("update-status").textContent="";$("update-version").textContent="";$("backup-password").value="";$("mqtt-password").value="";$("gateway-restore").disabled=true;$("backup-preview").textContent="";$("gateway-diagnostics").textContent="Zaloguj się, aby zobaczyć diagnostykę.";$("mqtt-status").textContent="";
 nameEdited=false;settingsReady=false;currentChannel=null;
 $("gateway-name").value="";$("gateway-label").textContent="Matter2Supla /";
 $("gateway-sidebar-label").textContent="Centrum bramki";
 $("gateway-name-msg").textContent="";$("thread-channel-msg").textContent="";
 $("thread-channel").disabled=true;$("thread-channel-save").disabled=true;
 $("thread-channel-state").textContent="Odczytuję kanał…";};
function get(path){return api.request(path,{cache:"no-store"}).then(r=>r.json());}
async function action(button,output,fn){if(!api.authorized()||active)return;active=true;const epoch=api.epoch();button.disabled=true;try{await fn(epoch);}catch(e){if(epoch===api.epoch())$(output).textContent=e.message;}finally{active=false;if(epoch===api.epoch())button.disabled=(button.id==="gateway-restore"&&!restoreData)||(button.id==="thread-channel-save"&&$("thread-channel").disabled);}}

function renderDiagnostics(d){
 const isV6=typeof location!=="undefined"&&location.pathname==="/v6";
 const r=d.s3_c6||{},m=d.memory||{};
 const rcpShort=shortRcpVersion(r.rcp_version)||"Brak danych";
 const value=v=>v==null?"Brak danych":String(v);
 const bytes=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?(v/1024).toLocaleString("pl-PL",{minimumFractionDigits:1,maximumFractionDigits:1})+" KiB":"Brak danych";
 const mib=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?(v/1048576).toLocaleString("pl-PL",{minimumFractionDigits:1,maximumFractionDigits:1})+" MiB":"Brak danych";
 const memrow=(label,v)=>[label,bytes(v),null,typeof v==="number"?v.toLocaleString("pl-PL")+" B":null];
 const f=d.flash||{},cpu=d.cpu||{};
 const percent=v=>Number.isFinite(v)&&v>=0&&v<=100?v.toLocaleString("pl-PL",{maximumFractionDigits:1})+"%":null;
 const fmtUp=sec=>{if(typeof sec!=="number"||!Number.isFinite(sec)||sec<0)return "Brak danych";sec=Math.floor(sec);const dy=Math.floor(sec/86400),hr=Math.floor((sec%86400)/3600),mn=Math.floor((sec%3600)/60);return dy?dy+" d "+hr+" h":hr?hr+" h "+mn+" min":mn?mn+" min":sec+" s";};
 const rstNames={1:"POWERON",3:"SW_RESET",4:"PANIC",5:"INT_WDT",6:"TASK_WDT",7:"WDT",8:"DEEPSLEEP",9:"BROWNOUT"};
 const age=r.last_success_age_s==null?"Brak odpowiedzi":r.last_success_age_s+" s temu";
 if(isV6){
  if($("diag-rcp-pill")){
   $("diag-rcp-pill").textContent="RCP: "+rcpShort;
   $("diag-rcp-pill").title=r.rcp_version||"";
  }
  const kpi=$("diag-kpi-strip");
  if(kpi&&kpi.replaceChildren){
   const mkStat=(label,badge,badgeCls,val,barPct,subText)=>{
    const card=document.createElement("div");card.className="stat-card";
    const top=document.createElement("div");top.className="stat-top";
    const sp=document.createElement("span");sp.textContent=label;
    const pl=document.createElement("span");pl.className="pill"+(badgeCls?" "+badgeCls:"");pl.textContent=badge;
    top.append(sp,pl);
    const sv=document.createElement("div");sv.className="stat-val";sv.textContent=val;
    card.append(top,sv);
    if(barPct!=null){
     const mt=document.createElement("div");mt.className="meter";
     const fl=document.createElement("span");if(fl.style)fl.style.width=Math.max(2,Math.min(100,Math.round(barPct)))+"%";
     mt.append(fl);card.append(mt);
    }else{
     const sb=document.createElement("div");sb.className="stat-sub";sb.textContent=subText||"";card.append(sb);
    }
    return card;
   };
   const cpuPct=Number.isFinite(cpu.load_pct)?cpu.load_pct:0;
   const ramFreePct=m.internal_total>0?((m.internal_free||0)/m.internal_total)*100:0;
   const psFreePct=m.psram_total>0?((m.psram_free||0)/m.psram_total)*100:0;
   const rstTxt=rstNames[d.reset_reason]||String(d.reset_reason??"—");
   kpi.replaceChildren(
    mkStat("Obciążenie CPU","OK","ok",percent(cpu.load_pct)||"Brak danych",cpuPct),
    mkStat("Internal RAM","OK","ok",bytes(m.internal_free),ramFreePct),
    mkStat("Wolny PSRAM",Math.round(psFreePct)+"%","ok",mib(m.psram_free),psFreePct),
    mkStat("Czas działania",d.reset_reason===4?"PANIC":"0 panik","",fmtUp(d.uptime_s),null,"Powód startu: "+rstTxt)
   );
  }
  const coreStr=Array.isArray(cpu.core_load_pct)&&cpu.core_load_pct.length>=2?" (Rdzeń 0: "+(percent(cpu.core_load_pct[0])||"—")+" · Rdzeń 1: "+(percent(cpu.core_load_pct[1])||"—")+")":"";
  const flUnusedPct=f.app_partition_bytes>0?" ("+Math.round(((f.app_partition_unused_bytes||0)/f.app_partition_bytes)*100)+"%)":"";
  const ki=v=>typeof v==="number"&&Number.isFinite(v)?(v/1024).toLocaleString("pl-PL",{minimumFractionDigits:1,maximumFractionDigits:1}):"—";
  const mkCard=(icoCls,svgStr,title,pillTxt,pillCls,rows)=>{
   const card=document.createElement("div");card.className="bento-card";
   const head=document.createElement("div");head.className="bento-head";
   const bt=document.createElement("div");bt.className="bento-title";
   const ic=document.createElement("span");ic.className="ico-badge"+(icoCls?" "+icoCls:"");ic.innerHTML=svgStr;
   const h2=document.createElement("h2");h2.textContent=title;bt.append(ic,h2);
   const pl=document.createElement("span");pl.className="pill"+(pillCls?" "+pillCls:"");pl.textContent=pillTxt;
   head.append(bt,pl);card.append(head);
   const dl=document.createElement("div");dl.className="dl-list";
   rows.forEach(([lbl,val,cls,hint])=>{
    const rEl=document.createElement("div");rEl.className="dl-row";
    const sEl=document.createElement("span");sEl.textContent=lbl;
    const bEl=document.createElement("b");bEl.textContent=value(val);
    if(hint)bEl.title=hint;
    if(cls==="mono")bEl.className="mono";
    else if(cls==="accent"&&bEl.style)bEl.style.color="var(--accent)";
    else if(cls==="warn"&&bEl.style)bEl.style.color="var(--amber)";
    rEl.append(sEl,bEl);dl.append(rEl);
   });
   card.append(dl);return card;
  };
  const grid2=document.createElement("div");grid2.className="bento-2";
  grid2.append(
   mkCard("",'<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',"System i CPU","Zdrowy","ok",[
    ["Obciążenie CPU S3",(percent(cpu.load_pct)||"Brak danych")+coreStr],
    ["Wersja S3",d.firmware,"mono"],
    ["Wersja C6",rcpShort,"mono",r.rcp_version],
    ["Czas działania",d.uptime_s==null?"Brak danych":d.uptime_s.toLocaleString("pl-PL")+" s ("+fmtUp(d.uptime_s)+")"],
    ["Powód restartu (ESP-IDF)",rstNames[d.reset_reason]||d.reset_reason]
   ]),
   mkCard("violet",'<svg viewBox="0 0 24 24"><path d="M4 6h16v12H4z"/><path d="M8 10h8M8 14h5"/></svg>',"Flash S3 (16 MB)",f.running_partition||"ota_0","mono",[
    ["Pamięć flash / partycja app",bytes(f.physical_bytes)+" / "+bytes(f.app_partition_bytes)],
    ["Obraz uruchomionej aplikacji",bytes(f.app_image_bytes)],
    ["Zapas w partycji aplikacji",bytes(f.app_partition_unused_bytes)+flUnusedPct,"accent"],
    ["Nieprzydzielone partycjom",bytes(f.unassigned_bytes)],
    ["Uruchomiona partycja",(f.running_partition||"ota_0")+" (VALID)","mono"]
   ]),
   mkCard("sky",'<svg viewBox="0 0 24 24"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',"RAM wewnętrzny i PSRAM","Odczyt pamięci","ok",[
    ["Internal RAM (wolny / zajęty / łącznie)",ki(m.internal_free)+" / "+ki(m.internal_used)+" / "+ki(m.internal_total)+" KiB"],
    ["Minimum wolnego RAM",bytes(m.internal_minimum)],
    ["Największy wolny blok",bytes(m.internal_largest)],
    ["PSRAM (wolny / zajęty / łącznie)",ki(m.psram_free)+" / "+ki(m.psram_used)+" / "+ki(m.psram_total)+" KiB"]
   ]),
   mkCard("amber",'<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M11 7 6 17m7-10 5 10"/></svg>',"Połączenie S3 ↔ C6 i Radio Thread",r.connected?"Połączono":"Sprawdź",r.connected?"ok":"warn",[
    ["Stan / Ostatnia odpowiedź",(r.connected?"Połączono":"Brak odpowiedzi")+" · "+age,r.connected?"accent":"warn"],
    ["Nieudane zapytania / Transport",(r.probe_failures??0)+" · "+(r.transport||"UART1")],
    ["Dostęp do radia Thread",r.radio_access_blocked?"Zablokowany w oknie":"Brak pełnej blokady",r.radio_access_blocked?"warn":"accent"],
    ["Próby nadania / Zajęty kanał (CCA)",(r.radio_tx_since_last_probe??0)+" TX · "+(r.radio_cca_total??0)+" CCA (okno: "+(r.radio_cca_since_last_probe??0)+")"]
   ])
  );
  const outNodes=[grid2];
  if(d.wifi_health){
   const wh=d.wifi_health;
   const wCard=document.createElement("div");wCard.className="bento-card";if(wCard.style)wCard.style.marginBottom="16px";
   const wHead=document.createElement("div");wHead.className="bento-head";
   const wBt=document.createElement("div");wBt.className="bento-title";
   const wIc=document.createElement("span");wIc.className="ico-badge sky";wIc.innerHTML='<svg viewBox="0 0 24 24"><path d="M3 8a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0M9 16a5 5 0 0 1 6 0"/></svg>';
   const wH2=document.createElement("h2");wH2.textContent="Wi-Fi bramki — zdrowie łącza";wBt.append(wIc,wH2);
   const wPl=document.createElement("span");wPl.className="pill "+(wh.gateway_seen_reply?"ok":"warn");
   wPl.textContent=!wh.gateway_probe_active?"Test nieaktywny":wh.gateway_seen_reply?"Odpowiedź bramy potwierdzona":"Oczekiwanie na odpowiedź";
   wHead.append(wBt,wPl);wCard.append(wHead);
   const b4=document.createElement("div");b4.className="bento-4";if(b4.style)b4.style.margin="0";
   const mkKv=(smTxt,bTxt,okCol)=>{
    const kv=document.createElement("div");kv.className="kv";
    const sm=document.createElement("small");sm.textContent=smTxt;
    const bb=document.createElement("b");bb.textContent=bTxt;if(okCol&&bb.style)bb.style.color="var(--accent)";
    kv.append(sm,bb);return kv;
   };
   b4.append(
    mkKv("Test bramy sieciowej",!wh.gateway_probe_active?"Nieaktywny":wh.gateway_seen_reply?"Potwierdzony":"Oczekiwanie",wh.gateway_seen_reply),
    mkKv("Rozłączenia / Utraty IPv4",(wh.disconnects??0)+" / "+(wh.ip_losses??0)),
    mkKv("Ponowne połączenia / Odzyskiwania",(wh.reconnects??0)+" / "+(wh.recoveries??0)),
    mkKv("Braki odpowiedzi / Ostatni kod",(wh.gateway_misses??0)+" / "+(wh.last_disconnect_reason||"brak"))
   );
   wCard.append(b4);outNodes.push(wCard);
  }
  $("gateway-diagnostics").replaceChildren(...outNodes);
  return;
 }
 const cpuRows=[["Obciążenie CPU S3",percent(cpu.load_pct)]];
 if(Array.isArray(cpu.core_load_pct))cpu.core_load_pct.forEach((load,core)=>cpuRows.push(["Rdzeń "+core,percent(load)]));
 const sections=[
  ["System",[...cpuRows,["Wersja S3",d.firmware],["Wersja C6",rcpShort,null,r.rcp_version],["Czas działania",d.uptime_s==null?null:d.uptime_s+" s"],["Powód restartu (ESP-IDF)",d.reset_reason]]],
  ["Flash S3",[memrow("Pamięć flash",f.physical_bytes),memrow("Obraz uruchomionej aplikacji",f.app_image_bytes),memrow("Partycja aplikacji",f.app_partition_bytes),memrow("Zapas w partycji aplikacji",f.app_partition_unused_bytes),memrow("Nieprzydzielone partycjom",f.unassigned_bytes),["Uruchomiona partycja",f.running_partition]]],
  ["RAM wewnętrzny — sterta",[memrow("Całkowita pojemność sterty",m.internal_total),memrow("Zajęta sterta",m.internal_used),memrow("Wolna sterta",m.internal_free),memrow("Minimum wolnego RAM",m.internal_minimum),memrow("Największy wolny blok",m.internal_largest)]],
  ["PSRAM — sterta",[memrow("Całkowita pojemność sterty",m.psram_total),memrow("Zajęta sterta",m.psram_used),memrow("Wolna sterta",m.psram_free)]],
  ["Połączenie S3 ↔ C6",[["Stan połączenia",r.connected?"Połączono":"Brak świeżej odpowiedzi",r.connected?"diagnostic-ok":"diagnostic-warn"],["Ostatnia odpowiedź",age],["Nieudane zapytania",r.probe_failures],["Transport",r.transport]]],
  ...(d.wifi_health ? [["Wi-Fi bramki",[
    ["Test bramy sieciowej",!d.wifi_health.gateway_probe_active?"Nieaktywny":d.wifi_health.gateway_seen_reply?"Odpowiedź potwierdzona":"Oczekiwanie na pierwszą odpowiedź"],
    ["Kolejne braki odpowiedzi",d.wifi_health.gateway_misses],
    ["Rozłączenia Wi-Fi",d.wifi_health.disconnects],
    ["Utraty IPv4",d.wifi_health.ip_losses],
    ["Ostatni kod rozłączenia",d.wifi_health.last_disconnect_reason||null],
    ["Próby ponownego połączenia",d.wifi_health.reconnects],
    ["Odzyskiwanie Wi-Fi",d.wifi_health.recoveries]
  ]]] : []),
  ["Radio Thread",[["Dostęp do radia",r.radio_access_blocked==null?null:r.radio_access_blocked?"Wszystkie próby zablokowane w ostatnim oknie":"Brak pełnej blokady w ostatnim oknie"],["Próby nadania od kontroli",r.radio_tx_since_last_probe],["Zajęty kanał — łącznie",r.radio_cca_total],["Zajęty kanał — ostatnie okno",r.radio_cca_since_last_probe]]]
 ];
 const nodes=sections.map(([title,rows])=>{
  const section=document.createElement("section");section.className="diagnostic-section";
  const h=document.createElement("h2");h.textContent=title;section.append(h);
  const dl=document.createElement("dl");for(const [label,v,state,hint] of rows){const row=document.createElement("div");row.className="diagnostic-row";const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value(v);if(hint)dd.title=hint;if(state)dd.className=state;row.append(dt,dd);dl.append(row);}section.append(dl);return section;
 });
 $("gateway-diagnostics").replaceChildren(...nodes);
}

const nameInput=$("gateway-name"),channelSelect=$("thread-channel"),channelSave=$("thread-channel-save");
let settingsReady=false,nameEdited=false,currentChannel=null;
nameInput.addEventListener("input",()=>{nameEdited=true;});
function renderSettings(data){
 const t=data.thread||{};
 if(!nameEdited)nameInput.value=data.gateway_name||"Matter Gateway";
 const options=Array.isArray(t.channels)?t.channels:[];
 const selected=settingsReady&&currentChannel===t.channel?Number(channelSelect.value):t.channel;
 currentChannel=t.channel;
 const choice=options.includes(selected)?selected:options.includes(t.channel)?t.channel:options[0];
 channelSelect.replaceChildren(...options.map(ch=>{const opt=document.createElement("option");opt.value=ch;opt.textContent=typeof location!=="undefined"&&location.pathname==="/v6"
  ?"Kanał "+ch+(ch===t.channel?" (aktywny)":""):String(ch);return opt;}));
 if(choice!=null)channelSelect.value=String(choice);
 const busy=!!t.updating;
 channelSelect.disabled=!t.can_change||busy||!options.length;
 channelSave.disabled=channelSelect.disabled;
 let state=t.channel==null?"Aktywny kanał niedostępny":"Aktywny kanał: "+t.channel;
 if(t.pending_channel!=null)state+=" · docelowy: "+t.pending_channel+(t.remaining_s==null?"":" · zostało "+t.remaining_s+" s");
 else if(busy)state+=" · trwa uzgadnianie zmiany sieci";
 else if(t.last_error)state+=" · ostatnia zmiana nie powiodła się (OpenThread "+t.last_error+")";
 const stableV2=typeof location!=="undefined"&&location.pathname==="/v6"&&
  t.channel!=null&&options.includes(t.channel)&&t.pending_channel==null&&!busy&&!t.last_error;
 $("thread-channel-state").textContent=stableV2?"":state;
 settingsReady=true;
}
async function refreshSettings(epoch){
 try{const data=await get("/api/gateway/settings");if(epoch===api.epoch())renderSettings(data);}
 catch(e){if(epoch===api.epoch())$("thread-channel-state").textContent=e.message;}
}
$("gateway-name-save").addEventListener("click",function(){action(this,"gateway-name-msg",async epoch=>{
 const name=nameInput.value.trim();
 if(!name||encoder.encode(name).length>48)throw Error("Wpisz nazwę o długości od 1 do 48 bajtów UTF-8.");
 const result=await api.post("/api/gateway/name",{name});
 if(epoch!==api.epoch())return;
 nameEdited=false;
 $("gateway-label").textContent=name+" /";
 $("gateway-sidebar-label").textContent=name==="Matter Gateway"?"Centrum bramki":name;
 $("gateway-name-msg").textContent=result.message;
 await refreshSettings(epoch);
 });});
channelSave.addEventListener("click",function(){action(this,"thread-channel-msg",async epoch=>{
 const channel=Number(channelSelect.value);
 if(channel===currentChannel){$("thread-channel-msg").textContent="Ten kanał jest już aktywny.";return;}
 if(!confirm("Zaplanować zmianę kanału całej sieci Thread na "+channel+"? Urządzenia mogą chwilowo stracić łączność."))return;
 const result=await api.post("/api/gateway/thread-channel",{channel,confirm:true});
 if(epoch===api.epoch()){
  $("thread-channel-msg").textContent=result.message;
  await refreshSettings(epoch);
 }
 });});
async function refresh(name){if(!api.authorized())return;tab=name;const epoch=api.epoch();if(name==="settings")return refreshSettings(epoch);try{if(name==="diagnostics"){const d=await get("/api/gateway/diagnostics");if(epoch===api.epoch()){renderDiagnostics(d);}const map=$("thread-map-svg");if(map&&(map.hasAttribute?map.hasAttribute("hidden"):map.hidden))loadThreadMap(epoch).catch(()=>{});}if(name==="maintenance"){const d=await get("/api/gateway/diagnostics");if(epoch===api.epoch()){$("update-version").textContent="Wersja S3: "+d.firmware;const r=d.s3_c6||{};const rcpShort=shortRcpVersion(r.rcp_version)||"Brak danych";if($("ota-ver-s3"))$("ota-ver-s3").textContent=d.firmware||"Brak danych";if($("ota-ver-c6")){$("ota-ver-c6").textContent=rcpShort;$("ota-ver-c6").title=r.rcp_version||"";}if($("maint-ver-pill")){$("maint-ver-pill").textContent="S3: "+(d.firmware||"—")+" · C6: "+rcpShort;$("maint-ver-pill").title=r.rcp_version||"";}$("gateway-update-rcp").hidden=!r.rcp_ota_status||r.rcp_ota_status==="disabled";}}if(name==="integrations"){const d=await get("/api/mqtt");if(epoch!==api.epoch())return;$("mqtt-enabled").checked=!!d.enabled;$("mqtt-uri").value=d.uri||"";$("mqtt-user").value=d.user||"";$("mqtt-ca").value=d.ca||"";if(!$("mqtt-conn-pill"))$("mqtt-status").textContent=d.connected?"Połączono z brokerem":"Nie połączono";if($("mqtt-conn-pill")){$("mqtt-conn-pill").textContent=d.connected?"Połączono":"Nie połączono";$("mqtt-conn-pill").className="pill"+(d.connected?" ok":"");}}}catch(e){if(epoch===api.epoch())$(name==="diagnostics"?"gateway-diagnostics":name==="maintenance"?"update-version":"mqtt-status").textContent=e.message;}}
$("gateway-backup").addEventListener("click",function(){action(this,"backup-result",async epoch=>{const password=$("backup-password").value;if(password.length<12)throw Error("Wpisz hasło kopii: minimum12 znaków.");const snapshot=await api.post("/api/gateway/backup",{});const encrypted=await encrypt(snapshot,password);if(epoch!==api.epoch())return;api.download("matter2supla-backup-encrypted.json",JSON.stringify(encrypted),"application/json");lastBackup=true;if(backupRequired){backupRequired=false;$("update-status").textContent="Kopia gotowa. Możesz rozpocząć aktualizację S3.";}$("backup-result").textContent="Pobrano szyfrowaną kopię. Zachowaj hasło w bezpiecznym miejscu.";});});
$("gateway-restore-preview").addEventListener("click",function(){action(this,"backup-result",async epoch=>{restoreData=null;$("gateway-restore").disabled=true;const file=$("backup-file").files[0];if(!file||file.size>160000)throw Error("Wybierz poprawny plik kopii.");const snapshot=await decrypt(JSON.parse(await file.text()),$("backup-password").value);if(epoch!==api.epoch())return;restoreData=snapshot.simulated?null:snapshot;$("backup-preview").textContent="Kopia NVS tej samej płytki i tożsamości SUPLA.\nLiczba urządzeń: "+snapshot.devices+"\nOdtworzenie przywróci zapisany stan urządzeń, kanałów, sieci i haseł; późniejsze zmiany zostaną zastąpione. Historia w Cloud nie jest przenoszona ani usuwana. Bramka zrestartuje się.";$("gateway-restore").disabled=!!snapshot.simulated;if(snapshot.simulated)$("backup-preview").textContent="DEMO: to podgląd szyfrowania, nie prawdziwa kopia urządzenia.";});});
$("gateway-restore").addEventListener("click",function(){action(this,"backup-result",async epoch=>{if(!restoreData||!confirm("Odtworzyć sprawdzoną kopię i zrestartować bramkę? Bieżąca konfiguracja zostanie zastąpiona kopią."))return;const data=restoreData;restoreData=null;const result=await api.post("/api/gateway/restore",data);if(epoch===api.epoch())$("backup-result").textContent=result.message;});});
async function verifyUpdateBoot(version,epoch,accepted){
  const deadline=Date.now()+90000;
  let lastVersion="";
  while(epoch===api.epoch() && Date.now()<deadline){
    // Give the server time to restart, then query the running application.
    await new Promise(resolve=>setTimeout(resolve,2500));
    if(epoch!==api.epoch())return;
    try{
      const response=await api.request("/api/gateway/diagnostics",{cache:"no-store",timeoutMs:3500});
      const status=await response.json();
      if(epoch!==api.epoch())return;
      lastVersion=status.firmware||"";
      if(lastVersion===version){
        $("update-version").textContent="Wersja S3: "+lastVersion;
        $("update-status").textContent="Bramka uruchomiła wersję "+version+". Kontrola startu może jeszcze trwać.";
        return;
      }
    }catch(_){/* HTTPS can be unavailable during restart. */}
  }
  if(epoch===api.epoch()){
    $("update-status").textContent=(accepted?"Bramka przyjęła obraz. ":"Utracono odpowiedź podczas aktualizacji. ")+
      "Nie potwierdzono uruchomienia "+version+"."+(lastVersion?" Ostatnia odczytana wersja: "+lastVersion+".":"");
  }
}
async function verifyRcpBoot(build,version,epoch){
  const deadline=Date.now()+690000;
  while(epoch===api.epoch() && Date.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,5000));
    if(epoch!==api.epoch())return;
    try{
      const response=await api.request("/api/gateway/diagnostics",{cache:"no-store",timeoutMs:3500});
      const d=await response.json();
      if(epoch!==api.epoch())return;
      const fields=String((d.s3_c6||{}).rcp_ota_status||"").split(":");
      if(Number(fields[1])!==build)continue;
      if(fields[0]==="confirmed"){
        $("update-status").textContent="C6 uruchomił i zatwierdził "+version+" (build "+build+").";
        return;
      }
      if(fields[0]==="rolled_back"){
        $("update-status").textContent="C6 wrócił do poprzedniego slotu.";
        return;
      }
      if(fields[0].startsWith("failed")||fields[0]==="rejected_downgrade"){
        $("update-status").textContent="Nie potwierdzono aktualizacji C6 ("+fields[0]+"). Sprawdź Diagnostykę.";
        return;
      }
    }catch(_){/* Panel can be unavailable while S3 restarts. */}
  }
  if(epoch===api.epoch())$("update-status").textContent="Nie potwierdzono działania nowej wersji C6. Otwórz Diagnostykę.";
}
let firmwareUpdateBusy=false;
async function installFirmware(button,targetC6){
 if(firmwareUpdateBusy)return;
 firmwareUpdateBusy=true;
 try{return await action(button,"update-status",async epoch=>{
  const status=$("update-status");
  if(!lastBackup){backupRequired=true;throw Error("Najpierw pobierz szyfrowaną kopię bramki.");}
  const file=$("update-file").files[0];
  if(!file||file.size<171||file.size>4194474)throw Error("Wybierz pakiet aktualizacji .m2s.");
  status.textContent="Sprawdzam plik aktualizacji…";
  const image=await file.arrayBuffer(),v=new DataView(image);
  if(epoch!==api.epoch())return;
  const magic=image.byteLength>=171?decoder.decode(new Uint8Array(image,0,7)):"";
  const isS3=magic==="M2SOTA3"&&v.getUint32(8,true)===3&&v.getUint32(12,true)===9&&v.getUint32(16,true)===image.byteLength-170;
  const isC6=magic==="M2SRCP1"&&v.getUint32(8,true)===1&&v.getUint32(12,true)===13&&v.getUint32(16,true)===image.byteLength-170;
  if(!isS3&&!isC6)
    throw Error("Pakiet nie jest poprawnym podpisanym obrazem S3 (M2SOTA3) ani radia C6 (M2SRCP1).");
  if(isC6!==targetC6)throw Error(targetC6?"Wybierz podpisany pakiet radia C6.":"Wybierz podpisany pakiet S3 albo użyj przycisku Aktualizuj radio C6.");
  const build=v.getUint32(20,true);
  const version=decoder.decode(new Uint8Array(image,24,32)).replace(/\0.*$/,"");
  const targetLabel=isC6?"radia ESP32-C6 po kablu USB-C (UART1)":"bramki ESP32-S3";
  if(!confirm("Zainstalować podpisaną wersję "+version+" dla "+targetLabel+"? Bramka uruchomi się ponownie.")){
    status.textContent="Anulowano aktualizację.";
    return;
  }
  const setOtaProg=(show,lbl,pct)=>{
   const box=$("ota-prog-box"),lEl=$("ota-prog-label"),pEl=$("ota-prog-pct"),fEl=$("ota-prog-fill");
   if(box&&box.classList)box.classList.toggle("show",!!show);
   if(lEl&&lbl!=null)lEl.textContent=lbl;
   if(pEl&&pct!=null)pEl.textContent=pct+"%";
   if(fEl&&fEl.style&&pct!=null)fEl.style.width=pct+"%";
  };
  status.textContent="Rozpoczęto aktualizację "+targetLabel+" ("+version+"). Przesyłam obraz i czekam na weryfikację…";
  const prog=$("update-progress");
  if(prog){prog.hidden=false;if(prog.removeAttribute)prog.removeAttribute("value");}
  setOtaProg(true,"Przesyłanie: "+targetLabel+" ("+version+")",35);
  if(button&&button.classList)button.classList.add("busy");
  const endpoint=isC6?"/api/gateway/update-rcp":"/api/gateway/update";
  try{
    await api.request(endpoint,{method:"POST",headers:{"Content-Type":"application/octet-stream"},
      body:image,timeoutMs:180000}).then(response=>response.json());
  }catch(error){
    if(prog)prog.hidden=true;
    setOtaProg(false);
    if(button&&button.classList)button.classList.remove("busy");
    if(epoch!==api.epoch())return;
    if(error.responseReceived)throw error;
    if(isC6){
      status.textContent="Utracono odpowiedź. Sprawdzam wynik aktualizacji C6 po restarcie…";
      await verifyRcpBoot(build,version,epoch);
      return;
    }
    status.textContent="Utracono odpowiedź podczas aktualizacji. Sprawdzam, jaka wersja działa…";
    await verifyUpdateBoot(version,epoch,false);
    return;
  }
  if(epoch!==api.epoch())return;
  setOtaProg(true,"Weryfikacja podpisu ECDSA i restart bramki…",100);
  if(isC6){
    status.textContent="Paczka C6 zapisana na S3. Czekam na przesłanie i potwierdzenie po restarcie…";
    await verifyRcpBoot(build,version,epoch);
    setOtaProg(false);
    return;
  }
  if(prog)prog.value=100;
  status.textContent="Obraz zweryfikowany. Czekam na restart i odpowiedź bramki…";
  await verifyUpdateBoot(version,epoch,true);
  if(prog)prog.hidden=true;
  setOtaProg(false);
  if(button&&button.classList)button.classList.remove("busy");
 });}finally{firmwareUpdateBusy=false;const p=$("update-progress");if(p)p.hidden=true;const b=$("ota-prog-box");if(b&&b.classList)b.classList.remove("show");if(button&&button.classList)button.classList.remove("busy");}
}
$("gateway-update").addEventListener("click",function(){return installFirmware(this,false);});
$("gateway-update-rcp").addEventListener("click",function(){return installFirmware(this,true);});
$("gateway-rollback").addEventListener("click",function(){action(this,"update-status",async epoch=>{if(!confirm("Uruchomić poprzednią potwierdzoną aplikację lub obraz odzyskiwania? Ustawienia NVS pozostaną bez zmian."))return;const result=await api.post("/api/gateway/rollback",{confirm:"ROLLBACK"});if(epoch===api.epoch())$("update-status").textContent=result.message;});});
$("cloud-map-download").addEventListener("click",function(){action(this,"cloud-map-result",async epoch=>{const map=await get("/api/gateway/cloud-map");if(epoch!==api.epoch())return;api.download("matter2supla-cloud-map.json",JSON.stringify(map,null,2),"application/json");$("cloud-map-result").textContent="Pobrano mapę numerów kanałów i podurządzeń, bez AuthKey i haseł. To nie zmienia publicznego Cloud.";});});
$("mqtt-save").addEventListener("click",function(){action(this,"mqtt-status",async epoch=>{const uri=$("mqtt-uri").value.trim();if($("mqtt-enabled").checked&&uri.startsWith("mqtt://")&&!confirm("Wybrano MQTT bez szyfrowania. Kontynuować dla tej sieci lokalnej?"))return;const result=await api.post("/api/mqtt",{enabled:$("mqtt-enabled").checked,uri,user:$("mqtt-user").value,password:$("mqtt-password").value,ca:$("mqtt-ca").value});$("mqtt-password").value="";if(epoch===api.epoch())$("mqtt-status").textContent=result.message;});});
let threadMapPending=false;
async function loadThreadMap(epoch){
 if(threadMapPending)return;
 threadMapPending=true;
 try{
  const data=await get("/api/thread/topology");
  if(epoch!==api.epoch())return;
  const isV2=typeof location!=="undefined"&&location.pathname==="/v6";
  const devices=isV2&&data.ok?await get("/api/devices").then(d=>Array.isArray(d.devices)?d.devices:[]).catch(()=>[]):[];
  if(epoch===api.epoch())renderThreadMap(data,devices);
 }finally{threadMapPending=false;}
}
function renderNamedThreadMap(svg,wrap,status,neighbors,devices){
 const byRloc=new Map();
 const rootSources=new Set(["c6_child","c6_router"]);
 devices.forEach(device=>{
  const link=device.telemetry?.thread;
  if(rootSources.has(link?.source)&&Number.isInteger(link.rloc16)&&link.rloc16>=0&&link.rloc16<65535){
   if(byRloc.has(link.rloc16))byRloc.set(link.rloc16,null);
   else byRloc.set(link.rloc16,device);
  }
 });
 const direct=neighbors.map(neighbor=>{
  const device=byRloc.get(neighbor.rloc16);
  return {id:device?String(device.node):null,name:device?.name||"0x"+Number(neighbor.rloc16).toString(16),
   rloc:neighbor.rloc16,child:!!neighbor.is_child,sleepy:!neighbor.rx_on_idle,
   rssi:neighbor.avg_rssi??neighbor.rssi,quality:neighbor.lqi_in,age:neighbor.age_s};
 });
 const directIds=new Set(direct.map(node=>node.id));
 const children=devices.flatMap(device=>{
  const link=device.telemetry?.thread;
  const parent=String(link?.parent_node??"");
  if(link?.source!=="matter_parent"||!directIds.has(parent)||directIds.has(String(device.node)))return [];
  return [{id:String(device.node),name:device.name||"Węzeł "+device.node,
   parent,child:true,sleepy:!!link.sleepy,rssi:link.average_rssi_dbm,quality:link.quality,age:link.last_heard_s}];
 });
 const visible=direct.slice(0,8);
 const placed=new Map();
 const small=visible.length<=2;
 const root={x:230,y:small?85:34};
 const top=small?50:94;
 visible.forEach((node,i)=>{
  node.x=i%2===0?95:365;
  node.y=top+Math.floor(i/2)*58;
  if(node.id)placed.set(node.id,node);
 });
 const childTop=small?140:top+Math.ceil(visible.length/2)*58;
 const shownChildren=children.filter(node=>placed.has(node.parent)).slice(0,4);
 shownChildren.forEach((node,i)=>{
  const parent=placed.get(node.parent);
  node.x=parent.x+(parent.x<230?25:-25);
  node.y=childTop+i*42;
 });
 const height=Math.max(170,(shownChildren.at(-1)?.y??visible.at(-1)?.y??85)+25);
 svg.setAttribute("viewBox","0 0 460 "+height);
 svg.replaceChildren();
 const add=(tag,attrs,label)=>{
  const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
  Object.entries(attrs).forEach(([key,value])=>el.setAttribute(key,String(value)));
  if(label!=null)el.textContent=label;
  svg.appendChild(el);
 };
 const color=node=>node.quality>=3?"#55d47a":node.quality===2?"#f0b85b":"#ff9d9d";
 const formatRssi=value=>Number.isFinite(value)&&value!==127?value+" dBm":"—";
 const drawEdge=(from,to)=>{
  const attrs={x1:from.x,y1:from.y,x2:to.x,y2:to.y,stroke:color(to),"stroke-width":to.child?2:2.5};
  if(to.child)attrs["stroke-dasharray"]="4 3";
  add("line",attrs);
 };
 visible.forEach(node=>drawEdge(root,node));
 shownChildren.forEach(node=>drawEdge(placed.get(node.parent),node));
 add("circle",{cx:root.x,cy:root.y,r:21,fill:"#12382a",stroke:"#55d47a","stroke-width":2});
 add("text",{x:root.x,y:root.y+4,fill:"#f3f7fb","font-size":11,"font-weight":700,"text-anchor":"middle"},"C6");
 visible.concat(shownChildren).forEach(node=>{
  add("circle",{cx:node.x,cy:node.y,r:node.child?12:15,fill:"var(--surface)",
   stroke:node.child?"#38bdf8":"#f59e0b","stroke-width":2});
  const label=node.name.length>24?node.name.slice(0,23)+"…":node.name;
  const childLabel=node.parent!=null;
  const left=node.x<230;
  add("text",{x:childLabel?node.x+(left?20:-20):node.x,y:childLabel?node.y+4:node.y-22,
   fill:"var(--muted)","font-size":10,"text-anchor":childLabel?(left?"start":"end"):"middle"},
   label+" ("+formatRssi(node.rssi)+")");
 });
 svg.removeAttribute("hidden");
 const additionalNodes = visible.length+shownChildren.length<direct.length+children.length;
 status.toggleAttribute("data-attention",additionalNodes || !direct.length);
 if(additionalNodes)status.textContent+=" · Pozostałe węzły w tabeli";
 if(!direct.length){wrap.textContent="Brak bezpośrednich sąsiadów Thread w tabeli bramki.";return;}
 const table=document.createElement("table");
 table.className="tmap-table";
 const header=table.createTHead().insertRow();
 ["RLOC16","Rola","RSSI","LQI","Wiek"].forEach(label=>{
  const cell=document.createElement("th");
  cell.scope="col";cell.textContent=label;header.appendChild(cell);
 });
 const body=table.createTBody();
 direct.concat(children).forEach(node=>{
  const row=body.insertRow(),name=row.insertCell();
  if(node.id!=null)name.title=node.name;
  if(node.rloc!=null){
   const address=document.createElement("span");
   address.className="mono";address.textContent="0x"+Number(node.rloc).toString(16);
   name.appendChild(address);
  }else name.textContent="—";
  row.insertCell().textContent=node.child?(node.sleepy?"Dziecko (SED)":"Dziecko (MED)"):"Router";
  row.insertCell().textContent=formatRssi(node.rssi);
  const pill=document.createElement("span");
  pill.className="pill "+(node.quality>=3?"ok":node.quality===2?"warn":"");
  pill.textContent=Number.isFinite(node.quality)?node.quality+"/3":"—";
  row.insertCell().appendChild(pill);
  row.insertCell().textContent=Number.isFinite(node.age)?node.age+" s":"—";
 });
 wrap.replaceChildren(table);
}
function renderThreadMap(data,devices){
 const isV6=typeof location!=="undefined"&&location.pathname==="/v6";
 const status=$("thread-map-status"),svg=$("thread-map-svg"),wrap=$("thread-map-table-wrap");
 if(!status||!svg||!wrap)return;
 if(!data||!data.ok){status.textContent=(data&&data.message)||"Nie udało się odczytać mapy Thread.";svg.setAttribute("hidden","");wrap.innerHTML="";return;}
 const neighbors=data.neighbors||[],routers=data.routers||[];
 status.textContent="Bramka: "+data.role+" (RLOC 0x"+Number(data.rloc16||0).toString(16)+", kanał "+data.channel+") · Sąsiedzi: "+neighbors.length+" · Routery w sieci: "+routers.length;
 if(isV6){
  renderNamedThreadMap(svg,wrap,status,neighbors,devices||[]);
  return;
 }
 const cx=320,cy=140,r=95;
 const nodes=neighbors.map((n,i)=>{const a=(2*Math.PI*i)/Math.max(1,neighbors.length)-Math.PI/2;return {x:cx+Math.cos(a)*r,y:cy+Math.sin(a)*r,n};});
 const lqiColor=q=>q>=3?"#55d47a":q===2?"#f0b85b":"#ff9d9d";
 let out="";
 nodes.forEach(pt=>{
  const col=lqiColor(pt.n.lqi_in);
  const rssiVal=pt.n.avg_rssi??pt.n.rssi??"—";
  out+='<line x1="'+cx+'" y1="'+cy+'" x2="'+pt.x.toFixed(1)+'" y2="'+pt.y.toFixed(1)+'" stroke="'+col+'" stroke-width="'+(pt.n.is_child?1.8:2.5)+'"'+(pt.n.is_child?' stroke-dasharray="4 3"':'')+'/>';
  const mx=((cx+pt.x)/2).toFixed(1),my=((cy+pt.y)/2-4).toFixed(1);
  out+='<text x="'+mx+'" y="'+my+'" fill="#9fb0c0" font-size="10" text-anchor="middle">'+rssiVal+' dBm</text>';
 });
 out+='<circle cx="'+cx+'" cy="'+cy+'" r="21" fill="#12382a" stroke="#55d47a" stroke-width="2"/><text x="'+cx+'" y="'+(cy+4)+'" fill="#f3f7fb" font-size="11" font-weight="700" text-anchor="middle">'+(isV6?'C6':'BR')+'</text>';
 nodes.forEach(pt=>{
  const fill="#0e1e2c",stroke=pt.n.is_child?"#38bdf8":"#f59e0b";
  const label="0x"+Number(pt.n.rloc16||0).toString(16);
  out+='<circle cx="'+pt.x.toFixed(1)+'" cy="'+pt.y.toFixed(1)+'" r="15" fill="'+fill+'" stroke="'+stroke+'" stroke-width="2"/>';
  out+='<text x="'+pt.x.toFixed(1)+'" y="'+(pt.y+3.5).toFixed(1)+'" fill="#f3f7fb" font-size="9.5" text-anchor="middle">'+label+'</text>';
 });
 svg.innerHTML=out;svg.removeAttribute("hidden");
 if(!neighbors.length){wrap.innerHTML='<p class="small">Brak bezpośrednich sąsiadów Thread w tabeli bramki.</p>';return;}
 wrap.innerHTML='<table class="thread-map-table"><thead><tr><th>RLOC16</th><th>Adres Ext</th><th>Typ</th><th>Śr. RSSI</th><th>LQI</th><th>Wiek</th></tr></thead><tbody>'+
  neighbors.map(n=>'<tr><td>0x'+Number(n.rloc16||0).toString(16)+'</td><td>'+String(n.ext_addr||"").slice(-8)+'</td><td>'+(n.is_child?(n.rx_on_idle?'Dziecko (sieć)':'Dziecko (bateria)'):'Router')+'</td><td>'+(n.avg_rssi??n.rssi??"—")+' dBm</td><td>'+(n.lqi_in??0)+'/3</td><td>'+(n.age_s??0)+' s</td></tr>').join("")+
  '</tbody></table>';
}
if($("thread-map-refresh"))$("thread-map-refresh").addEventListener("click",function(){
 action(this,"thread-map-status",async epoch=>{
  await loadThreadMap(epoch);
 });
});
setInterval(()=>{
 const current=api.activeTab?api.activeTab():tab;
 if(!document.hidden&&!active&&(current==="diagnostics"||current==="settings")&&api.authorized())refresh(current);
},5000);
return {refresh,clear};
};
})();
