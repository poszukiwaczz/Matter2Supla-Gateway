#include "driver/gpio.h"
#include "driver/rmt_tx.h"
#include "esp_rom_sys.h"
#include "soc/usb_serial_jtag_struct.h"

/*
   This example code is in the Public Domain (or CC0 licensed, at your option.)

   Unless required by applicable law or agreed to in writing, this
   software is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
   CONDITIONS OF ANY KIND, either express or implied.
*/

#include <cJSON.h>
#include <atomic>
#include <driver/uart.h>
#include <esp_attr.h>
#include <esp_err.h>
#include <esp_console.h>
#include <esp_debug_helpers.h>
#include <esp_heap_caps.h>
#include <esp_log.h>
#include <esp_ota_ops.h>
#include <esp_partition.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <nvs_flash.h>

#include <esp_matter.h>
#include <esp_matter_console.h>
#include <esp_matter_controller_client.h>
#include <esp_matter_controller_console.h>
#include <esp_matter_controller_utils.h>
#include <esp_matter_ota.h>
#if CONFIG_OPENTHREAD_BORDER_ROUTER
#include <esp_openthread.h>
#include <esp_openthread_border_router.h>
#include <esp_openthread_lock.h>
#include <openthread/dataset.h>
#include <openthread/dataset_ftd.h>
#include <openthread/ip6.h>
#include <openthread/thread.h>
#include <esp_ot_config.h>
#include <esp_spiffs.h>
#include <platform/ThreadStackManager.h>
#include <app/server/Dnssd.h>
#if defined(CONFIG_AUTO_UPDATE_RCP)
#include <esp_ot_rcp_update.h>
#include <esp_rcp_update.h>
#endif
#include <platform/ESP32/OpenthreadLauncher.h>
#endif // CONFIG_OPENTHREAD_BORDER_ROUTER
#include <common_macros.h>

// --- lab: mini-panel WWW do szybkiego dodawania urzadzen Matter po kodzie QR ---
#include "quick_add.h"
#include "gateway_services.h"
#include "matter_ota.h"
#include "wifi_manager.h"

#include <platform/ConnectivityManager.h>
#include <app/server/Server.h>
#include <credentials/FabricTable.h>

#ifdef CONFIG_CUSTOM_REVOKED_DAC_CHAIN_CHECK
#include <esp_matter_da_revocation_delegate.h>
#include <revocation_set/json_set_da_revocation_delegate.h>
extern const uint8_t revocation_set_json_start[] asm("_binary_revocation_set_json_start");
extern const uint8_t revocation_set_json_end[] asm("_binary_revocation_set_json_end");
static chip::Credentials::json_set_da_revocation_delegate s_custom_delegate((const char *)revocation_set_json_start,
                                                                            (const char *)revocation_set_json_end);
#endif

static const char *TAG = "app_main";
uint16_t switch_endpoint_id = 0;

