#include "sdkconfig.h"
#include "driver/gpio.h"
#if CONFIG_IDF_TARGET_ESP32C6 || CONFIG_IDF_TARGET_ESP32C5
#include "soc/usb_serial_jtag_struct.h"
#if CONFIG_IDF_TARGET_ESP32C6 && !CONFIG_M2S_RCP_BOARD_XIAO_C6
#include "driver/rmt_tx.h"
#include "esp_rom_sys.h"
#endif
#endif

#include <stdio.h>
#include <unistd.h>

#include "esp_event.h"
#include "nvs_flash.h"
#include "esp_openthread.h"
#include "esp_ot_config.h"
#include "esp_vfs_eventfd.h"
#include "rcp_uart_ota.h"

#if CONFIG_ESP_COEX_EXTERNAL_COEXIST_ENABLE
#include "ot_examples_common.h"
#endif

#if !SOC_IEEE802154_SUPPORTED
#error "RCP is only supported for the SoCs which have IEEE 802.15.4 module"
#endif

#define TAG "ot_esp_rcp"

#if CONFIG_IDF_TARGET_ESP32C6 && !CONFIG_M2S_RCP_BOARD_XIAO_C6
// Force onboard WS2812 RGB LED (GPIO8 on ESP32-C6-DevKitM-1) to RGB(0,0,0) on boot
// and hold the data line LOW so power glitches never leave it latched ON.
static void turn_off_ws2812_pin(gpio_num_t pin)
{
    rmt_channel_handle_t chan = NULL;
    rmt_tx_channel_config_t tx_cfg = {
        .gpio_num = pin,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = 10000000,
        .mem_block_symbols = 64,
        .trans_queue_depth = 1,
    };
    if (rmt_new_tx_channel(&tx_cfg, &chan) == ESP_OK) {
        rmt_encoder_handle_t enc = NULL;
        rmt_copy_encoder_config_t enc_cfg = {};
        if (rmt_new_copy_encoder(&enc_cfg, &enc) == ESP_OK) {
            if (rmt_enable(chan) == ESP_OK) {
                rmt_symbol_word_t zero_bits[24];
                for (int i = 0; i < 24; ++i) {
                    zero_bits[i].level0 = 1;
                    zero_bits[i].duration0 = 4;
                    zero_bits[i].level1 = 0;
                    zero_bits[i].duration1 = 8;
                }
                rmt_transmit_config_t xfer = { .loop_count = 0 };
                if (rmt_transmit(chan, enc, zero_bits, sizeof(zero_bits), &xfer) == ESP_OK) {
                    rmt_tx_wait_all_done(chan, 50);
                }
                esp_rom_delay_us(100);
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
#endif

void app_main(void)
{
#if CONFIG_IDF_TARGET_ESP32C6 && CONFIG_M2S_RCP_BOARD_XIAO_C6
    // Seeed Studio XIAO ESP32-C6: enable RF antenna switch (GPIO3=LOW)
    // and select antenna (GPIO14=LOW onboard ceramic, GPIO14=HIGH external u.FL).
    gpio_reset_pin(GPIO_NUM_3);
    gpio_set_direction(GPIO_NUM_3, GPIO_MODE_OUTPUT);
    gpio_set_level(GPIO_NUM_3, 0);
    gpio_reset_pin(GPIO_NUM_14);
    gpio_set_direction(GPIO_NUM_14, GPIO_MODE_OUTPUT);
#if CONFIG_M2S_XIAO_C6_EXT_ANTENNA
    gpio_set_level(GPIO_NUM_14, 1);
#else
    gpio_set_level(GPIO_NUM_14, 0);
#endif
#if CONFIG_OPENTHREAD_UART_PIN_MANUAL && (CONFIG_OPENTHREAD_UART_RX_PIN == 12 || CONFIG_OPENTHREAD_UART_TX_PIN == 13)
    // XIAO ESP32-C6 via USB-C solder plug (D- RX12 / D+ TX13): release USB PHY first.
    USB_SERIAL_JTAG.conf0.dp_pullup = 0;
    USB_SERIAL_JTAG.conf0.usb_pad_enable = 0;
#endif
    ESP_ERROR_CHECK(gpio_reset_pin(CONFIG_OPENTHREAD_UART_RX_PIN));
    ESP_ERROR_CHECK(gpio_reset_pin(CONFIG_OPENTHREAD_UART_TX_PIN));
#elif CONFIG_IDF_TARGET_ESP32C6
    turn_off_ws2812_pin(GPIO_NUM_8);

    // The native USB connector carries UART1 (GPIO12 RX / GPIO13 TX).
    // Release its USB PHY and D+ pull-up before UART driver assigns pins.
    USB_SERIAL_JTAG.conf0.dp_pullup = 0;
    USB_SERIAL_JTAG.conf0.usb_pad_enable = 0;
    ESP_ERROR_CHECK(gpio_reset_pin(GPIO_NUM_12));
    ESP_ERROR_CHECK(gpio_reset_pin(GPIO_NUM_13));
#elif CONFIG_OPENTHREAD_UART_PIN_MANUAL
#if CONFIG_IDF_TARGET_ESP32C5 && (CONFIG_OPENTHREAD_UART_RX_PIN == 13 || CONFIG_OPENTHREAD_UART_TX_PIN == 14)
    // XIAO ESP32-C5 via USB-C solder plug (D- RX13 / D+ TX14): release USB PHY first.
    USB_SERIAL_JTAG.conf0.dp_pullup = 0;
    USB_SERIAL_JTAG.conf0.usb_pad_enable = 0;
#endif
    // Edge UART1 pins (e.g. Seeed Studio XIAO ESP32-C5: D6=GPIO11 TX, D7=GPIO12 RX)
    // or USB-C solder plug pins (RX13/TX14).
    ESP_ERROR_CHECK(gpio_reset_pin(CONFIG_OPENTHREAD_UART_RX_PIN));
    ESP_ERROR_CHECK(gpio_reset_pin(CONFIG_OPENTHREAD_UART_TX_PIN));
#endif

    esp_vfs_eventfd_config_t eventfd_config = {
        .max_fds = 2,
    };

    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    ESP_ERROR_CHECK(esp_vfs_eventfd_register(&eventfd_config));

    // Brief UART1 OTA boot window (exits immediately on normal Spinel 0x7E traffic).
    rcp_uart_ota_boot_window();

#if CONFIG_ESP_COEX_EXTERNAL_COEXIST_ENABLE
    ot_external_coexist_init();
#endif

    static esp_openthread_config_t config = {
        .netif_config = {0},
        .platform_config = {
            .radio_config = ESP_OPENTHREAD_DEFAULT_RADIO_CONFIG(),
            .host_config = ESP_OPENTHREAD_DEFAULT_HOST_CONFIG(),
            .port_config = ESP_OPENTHREAD_DEFAULT_PORT_CONFIG(),
        },
    };

    // Confirm PENDING_VERIFY OTA partition after 30 s of healthy RCP operation.
    rcp_uart_ota_start_confirm_task();

    ESP_ERROR_CHECK(esp_openthread_start(&config));
}
