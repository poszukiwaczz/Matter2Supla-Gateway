(function(){"use strict";
const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64=a=>{let s="";for(const n of new Uint8Array(a))s+=String.fromCharCode(n);return btoa(s);};
const bytes=s=>{if(typeof s!=="string"||s.length>160000)throw Error("Niepoprawny plik kopii.");return Uint8Array.from(atob(s),c=>c.charCodeAt(0));};
async function key(password,salt,usage){if(typeof password!=="string"||password.length<12||password.length>256)throw Error("Hasło kopii: od 12 do 256 znaków.");const seed=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:300000},seed,{name:"AES-GCM",length:256},false,usage);}
const aad=encoder.encode("Matter2Supla encrypted backup v1");
async function encrypt(snapshot,password){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));const k=await key(password,salt,["encrypt"]);const plain=encoder.encode(JSON.stringify(snapshot));try{const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},k,plain);return {format:"Matter2Supla encrypted backup",version:1,kdf:"PBKDF2-SHA256",iterations:300000,salt:b64(salt),iv:b64(iv),data:b64(ciphertext)};}finally{plain.fill(0);}}
async function decrypt(file,password){if(!file||file.format!=="Matter2Supla encrypted backup"||file.version!==1||file.kdf!=="PBKDF2-SHA256"||file.iterations!==300000)throw Error("Nieobsługiwany format kopii.");const salt=bytes(file.salt),iv=bytes(file.iv),ciphertext=bytes(file.data);if(salt.length!==16||iv.length!==12||ciphertext.length>100000)throw Error("Uszkodzona kopia.");const k=await key(password,salt,["decrypt"]);let plain;try{plain=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad},k,ciphertext));const snapshot=JSON.parse(decoder.decode(plain));if(!snapshot||snapshot.format!==3||typeof snapshot.image!=="string")throw Error("Niepoprawna zawartość kopii.");return snapshot;}catch(e){throw Error("Błędne hasło albo uszkodzona kopia.");}finally{if(plain)plain.fill(0);}}
window.GatewayBackup={encrypt,decrypt};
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
 const r=d.s3_c6||{},m=d.memory||{};
 const value=v=>v==null?"Brak danych":String(v);
 const bytes=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?(v/1024).toLocaleString("pl-PL",{minimumFractionDigits:1,maximumFractionDigits:1})+" KiB":"Brak danych";
 const memrow=(label,v)=>[label,bytes(v),null,typeof v==="number"?v.toLocaleString("pl-PL")+" B":null];
 const f=d.flash||{},cpu=d.cpu||{};
 const percent=v=>Number.isFinite(v)&&v>=0&&v<=100?v.toLocaleString("pl-PL",{maximumFractionDigits:1})+"%":null;
 const cpuRows=[["Obciążenie CPU S3",percent(cpu.load_pct)]];
 if(Array.isArray(cpu.core_load_pct))cpu.core_load_pct.forEach((load,core)=>cpuRows.push(["Rdzeń "+core,percent(load)]));
 const age=r.last_success_age_s==null?"Brak odpowiedzi":r.last_success_age_s+" s temu";
 const sections=[
  ["System",[...cpuRows,["Wersja S3",d.firmware],["Wersja C6",r.rcp_version],["Czas działania",d.uptime_s==null?null:d.uptime_s+" s"],["Powód restartu (ESP-IDF)",d.reset_reason]]],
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
 const nodes=sections.map(([title,rows])=>{const section=document.createElement("section");section.className="diagnostic-section";const h=document.createElement("h2");h.textContent=title;section.append(h);const dl=document.createElement("dl");for(const [label,v,state,hint] of rows){const row=document.createElement("div");row.className="diagnostic-row";const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value(v);if(hint)dd.title=hint;if(state)dd.className=state;row.append(dt,dd);dl.append(row);}section.append(dl);return section;});
 $("gateway-diagnostics").replaceChildren(...nodes);
 const kpi=$("diag-kpi-strip");
 if(kpi&&kpi.replaceChildren){
  const mkKpi=(label,val,sub,pct)=>{
   const box=document.createElement("div");box.className="bento-kpi";
   const sm=document.createElement("small");sm.textContent=label;
   const st=document.createElement("strong");st.textContent=val;
   const sb=document.createElement("div");sb.className="kpi-sub";sb.textContent=sub;
   const bar=document.createElement("div");bar.className="kpi-bar";
   const fill=document.createElement("i");if(fill.style)fill.style.width=Math.max(0,Math.min(100,Math.round(pct||0)))+"%";
   bar.append(fill);box.append(sm,st,sb,bar);return box;
  };
  const cpuPct=Number.isFinite(cpu.load_pct)?cpu.load_pct:0;
  const ramPct=m.internal_total>0?((m.internal_total-(m.internal_free||0))/m.internal_total)*100:0;
  const psPct=m.psram_total>0?((m.psram_total-(m.psram_free||0))/m.psram_total)*100:0;
  const flPct=f.app_partition_bytes>0?((f.app_image_bytes||0)/f.app_partition_bytes)*100:0;
  kpi.replaceChildren(
   mkKpi("Obciążenie CPU S3",percent(cpu.load_pct)||"Brak danych","Rdzenie S3",cpuPct),
   mkKpi("Wolny RAM wewn.",bytes(m.internal_free),"Zajęte: "+Math.round(ramPct)+"%",ramPct),
   mkKpi("Wolny PSRAM",bytes(m.psram_free),"Zajęte: "+Math.round(psPct)+"%",psPct),
   mkKpi("Zapas Flash aplikacji",bytes(f.app_partition_unused_bytes),"Partycja: "+(f.running_partition||"—"),flPct)
  );
 }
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
 channelSelect.replaceChildren(...options.map(ch=>{const opt=document.createElement("option");opt.value=ch;opt.textContent=String(ch);return opt;}));
 if(choice!=null)channelSelect.value=String(choice);
 const busy=!!t.updating;
 channelSelect.disabled=!t.can_change||busy||!options.length;
 channelSave.disabled=channelSelect.disabled;
 let state=t.channel==null?"Aktywny kanał niedostępny":"Aktywny kanał: "+t.channel;
 if(t.pending_channel!=null)state+=" · docelowy: "+t.pending_channel+(t.remaining_s==null?"":" · zostało "+t.remaining_s+" s");
 else if(busy)state+=" · trwa uzgadnianie zmiany sieci";
 else if(t.last_error)state+=" · ostatnia zmiana nie powiodła się (OpenThread "+t.last_error+")";
 $("thread-channel-state").textContent=state;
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
async function refresh(name){if(!api.authorized())return;tab=name;const epoch=api.epoch();if(name==="settings")return refreshSettings(epoch);try{if(name==="diagnostics"){const d=await get("/api/gateway/diagnostics");if(epoch===api.epoch()){renderDiagnostics(d);}}if(name==="maintenance"){const d=await get("/api/gateway/diagnostics");if(epoch===api.epoch()){$("update-version").textContent="Wersja S3: "+d.firmware;const r=d.s3_c6||{};if($("ota-ver-s3"))$("ota-ver-s3").textContent=d.firmware||"Brak danych";if($("ota-ver-c6"))$("ota-ver-c6").textContent=r.rcp_version?String(r.rcp_version).split(";")[0]:"Brak danych";$("gateway-update-rcp").hidden=!r.rcp_ota_status||r.rcp_ota_status==="disabled";}}if(name==="integrations"){const d=await get("/api/mqtt");if(epoch!==api.epoch())return;$("mqtt-enabled").checked=!!d.enabled;$("mqtt-uri").value=d.uri||"";$("mqtt-user").value=d.user||"";$("mqtt-ca").value=d.ca||"";$("mqtt-status").textContent=d.connected?"Połączono z brokerem":"Nie połączono";}}catch(e){if(epoch===api.epoch())$(name==="diagnostics"?"gateway-diagnostics":name==="maintenance"?"update-version":"mqtt-status").textContent=e.message;}}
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
  status.textContent="Rozpoczęto aktualizację "+targetLabel+" ("+version+"). Przesyłam obraz i czekam na weryfikację…";
  const prog=$("update-progress");
  if(prog){prog.hidden=false;if(prog.removeAttribute)prog.removeAttribute("value");}
  if(button&&button.classList)button.classList.add("busy");
  const endpoint=isC6?"/api/gateway/update-rcp":"/api/gateway/update";
  try{
    await api.request(endpoint,{method:"POST",headers:{"Content-Type":"application/octet-stream"},
      body:image,timeoutMs:180000}).then(response=>response.json());
  }catch(error){
    if(prog)prog.hidden=true;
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
  if(isC6){
    status.textContent="Paczka C6 zapisana na S3. Czekam na przesłanie i potwierdzenie po restarcie…";
    await verifyRcpBoot(build,version,epoch);
    return;
  }
  if(prog)prog.value=100;
  status.textContent="Obraz zweryfikowany. Czekam na restart i odpowiedź bramki…";
  await verifyUpdateBoot(version,epoch,true);
  if(prog)prog.hidden=true;
  if(button&&button.classList)button.classList.remove("busy");
 });}finally{firmwareUpdateBusy=false;const p=$("update-progress");if(p)p.hidden=true;if(button&&button.classList)button.classList.remove("busy");}
}
$("gateway-update").addEventListener("click",function(){return installFirmware(this,false);});
$("gateway-update-rcp").addEventListener("click",function(){return installFirmware(this,true);});
$("gateway-rollback").addEventListener("click",function(){action(this,"update-status",async epoch=>{if(!confirm("Uruchomić poprzednią potwierdzoną aplikację lub obraz odzyskiwania? Ustawienia NVS pozostaną bez zmian."))return;const result=await api.post("/api/gateway/rollback",{confirm:"ROLLBACK"});if(epoch===api.epoch())$("update-status").textContent=result.message;});});
$("cloud-map-download").addEventListener("click",function(){action(this,"cloud-map-result",async epoch=>{const map=await get("/api/gateway/cloud-map");if(epoch!==api.epoch())return;api.download("matter2supla-cloud-map.json",JSON.stringify(map,null,2),"application/json");$("cloud-map-result").textContent="Pobrano mapę numerów kanałów i podurządzeń, bez AuthKey i haseł. To nie zmienia publicznego Cloud.";});});
$("mqtt-save").addEventListener("click",function(){action(this,"mqtt-status",async epoch=>{const uri=$("mqtt-uri").value.trim();if($("mqtt-enabled").checked&&uri.startsWith("mqtt://")&&!confirm("Wybrano MQTT bez szyfrowania. Kontynuować dla tej sieci lokalnej?"))return;const result=await api.post("/api/mqtt",{enabled:$("mqtt-enabled").checked,uri,user:$("mqtt-user").value,password:$("mqtt-password").value,ca:$("mqtt-ca").value});$("mqtt-password").value="";if(epoch===api.epoch())$("mqtt-status").textContent=result.message;});});
function renderThreadMap(data){
 const status=$("thread-map-status"),svg=$("thread-map-svg"),wrap=$("thread-map-table-wrap");
 if(!status||!svg||!wrap)return;
 if(!data||!data.ok){status.textContent=(data&&data.message)||"Nie udało się odczytać mapy Thread.";svg.hidden=true;wrap.innerHTML="";return;}
 const neighbors=data.neighbors||[],routers=data.routers||[];
 status.textContent="Bramka: "+data.role+" (RLOC 0x"+Number(data.rloc16||0).toString(16)+", kanał "+data.channel+") · Sąsiedzi: "+neighbors.length+" · Routery w sieci: "+routers.length;
 const cx=320,cy=140,r=95;
 const nodes=neighbors.map((n,i)=>{const a=(2*Math.PI*i)/Math.max(1,neighbors.length)-Math.PI/2;return {x:cx+Math.cos(a)*r,y:cy+Math.sin(a)*r,n};});
 const lqiColor=q=>q>=3?"#55d47a":q===2?"#f0b85b":"#ff9d9d";
 let out="";
 nodes.forEach(pt=>{
  const col=lqiColor(pt.n.lqi_in);
  out+='<line x1="'+cx+'" y1="'+cy+'" x2="'+pt.x.toFixed(1)+'" y2="'+pt.y.toFixed(1)+'" stroke="'+col+'" stroke-width="'+(pt.n.is_child?1.6:2.6)+'"'+(pt.n.is_child?' stroke-dasharray="4 3"':'')+'/>';
  const mx=((cx+pt.x)/2).toFixed(1),my=((cy+pt.y)/2-4).toFixed(1);
  out+='<text x="'+mx+'" y="'+my+'" fill="currentColor" font-size="10" text-anchor="middle" opacity="0.85">'+pt.n.avg_rssi+' dBm</text>';
 });
 out+='<circle cx="'+cx+'" cy="'+cy+'" r="24" fill="#133b2c" stroke="#55d47a" stroke-width="2.5"/><text x="'+cx+'" y="'+(cy+4)+'" fill="#f4f7fb" font-size="11" font-weight="700" text-anchor="middle">BR</text>';
 nodes.forEach(pt=>{
  const fill=pt.n.is_child?"#1c2e3f":"#14362a",stroke=lqiColor(pt.n.lqi_in);
  const label="0x"+Number(pt.n.rloc16||0).toString(16);
  out+='<circle cx="'+pt.x.toFixed(1)+'" cy="'+pt.y.toFixed(1)+'" r="18" fill="'+fill+'" stroke="'+stroke+'" stroke-width="2"/>';
  out+='<text x="'+pt.x.toFixed(1)+'" y="'+(pt.y+4).toFixed(1)+'" fill="currentColor" font-size="10" text-anchor="middle">'+label+'</text>';
 });
 svg.innerHTML=out;svg.hidden=false;
 if(!neighbors.length){wrap.innerHTML='<p class="small">Brak bezpośrednich sąsiadów Thread w tabeli bramki.</p>';return;}
 wrap.innerHTML='<table class="thread-map-table"><thead><tr><th>RLOC16</th><th>Adres Ext</th><th>Typ</th><th>Śr. RSSI</th><th>LQI</th><th>Wiek</th></tr></thead><tbody>'+
  neighbors.map(n=>'<tr><td>0x'+Number(n.rloc16||0).toString(16)+'</td><td>'+String(n.ext_addr||"").slice(-8)+'</td><td>'+(n.is_child?(n.rx_on_idle?'Dziecko (sieć)':'Dziecko (bateria)'):'Router')+'</td><td>'+n.avg_rssi+' dBm</td><td>'+n.lqi_in+'/3</td><td>'+n.age_s+' s</td></tr>').join("")+
  '</tbody></table>';
}
if($("thread-map-refresh"))$("thread-map-refresh").addEventListener("click",function(){
 action(this,"thread-map-status",async epoch=>{
  const data=await get("/api/thread/topology");
  if(epoch===api.epoch())renderThreadMap(data);
 });
});
setInterval(()=>{
 const current=api.activeTab?api.activeTab():tab;
 if(!document.hidden&&!active&&(current==="diagnostics"||current==="settings")&&api.authorized())refresh(current);
},5000);
return {refresh,clear};
};
})();