#if CONFIG_OPENTHREAD_BORDER_ROUTER
namespace {

std::atomic<bool> s_sta_got_ip{false};
std::atomic<bool> s_thread_br_initialized{false};
std::atomic<bool> s_rcp_probe_bypass{false};
std::atomic<bool> s_openthread_ready{false};

uint16_t rcp_hdlc_fcs(const uint8_t *data, size_t len)
{
    uint16_t fcs = 0xFFFFu;
    for (size_t i = 0; i < len; ++i) {
        fcs ^= data[i];
        for (int bit = 0; bit < 8; ++bit) {
            fcs = (fcs & 1u) ? static_cast<uint16_t>((fcs >> 1) ^ 0x8408u) : static_cast<uint16_t>(fcs >> 1);
        }
    }
    return static_cast<uint16_t>(fcs ^ 0xFFFFu);
}

void rcp_hdlc_push(uint8_t *dst, size_t &pos, uint8_t b)
{
    if (b == 0x7Eu || b == 0x7Du || b == 0x11u || b == 0x13u || b == 0xF8u) {
        dst[pos++] = 0x7Du;
        dst[pos++] = static_cast<uint8_t>(b ^ 0x20u);
    } else {
        dst[pos++] = b;
    }
}

void try_init_thread_br()
{
    if (s_thread_br_initialized.load() || !s_sta_got_ip.load()) return;
    if (!s_openthread_ready.load()) return;
    esp_openthread_set_backbone_netif(esp_netif_get_handle_from_ifkey("WIFI_STA_DEF"));
    esp_openthread_lock_acquire(portMAX_DELAY);
    esp_err_t br_err = esp_openthread_border_router_init();
    otInstance *instance = esp_openthread_get_instance();
    otError thread_err = OT_ERROR_INVALID_STATE;
    if (br_err == ESP_OK && instance != nullptr) {
        thread_err = OT_ERROR_NONE;
        // Generate unique credentials once; preserve the same network on reboot.
        if (!otDatasetIsCommissioned(instance)) {
            otOperationalDataset dataset = {};
            thread_err = otDatasetCreateNewNetwork(instance, &dataset);
            if (thread_err == OT_ERROR_NONE) thread_err = otDatasetSetActive(instance, &dataset);
        }
        if (thread_err == OT_ERROR_NONE) thread_err = otIp6SetEnabled(instance, true);
        if (thread_err == OT_ERROR_NONE) thread_err = otThreadSetEnabled(instance, true);
    }
    esp_openthread_lock_release();
    if (br_err == ESP_OK && thread_err == OT_ERROR_NONE) {
        s_thread_br_initialized.store(true);
    }
    ESP_LOGI(TAG, "Thread startup: BR=%s, Thread=%d", esp_err_to_name(br_err), (int)thread_err);
}

} // namespace

extern "C" bool m2s_openthread_is_ready()
{
    return s_openthread_ready.load();
}

extern "C" void m2s_openthread_set_ready(bool ready)
{
    s_openthread_ready.store(ready);
}

// Non-blocking Spinel HDLC probe on UART1 so S3 can boot Wi-Fi & HTTPS panel even if C6 is disconnected.
extern "C" bool m2s_c6_rcp_probe(int max_attempts)
{
    if (s_rcp_probe_bypass.load() || s_openthread_ready.load()) return true;
#if CONFIG_OPENTHREAD_RADIO_SPINEL_UART
    const uart_port_t port = UART_NUM_1;
    const uart_config_t cfg = {
        .baud_rate = CONFIG_M2S_RCP_UART_BAUDRATE,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .rx_flow_ctrl_thresh = 0,
        .source_clk = UART_SCLK_DEFAULT,
    };
    if (uart_driver_install(port, 1024, 512, 0, nullptr, 0) != ESP_OK) return false;
    uart_param_config(port, &cfg);
    uart_set_pin(port, static_cast<gpio_num_t>(CONFIG_M2S_RCP_UART_TX_PIN),
                 static_cast<gpio_num_t>(CONFIG_M2S_RCP_UART_RX_PIN),
                 UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);

    // Spinel CMD_PROP_VALUE_GET(SPINEL_PROP_PROTOCOL_VERSION = 1) with FLG=2, IID=0, TID=1
    const uint8_t req[3] = {0x81u, 0x02u, 0x01u};
    const uint16_t req_fcs = rcp_hdlc_fcs(req, sizeof(req));
    uint8_t tx[20];
    size_t tx_len = 0;
    tx[tx_len++] = 0x7Eu;
    for (uint8_t b : req) rcp_hdlc_push(tx, tx_len, b);
    rcp_hdlc_push(tx, tx_len, static_cast<uint8_t>(req_fcs & 0xFFu));
    rcp_hdlc_push(tx, tx_len, static_cast<uint8_t>((req_fcs >> 8) & 0xFFu));
    tx[tx_len++] = 0x7Eu;

    bool found = false;
    uint8_t frame[128];
    if (max_attempts < 1) max_attempts = 1;
    for (int attempt = 0; attempt < max_attempts && !found; ++attempt) {
        uart_flush_input(port);
        uart_write_bytes(port, tx, tx_len);
        uart_wait_tx_done(port, pdMS_TO_TICKS(30));

        const int64_t deadline = esp_timer_get_time() + 250000LL; // 250 ms per attempt
        size_t flen = 0;
        bool in_frame = false;
        bool escaped = false;
        while (esp_timer_get_time() < deadline && !found) {
            uint8_t rx[64];
            int n = uart_read_bytes(port, rx, sizeof(rx), pdMS_TO_TICKS(20));
            for (int i = 0; i < n; ++i) {
                const uint8_t b = rx[i];
                if (b == 0x7Eu) {
                    if (in_frame && flen >= 5) {
                        const uint16_t rx_fcs = static_cast<uint16_t>(frame[flen - 2]) |
                                                static_cast<uint16_t>(frame[flen - 1] << 8);
                        if ((frame[0] & 0xC0u) == 0x80u && rcp_hdlc_fcs(frame, flen - 2) == rx_fcs) {
                            found = true;
                            break;
                        }
                    }
                    in_frame = true;
                    flen = 0;
                    escaped = false;
                } else if (in_frame) {
                    if (escaped) {
                        if (flen < sizeof(frame)) frame[flen++] = static_cast<uint8_t>(b ^ 0x20u);
                        escaped = false;
                    } else if (b == 0x7Du) {
                        escaped = true;
                    } else if (flen < sizeof(frame)) {
                        frame[flen++] = b;
                    }
                }
            }
        }
    }
    uart_driver_delete(port);
    return found;
#else
    return true;
#endif
}

