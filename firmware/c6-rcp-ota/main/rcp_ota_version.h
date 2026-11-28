#pragma once
#include "sdkconfig.h"
#if CONFIG_IDF_TARGET_ESP32C5
#define RCP_OTA_VERSION "1.1.2-c5-xiao"
#else
#define RCP_OTA_VERSION "1.1.2-c6-ota"
#endif
#define RCP_OTA_BUILD 10102
