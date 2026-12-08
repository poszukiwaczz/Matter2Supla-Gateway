#include "matter_ota.h"
#include "matter_discovery.h"
#include "quick_add.h"
#include <esp_attr.h>
#include <esp_matter_controller_client.h>
#include <esp_matter_controller_cluster_command.h>
#include <esp_matter_ota_provider.h>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <algorithm>
#include <cstring>
#include <cstdio>
#include <memory>
namespace matter_ota {
namespace {
using esp_matter::ota_provider::EspOtaProvider;
enum class Phase : uint8_t { Idle=0, UpToDate, Downloading, Transferring, Downloaded, Applying, Applied, Failed };
struct State {
    uint64_t node=0;
    uint32_t current=0,approved=0;
    char text[40]{};
    bool has_current=false;
    int64_t checked=0;
    Phase phase=Phase::Idle;
    uint64_t bytes_sent=0,total_bytes=0;
    char error[96]{};
    bool has_candidate=false;
    bool authorized=false;
    uint32_t avail_version=0;
    char avail_text[40]{};
    uint64_t avail_bytes=0;
};
State states[64]; // Scale64 registry-bound storage (PSRAM extram_bss)
DRAM_ATTR StaticSemaphore_t s_mutex_buf;
SemaphoreHandle_t s_mutex=nullptr;
void ensure_mutex(){if(!s_mutex)s_mutex=xSemaphoreCreateMutexStatic(&s_mutex_buf);}
struct OtaLock {
    OtaLock(){ensure_mutex();xSemaphoreTake(s_mutex,portMAX_DELAY);}
    ~OtaLock(){xSemaphoreGive(s_mutex);}
};
const State *find_state_locked(uint64_t node) {
    if (!node) return nullptr;
    for(const auto &s:states)if(s.node==node)return &s;
    return nullptr;
}
State *state_locked(uint64_t node) {
    if (!node || !quick_add_device_exists(node)) return nullptr;
    for(auto &s:states)if(s.node==node)return &s;
    for(auto &s:states)if(!s.node){s.node=node;return &s;}
    return nullptr;
}
chip::ScopedNodeId peer(uint64_t node) {
    auto *comm = esp_matter::controller::matter_controller_client::get_instance().get_commissioner();
    return chip::ScopedNodeId(node, comm ? comm->GetFabricIndex() : chip::kUndefinedFabricIndex);
}
// Use discovered OTA Requestor (0x002A) endpoint if available; otherwise default to Root Node EP 0 per Matter spec.
int requestor_endpoint(uint64_t node) {
    std::unique_ptr<cJSON,decltype(&cJSON_Delete)> s(matter_discovery::snapshot_json(),cJSON_Delete);
    if(s && cJSON_GetNumberValue(cJSON_GetObjectItem(s.get(),"node"))==node) {
        const auto *st=cJSON_GetStringValue(cJSON_GetObjectItem(s.get(),"state"));
        if(st && strcmp(st,"complete")==0) {
            const auto *eps=cJSON_GetObjectItem(s.get(),"endpoints");
            for(int i=0;i<cJSON_GetArraySize(eps);++i) {
                const auto *ep=cJSON_GetArrayItem(eps,i),*clusters=cJSON_GetObjectItem(ep,"servers");
                for(int j=0;j<cJSON_GetArraySize(clusters);++j)
                    if(cJSON_GetNumberValue(cJSON_GetArrayItem(clusters,j))==0x2a)
                        return cJSON_GetNumberValue(cJSON_GetObjectItem(ep,"id"));
            }
        }
    }
    return 0;
}
// AnnouncementReason: 0=SimpleAnnouncement, 1=UpdateAvailable, 2=UrgentUpdateAvailable
esp_err_t announce(uint64_t node,int endpoint,uint8_t reason) {
    auto *comm = esp_matter::controller::matter_controller_client::get_instance().get_commissioner();
    if (!comm) return ESP_ERR_INVALID_STATE;
    const auto provider=comm->GetNodeId();
    char payload[192];
    snprintf(payload,sizeof(payload),"{\"0:U64\":\"%llu\",\"1:U16\":%u,\"2:U8\":%u,\"4:U16\":0}",
             (unsigned long long)provider,(unsigned)CONFIG_ESP_MATTER_CONTROLLER_VENDOR_ID,(unsigned)reason);
    return esp_matter::controller::send_invoke_cluster_command(node,endpoint,0x2a,0,payload);
}
}
void init(){ensure_mutex();EspOtaProvider::GetInstance().SetOtaAllowedDefault(false);}
void forget(uint64_t node){
    EspOtaProvider::GetInstance().DisableOtaForNode(peer(node));
    EspOtaProvider::GetInstance().RemoveOtaRequestorEntry(peer(node));
    OtaLock lock;
    for(auto &s:states)if(s.node==node)s={};
}
bool candidate_allowed(uint64_t node,uint32_t version){
    OtaLock lock;
    const auto *s=find_state_locked(node);
    return s && s->approved==version;
}
void observed(uint64_t node,uint32_t version,const char *text) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->current=version;s->has_current=true;
    if(text && text[0])snprintf(s->text,sizeof(s->text),"%s",text);
}
void on_candidate_available(uint64_t node,uint32_t version,const char *text,uint64_t image_bytes) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->has_candidate=true;s->avail_version=version;s->avail_bytes=image_bytes;s->phase=Phase::Idle;
    if(text)snprintf(s->avail_text,sizeof(s->avail_text),"%s",text);
    else s->avail_text[0]=0;
}
void on_up_to_date(uint64_t node) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::UpToDate;s->has_candidate=false;s->authorized=false;
}
void on_bdx_init(uint64_t node) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::Downloading;s->bytes_sent=0;s->error[0]=0;
}
void on_bdx_progress(uint64_t node,uint64_t bytes_sent,uint64_t total_bytes) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::Transferring;s->bytes_sent=bytes_sent;
    if(total_bytes>0)s->total_bytes=total_bytes;
}
void on_bdx_complete(uint64_t node) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::Downloaded;
    if(s->total_bytes>0)s->bytes_sent=s->total_bytes;
}
void on_bdx_error(uint64_t node,const char *reason) {
    {
        OtaLock lock;
        auto *s=state_locked(node);
        if(s){
            if(s->phase!=Phase::Failed || !s->error[0])
                snprintf(s->error,sizeof(s->error),"%s",reason?reason:"Blad transferu BDX");
            s->phase=Phase::Failed;
            s->authorized=false;
        }
    }
    EspOtaProvider::GetInstance().DisableOtaForNode(peer(node));
}
void on_apply_requested(uint64_t node) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::Applying;
}
void on_applied(uint64_t node,uint32_t version) {
    OtaLock lock;
    auto *s=state_locked(node);if(!s)return;
    s->phase=Phase::Applied;s->approved=0;s->authorized=false;s->has_candidate=false;
    if(version>0){s->current=version;s->has_current=true;if(s->avail_version==version && s->avail_text[0])snprintf(s->text,sizeof(s->text),"%s",s->avail_text);}
}
esp_err_t check(uint64_t node) {
    if(!quick_add_device_exists(node))return ESP_ERR_NOT_FOUND;
    int ep=requestor_endpoint(node);if(ep<0)return ESP_ERR_NOT_SUPPORTED;
    auto &provider=EspOtaProvider::GetInstance();auto *entry=provider.FindOtaRequestorEntry(peer(node));
    if(entry && (entry->mOtaAllowed || entry->mOtaAllowedOnce))return ESP_ERR_INVALID_STATE;
    {
        OtaLock lock;
        auto *s=state_locked(node);if(!s)return ESP_ERR_NO_MEM;
        if(s->checked && esp_timer_get_time()-s->checked<30000000)return ESP_ERR_INVALID_STATE;
        s->phase=Phase::Idle;s->bytes_sent=0;s->total_bytes=0;s->error[0]=0;
        s->has_candidate=false;s->authorized=false;s->avail_version=0;s->avail_text[0]=0;s->avail_bytes=0;
    }
    if(entry){entry->mHasNewVersion=false;entry->mSoftwareVersion=0;entry->mSoftwareVersionString[0]=0;}
    auto error=announce(node,ep,0);
    if(error==ESP_OK){OtaLock lock;if(auto *s=state_locked(node))s->checked=esp_timer_get_time();}
    return error;
}
esp_err_t install(uint64_t node,uint32_t version) {
    if(!quick_add_device_exists(node))return ESP_ERR_NOT_FOUND;
    int ep=requestor_endpoint(node);if(ep<0)return ESP_ERR_NOT_SUPPORTED;
    auto &provider=EspOtaProvider::GetInstance();auto *entry=provider.FindOtaRequestorEntry(peer(node));
    {
        OtaLock lock;
        auto *s=state_locked(node);
        if(!s || !s->has_current || !entry || !entry->mHasNewVersion || entry->mSoftwareVersion!=version || version<=s->current ||
           !s->checked || esp_timer_get_time()-s->checked>600000000)return ESP_ERR_INVALID_STATE;
        // Only the checked node may perform one update. Other requestors stay denied.
        s->approved=version;s->phase=Phase::Idle;s->bytes_sent=0;s->total_bytes=entry->mOtaImageSize;s->error[0]=0;
        s->has_candidate=false;s->authorized=true;
    }
    entry->mHasNewVersion=false;
    auto error=provider.EnableOtaForNode(peer(node),true);
    if(error!=ESP_OK){OtaLock lock;if(auto *s=state_locked(node))s->authorized=false;return error;}
    // Use UrgentUpdateAvailable (2) so devices that just queried during check() immediately re-query and start BDX.
    error=announce(node,ep,2);
    if(error!=ESP_OK){
        provider.DisableOtaForNode(peer(node));
        OtaLock lock;if(auto *s=state_locked(node))s->authorized=false;
    }
    return error;
}
esp_err_t cancel(uint64_t node) {
    if(!quick_add_device_exists(node))return ESP_ERR_NOT_FOUND;
    EspOtaProvider::GetInstance().DisableOtaForNode(peer(node));
    OtaLock lock;
    auto *s=state_locked(node);
    if(s){
        s->approved=0;s->phase=Phase::Idle;s->bytes_sent=0;s->total_bytes=0;s->error[0]=0;
        s->checked=0;s->has_candidate=false;s->authorized=false;s->avail_version=0;s->avail_text[0]=0;s->avail_bytes=0;
    }
    return ESP_OK;
}
// Lock-free with respect to ScopedChipStackLock: reads only our local State snapshot under s_mutex
// so WebUI progress polling never stalls while the CHIP task is streaming BDX blocks over HTTPS/Thread.
cJSON *snapshot(uint64_t node) {
    State snap{};
    bool found=false;
    {
        OtaLock lock;
        if(const auto *s=find_state_locked(node)){snap=*s;found=true;}
    }
    auto *out=cJSON_CreateObject();if(!out)return nullptr;
    const bool available=found && snap.has_candidate && snap.has_current && snap.avail_version>snap.current;
    const bool allowed=found && snap.authorized;
    const char *status="idle";
    if(found && snap.phase==Phase::Downloading) status="downloading";
    else if(found && snap.phase==Phase::Transferring) status="transferring";
    else if(found && snap.phase==Phase::Downloaded) status="downloaded";
    else if(found && snap.phase==Phase::Applying) status="applying";
    else if(found && snap.phase==Phase::Applied) status="applied";
    else if(found && snap.phase==Phase::Failed) status="failed";
    else if(found && snap.phase==Phase::UpToDate) status="up_to_date";
    else if(allowed) status="authorized";
    else if(available) status="available";
    else if(!found || !snap.checked) status="idle";
    else status=(esp_timer_get_time()-snap.checked<90000000)?"waiting":"no_confirmed_update";
    cJSON_AddBoolToObject(out,"ok",true);cJSON_AddNumberToObject(out,"node",node);
    cJSON_AddStringToObject(out,"state",status);cJSON_AddStringToObject(out,"catalog","CSA DCL MainNet");
    cJSON_AddBoolToObject(out,"supported",true);
    if(found && snap.has_current){
        cJSON_AddNumberToObject(out,"current_version",snap.current);
        if(snap.text[0])cJSON_AddStringToObject(out,"current_version_string",snap.text);
    }
    if(available){
        cJSON_AddNumberToObject(out,"available_version",snap.avail_version);
        if(snap.avail_text[0])cJSON_AddStringToObject(out,"available_version_string",snap.avail_text);
        cJSON_AddNumberToObject(out,"image_bytes",(double)snap.avail_bytes);
    } else if(found && (snap.total_bytes>0 || snap.bytes_sent>0)) {
        const uint64_t total=snap.total_bytes?snap.total_bytes:snap.avail_bytes;
        cJSON_AddNumberToObject(out,"bytes_sent",(double)snap.bytes_sent);
        if(total>0){
            cJSON_AddNumberToObject(out,"image_bytes",(double)total);
            const unsigned pct=(unsigned)std::min<uint64_t>(100ULL,(snap.bytes_sent*100ULL)/total);
            cJSON_AddNumberToObject(out,"percent",pct);
        }
    }
    if(found && snap.error[0]) cJSON_AddStringToObject(out,"error",snap.error);
    return out;
}
}