// Called periodically by gateway_services when S3 booted without C6.
// Once C6 responds on UART1, initializes OpenThread & Border Router live without rebooting S3.
extern "C" bool m2s_try_deferred_thread_start()
{
    if (s_openthread_ready.load()) {
        try_init_thread_br();
        return true;
    }
    if (!m2s_c6_rcp_probe(1)) return false;

    ESP_LOGI(TAG, "C6 RCP detected on UART1; starting OpenThread stack without S3 reboot");
    s_rcp_probe_bypass.store(true);
    CHIP_ERROR err = CHIP_NO_ERROR;
    {
        esp_matter::lock::ScopedChipStackLock lock(portMAX_DELAY);
        err = chip::DeviceLayer::ThreadStackMgr().InitThreadStack();
        if (err == CHIP_NO_ERROR) {
            err = chip::DeviceLayer::ConnectivityMgr().SetThreadDeviceType(
                chip::DeviceLayer::ConnectivityManager::kThreadDeviceType_Router);
        }
        if (err == CHIP_NO_ERROR) {
            err = chip::DeviceLayer::ThreadStackMgr().StartThreadTask();
        }
    }
    s_rcp_probe_bypass.store(false);
    if (err != CHIP_NO_ERROR) {
        ESP_LOGW(TAG, "Deferred Thread init failed: %" CHIP_ERROR_FORMAT, err.Format());
        return false;
    }

    try_init_thread_br();
    {
        esp_matter::lock::ScopedChipStackLock lock(portMAX_DELAY);
        if (chip::DeviceLayer::ConnectivityMgr().IsThreadProvisioned() &&
            chip::Server::GetInstance().GetFabricTable().FabricCount() != 0) {
            chip::app::DnssdServer::Instance().StartServer();
        }
    }
    return s_openthread_ready.load();
}
#else
extern "C" bool m2s_openthread_is_ready() { return true; }
extern "C" void m2s_openthread_set_ready(bool) {}
extern "C" bool m2s_c6_rcp_probe(int) { return true; }
extern "C" bool m2s_try_deferred_thread_start() { return true; }
#endif // CONFIG_OPENTHREAD_BORDER_ROUTER

static void app_event_cb(const ChipDeviceEvent *event, intptr_t arg)
{
    switch (event->Type) {
    case chip::DeviceLayer::DeviceEventType::PublicEventTypes::kInterfaceIpAddressChanged:
        ESP_LOGI(TAG, "Interface IP Address changed");
        break;
    case chip::DeviceLayer::DeviceEventType::kESPSystemEvent:
        if (event->Platform.ESPSystemEvent.Base == IP_EVENT &&
                event->Platform.ESPSystemEvent.Id == IP_EVENT_STA_GOT_IP) {
#if CONFIG_OPENTHREAD_BORDER_ROUTER
            s_sta_got_ip.store(true);
            try_init_thread_br();
#endif
        }
        break;
    default:
        break;
    }
}

