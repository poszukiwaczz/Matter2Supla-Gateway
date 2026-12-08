#pragma once
#include <cstdint>
#include <esp_err.h>
#include <cJSON.h>
namespace matter_ota {
void init();
void forget(uint64_t node);
bool candidate_allowed(uint64_t node,uint32_t version);
void observed(uint64_t node,uint32_t version,const char *text);
void on_candidate_available(uint64_t node,uint32_t version,const char *text,uint64_t image_bytes);
void on_up_to_date(uint64_t node);
esp_err_t check(uint64_t node);
esp_err_t install(uint64_t node,uint32_t version);
esp_err_t cancel(uint64_t node);
void on_bdx_init(uint64_t node);
void on_bdx_progress(uint64_t node,uint64_t bytes_sent,uint64_t total_bytes);
void on_bdx_complete(uint64_t node);
void on_bdx_error(uint64_t node,const char *reason);
void on_apply_requested(uint64_t node);
void on_applied(uint64_t node,uint32_t version);
cJSON *snapshot(uint64_t node);
}