static int startup_trace_command(int, char **)
{
    // Physical UART diagnostic used after startup has stopped creating tasks.
    return esp_backtrace_print_all_tasks(16);
}

// Force onboard WS2812 RGB LED (GPIO48 on DevKitC-1 v1.1/YD-ESP32-S3, GPIO38 on v1.0)
// to RGB(0,0,0) on boot and hold the data line LOW so power-on glitches never leave it lit.
static void turn_off_ws2812_pin(gpio_num_t pin)
{
    rmt_channel_handle_t chan = nullptr;
    rmt_tx_channel_config_t tx_cfg = {};
    tx_cfg.gpio_num = pin;
    tx_cfg.clk_src = RMT_CLK_SRC_DEFAULT;
    tx_cfg.resolution_hz = 10000000; // 10 MHz -> 100 ns/tick
    tx_cfg.mem_block_symbols = 64;
    tx_cfg.trans_queue_depth = 1;
    if (rmt_new_tx_channel(&tx_cfg, &chan) == ESP_OK) {
        rmt_encoder_handle_t enc = nullptr;
        rmt_copy_encoder_config_t enc_cfg = {};
        if (rmt_new_copy_encoder(&enc_cfg, &enc) == ESP_OK) {
            if (rmt_enable(chan) == ESP_OK) {
                rmt_symbol_word_t zero_bits[24];
                for (auto &sym : zero_bits) {
                    sym.level0 = 1;
                    sym.duration0 = 4; // 400 ns HIGH (WS2812 '0' bit)
                    sym.level1 = 0;
                    sym.duration1 = 8; // 800 ns LOW
                }
                rmt_transmit_config_t xfer = {};
                xfer.loop_count = 0;
                if (rmt_transmit(chan, enc, zero_bits, sizeof(zero_bits), &xfer) == ESP_OK) {
                    rmt_tx_wait_all_done(chan, 50);
                }
                esp_rom_delay_us(100); // >50 us WS2812 latch reset
                rmt_disable(chan);
            }
            rmt_del_encoder(enc);
        }
        rmt_del_channel(chan);
    }
    gpio_reset_pin(pin);
    gpio_set_direction(pin, GPIO_MODE_OUTPUT);
    gpio_set_level(pin, 0);
}

extern "C" void app_main()
{
    // Route cJSON allocations to PSRAM first (fallback to internal DRAM) so large
    // JSON payloads at 64 devices never starve Wi-Fi/TLS of internal SRAM.
    static cJSON_Hooks s_cjson_psram_hooks = {
        [](size_t sz) -> void * {
            return heap_caps_malloc_prefer(sz, 2, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT,
                                           MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
        },
        [](void *ptr) { heap_caps_free(ptr); },
    };
    cJSON_InitHooks(&s_cjson_psram_hooks);

    // Turn off onboard WS2812 RGB LED immediately so adapter power-on never leaves it latched ON.
    turn_off_ws2812_pin(GPIO_NUM_48);
    turn_off_ws2812_pin(GPIO_NUM_38);

#if (CONFIG_M2S_RCP_UART_TX_PIN == 19) || (CONFIG_M2S_RCP_UART_RX_PIN == 20)
    // The native USB connector carries UART. Release its PHY and D+ pull-up
    // before the UART driver assigns the pins through the GPIO matrix.
    USB_SERIAL_JTAG.conf0.dp_pullup = 0;
    USB_SERIAL_JTAG.conf0.usb_pad_enable = 0;
    ESP_ERROR_CHECK(gpio_reset_pin(GPIO_NUM_19));
    ESP_ERROR_CHECK(gpio_reset_pin(GPIO_NUM_20));
#endif

    esp_err_t err = ESP_OK;

    /* Initialize the ESP NVS layer */
    // A failed/corrupt staged restore must never block boot: the current NVS is
    // either untouched (bad staging copy) or retried a bounded number of times.
    const esp_err_t restore_err = gateway::apply_pending_restore();
    gateway::apply_pending_rcp_update();
    static RTC_NOINIT_ATTR uint32_t s_nvs_fallback_magic;
    constexpr uint32_t kNvsFallbackMagic = 0x4D324E56u; // "M2NV"
    const esp_err_t nvs_err = nvs_flash_init();
    if (nvs_err == ESP_OK) {
        s_nvs_fallback_magic = 0;
    } else if (nvs_err == ESP_ERR_NVS_NO_FREE_PAGES || nvs_err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        // Never erase NVS automatically (contains Matter fabric & SUPLA identity).
        // Try a one-shot fallback to another VALID app slot (or factory) before aborting.
        gateway::note_boot_fault("nvs_init", nvs_err);
        if (s_nvs_fallback_magic != kNvsFallbackMagic) {
            const auto *running = esp_ota_get_running_partition();
            const auto *target = esp_ota_get_next_update_partition(running);
            esp_ota_img_states_t state = ESP_OTA_IMG_INVALID;
            if (!target || esp_ota_get_state_partition(target, &state) != ESP_OK || state != ESP_OTA_IMG_VALID) {
                target = esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_FACTORY, "factory");
            }
            if (target && target != running && esp_ota_set_boot_partition(target) == ESP_OK) {
                s_nvs_fallback_magic = kNvsFallbackMagic;
                ESP_LOGE(TAG, "NVS init failed (%s); switching once to %s", esp_err_to_name(nvs_err), target->label);
                esp_restart();
            }
        }
        ESP_ERROR_CHECK(nvs_err);
    } else {
        ESP_ERROR_CHECK(nvs_err);
    }
#if CONFIG_ENABLE_CHIP_SHELL
    esp_matter::console::diagnostics_register_commands();
    esp_matter::console::wifi_register_commands();
    esp_matter::console::factoryreset_register_commands();
    esp_matter::console::init();
    esp_console_cmd_t trace_command = {};
    trace_command.command = "startup-trace";
    trace_command.help = "Print task backtraces after startup has stalled";
    trace_command.func = startup_trace_command;
    ESP_ERROR_CHECK(esp_console_cmd_register(&trace_command));
#if CONFIG_ESP_MATTER_CONTROLLER_ENABLE
    esp_matter::console::controller_register_commands();
#endif // CONFIG_ESP_MATTER_CONTROLLER_ENABLE
#ifdef CONFIG_OPENTHREAD_BORDER_ROUTER
    esp_matter::console::otcli_register_commands();
#endif // CONFIG_OPENTHREAD_BORDER_ROUTER
#endif // CONFIG_ENABLE_CHIP_SHELL
#ifdef CONFIG_OPENTHREAD_BORDER_ROUTER
#ifdef CONFIG_AUTO_UPDATE_RCP
    esp_vfs_spiffs_conf_t rcp_fw_conf = {
        .base_path = "/rcp_fw", .partition_label = "rcp_fw", .max_files = 10, .format_if_mount_failed = false
    };
    if (ESP_OK != esp_vfs_spiffs_register(&rcp_fw_conf)) {
        ESP_LOGE(TAG, "Failed to mount rcp firmware storage");
        return;
    }
    esp_rcp_update_config_t rcp_update_config = ESP_OPENTHREAD_RCP_UPDATE_CONFIG();
    esp_rcp_update_init(&rcp_update_config);
    esp_ot_register_rcp_handler();
#endif
    /* Set OpenThread platform config */
    esp_openthread_platform_config_t config = {
        .radio_config = ESP_OPENTHREAD_DEFAULT_RADIO_CONFIG(),
        .host_config = ESP_OPENTHREAD_DEFAULT_HOST_CONFIG(),
        .port_config = ESP_OPENTHREAD_DEFAULT_PORT_CONFIG(),
    };
    set_openthread_platform_config(&config);
#endif // CONFIG_OPENTHREAD_BORDER_ROUTER
    /* Matter start */
    ESP_LOGI(TAG, "Startup stage: Matter stack");
    err = esp_matter::start(app_event_cb);
    ABORT_APP_ON_FAILURE(err == ESP_OK, ESP_LOGE(TAG, "Failed to start Matter, err:%d", err));

#if defined(CONFIG_OPENTHREAD_BORDER_ROUTER) && defined(CONFIG_AUTO_UPDATE_RCP)
    if (!m2s_openthread_is_ready()) {
        // On a fresh ESP-Thread-BR (WRL-25497) the H2 may carry factory Zigbee or
        // blank flash and won't answer Spinel yet — flash the bundled ot_rcp image.
        ESP_LOGW(TAG, "RCP did not answer Spinel; flashing bundled H2 ot_rcp via GPIO7/8/17/18");
        esp_ot_try_update_rcp(nullptr);
    } else {
        esp_matter::lock::ScopedChipStackLock lock(portMAX_DELAY);
        using namespace chip::DeviceLayer;
        bool thread_was_enabled = ThreadStackMgr().IsThreadEnabled();
        if (thread_was_enabled) {
            ABORT_APP_ON_FAILURE(ThreadStackMgr().SetThreadEnabled(false) == CHIP_NO_ERROR,
                                 ESP_LOGE(TAG, "Failed to disable Thread before updating RCP"));
        }
        esp_ot_update_rcp_if_different();
        if (thread_was_enabled) {
            ABORT_APP_ON_FAILURE(ThreadStackMgr().SetThreadEnabled(true) == CHIP_NO_ERROR,
                                 ESP_LOGE(TAG, "Failed to enable Thread after updating RCP"));
        }
    }
#endif

#if CONFIG_ESP_MATTER_COMMISSIONER_ENABLE
    ESP_LOGI(TAG, "Startup stage: commissioner initialization");
    {
        // Release the CHIP lock before Wi-Fi emits events consumed by the CHIP task.
        esp_matter::lock::ScopedChipStackLock lock(portMAX_DELAY);
        ESP_ERROR_CHECK(esp_matter::controller::matter_controller_client::get_instance().init(112233, 1, 5580));
#ifdef CONFIG_CUSTOM_REVOKED_DAC_CHAIN_CHECK
        chip::Credentials::set_custom_da_revocation_delegate(&s_custom_delegate);
#endif
        ESP_LOGI(TAG, "Startup stage: commissioner setup");
        ESP_ERROR_CHECK(esp_matter::controller::matter_controller_client::get_instance().setup_commissioner());
        matter_ota::init();
    }
#endif // CONFIG_ESP_MATTER_COMMISSIONER_ENABLE

    // One owner of Wi-Fi connect/retry/AP policy. Matter still receives IP events.
    {
        esp_matter::lock::ScopedChipStackLock lock(portMAX_DELAY);
        auto &connectivity=chip::DeviceLayer::ConnectivityMgr();
        ABORT_APP_ON_FAILURE(connectivity.SetWiFiStationMode(
            chip::DeviceLayer::ConnectivityManager::kWiFiStationMode_ApplicationControlled)==CHIP_NO_ERROR,
            ESP_LOGE(TAG,"Failed to transfer station policy to wifi_manager"));
        // This ESP32 SDK has no Matter AP controller (SetWiFiAPMode is unsupported).
        // AP provisioning remains owned exclusively by wifi_manager.
    }

    // --- lab: trwale Wi-Fi (NVS + tryb konfiguracji AP) i mini-panel WWW ---
    ESP_LOGI(TAG, "Startup stage: Wi-Fi manager");
    const esp_err_t wifi_err = wifi_manager_start();
    if (wifi_err != ESP_OK) gateway::note_boot_fault("wifi", wifi_err);
    ESP_LOGI(TAG, "Startup stage: gateway services & HTTPS panel");
    if (restore_err != ESP_OK) gateway::note_boot_fault("nvs_restore", restore_err);
    // Registry mutexes must exist before gateway services (MQTT) may read the registry.
    quick_add_init_locks();
    gateway::start();
    quick_add_start();
    ESP_LOGI(TAG, "Startup stage: ready");
}
