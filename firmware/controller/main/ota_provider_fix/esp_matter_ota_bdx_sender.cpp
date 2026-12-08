// Copyright 2023 Espressif Systems (Shanghai) PTE LTD
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

#include <esp_crt_bundle.h>
#include <esp_log.h>
#include <esp_matter_ota_bdx_sender.h>
#include <esp_matter_ota_http_downloader.h>

#include <lib/core/CHIPError.h>
#include <lib/support/BitFlags.h>
#include <lib/support/CHIPMemString.h>
#include <lib/support/CodeUtils.h>
#include <messaging/ExchangeContext.h>
#include <messaging/Flags.h>
#include <protocols/bdx/BdxTransferSession.h>

namespace matter_ota {
void on_bdx_init(uint64_t node);
void on_bdx_progress(uint64_t node, uint64_t bytes_sent, uint64_t total_bytes);
void on_bdx_complete(uint64_t node);
void on_bdx_error(uint64_t node, const char *reason);
}

static constexpr char TAG[] = "ota_provider";

using chip::bdx::StatusCode;
using chip::bdx::TransferControlFlags;
using chip::bdx::TransferSession;

namespace esp_matter {
namespace ota_provider {

esp_err_t OtaBdxSender::InitializeTransfer(chip::FabricIndex fabricIndex, chip::NodeId nodeId)
{
    if (mInitialized) {
        if ((mFabricIndex.HasValue() && mFabricIndex.Value() == fabricIndex) &&
                (mNodeId.HasValue() && mNodeId.Value() == nodeId)) {
            Reset();
        } else if ((mFabricIndex.HasValue() && mFabricIndex.Value() != fabricIndex) ||
                   (mNodeId.HasValue() && mNodeId.Value() != nodeId)) {
            return ESP_ERR_INVALID_STATE;
        } else {
            return ESP_FAIL;
        }
    }
    mFabricIndex.SetValue(fabricIndex);
    mNodeId.SetValue(nodeId);
    mInitialized = true;
    return ESP_OK;
}

esp_err_t OtaBdxSender::ParseOtaImageHeader(const uint8_t *header_buf, size_t header_buf_size)
{
    if (header_buf_size < sizeof(ota_image_header_prefix_t)) {
        ESP_LOGE(TAG, "Invalid header buffer size");
        return ESP_ERR_INVALID_ARG;
    }
    ota_image_header_prefix_t *prefix = (ota_image_header_prefix_t *)header_buf;
    if (prefix->file_identifier != k_ota_image_file_identifier) {
        ESP_LOGE(TAG, "Invalid OTA image file identifier");
        return ESP_ERR_INVALID_ARG;
    }
    if (prefix->total_size <= prefix->header_size + sizeof(ota_image_header_prefix_t)) {
        ESP_LOGE(TAG, "Invalid payload size");
        return ESP_ERR_INVALID_ARG;
    }
    mOtaImageSize = prefix->total_size;
    return ESP_OK;
}

void OtaBdxSender::HandleTransferSessionOutput(TransferSession::OutputEvent &event)
{
    CHIP_ERROR err = CHIP_NO_ERROR;
    const uint64_t node = mNodeId.HasValue() ? static_cast<uint64_t>(mNodeId.Value()) : 0ULL;

    if (event.EventType != TransferSession::OutputEventType::kNone) {
        ESP_LOGD(TAG, "OutputEvent type: %s", event.ToString(event.EventType));
    }
    switch (event.EventType) {
    case TransferSession::OutputEventType::kNone:
        break;
    case TransferSession::OutputEventType::kMsgToSend: {
        chip::Messaging::SendFlags sendFlags;
        if (!event.msgTypeData.HasMessageType(chip::Protocols::SecureChannel::MsgType::StatusReport)) {
            sendFlags.Set(chip::Messaging::SendMessageFlags::kExpectResponse);
        }
        if (mExchangeCtx == nullptr) {
            ESP_LOGE(TAG, "mExchangeCtx cannot be NULL");
            return;
        }
        err = mExchangeCtx->SendMessage(event.msgTypeData.ProtocolId, event.msgTypeData.MessageType,
                                        std::move(event.MsgData), sendFlags);
        if (err == CHIP_NO_ERROR) {
            if (!sendFlags.Has(chip::Messaging::SendMessageFlags::kExpectResponse)) {
                mExchangeCtx = nullptr;
            }
        } else {
            ESP_LOGE(TAG, "SendMessage failed: %" CHIP_ERROR_FORMAT, err.Format());
            if (node) matter_ota::on_bdx_error(node, "Blad wysylki bloku BDX do urzadzenia");
            Reset();
        }
        break;
    }
    case TransferSession::OutputEventType::kInitReceived: {
        if (node) matter_ota::on_bdx_init(node);
        TransferSession::TransferAcceptData acceptData;
        acceptData.ControlMode = TransferControlFlags::kReceiverDrive;
        acceptData.MaxBlockSize = mTransfer.GetTransferBlockSize();
        acceptData.StartOffset = mTransfer.GetStartOffset();
        acceptData.Length = mTransfer.GetTransferLength();
        if (mTransfer.AcceptTransfer(acceptData) != CHIP_NO_ERROR) {
            ESP_LOGE(TAG, "AcceptTransfter failed error:%" CHIP_ERROR_FORMAT, err.Format());
            if (node) matter_ota::on_bdx_error(node, "Nie udalo sie zaakceptowac sesji BDX");
            return;
        }
        ESP_LOGI(TAG, "BDX InitReceived: block=%u offset=%llu len=%llu url=%s",
                 (unsigned)acceptData.MaxBlockSize,
                 (unsigned long long)acceptData.StartOffset,
                 (unsigned long long)acceptData.Length,
                 mOtaImageUrl);
        esp_http_client_config_t config = {
            .url = mOtaImageUrl,
            .timeout_ms = 15000,
            .event_handler = NULL,
            .transport_type = HTTP_TRANSPORT_OVER_SSL,
            .buffer_size = 4096,
            .buffer_size_tx = 2048,
            .skip_cert_common_name_check = false,
            .crt_bundle_attach = esp_crt_bundle_attach,
            .keep_alive_enable = true,
        };
        if (mHttpDownloader) {
            http_downloader_abort(mHttpDownloader);
        }
        if (http_downloader_start(&config, &mHttpDownloader) != ESP_OK) {
            if (node) matter_ota::on_bdx_error(node, "Blad pobierania obrazu z serwera producenta (HTTPS)");
            LogErrorOnFailure(mTransfer.AbortTransfer(StatusCode::kUnknown));
        }
        break;
    }
    case TransferSession::OutputEventType::kQueryReceived: {
        TransferSession::BlockData blockData;
        uint16_t bytesToRead = mTransfer.GetTransferBlockSize();

        chip::System::PacketBufferHandle blockBuf = chip::System::PacketBufferHandle::New(bytesToRead);
        if (blockBuf.IsNull()) {
            if (node) matter_ota::on_bdx_error(node, "Brak pamieci na bufor bloku BDX");
            LogErrorOnFailure(mTransfer.AbortTransfer(StatusCode::kUnknown));
            return;
        }
        int bytes_read =
            http_downloader_read(mHttpDownloader, reinterpret_cast<char *>(blockBuf->Start()), bytesToRead);
        if (bytes_read < 0) {
            ESP_LOGE(TAG, "http_downloader_read failed");
            if (node) matter_ota::on_bdx_error(node, "Przerwane pobieranie obrazu OTA (HTTPS)");
            LogErrorOnFailure(mTransfer.AbortTransfer(StatusCode::kUnknown));
            break;
        }
        if (mOtaImageSize == 0 && mNumBytesSent == 0) {
            if (ParseOtaImageHeader(blockBuf->Start(), static_cast<size_t>(bytes_read)) != ESP_OK) {
                ESP_LOGE(TAG, "Failed to Parse OTA image header");
                if (node) matter_ota::on_bdx_error(node, "Nieprawidlowy naglowek obrazu OTA");
                LogErrorOnFailure(mTransfer.AbortTransfer(StatusCode::kUnknown));
                break;
            }
        }
        blockData.Data = blockBuf->Start();
        blockData.Length =
            static_cast<size_t>(std::min(static_cast<uint64_t>(bytes_read), (mOtaImageSize - mNumBytesSent)));
        blockData.IsEof = (blockData.Length < bytesToRead) ||
                          (mNumBytesSent + static_cast<uint64_t>(blockData.Length) == mOtaImageSize);
        mNumBytesSent = static_cast<uint64_t>(mNumBytesSent + blockData.Length);
        if (node) matter_ota::on_bdx_progress(node, mNumBytesSent, mOtaImageSize);

        if (CHIP_NO_ERROR != mTransfer.PrepareBlock(blockData)) {
            ESP_LOGE(TAG, "PrepareBlock failed: %" CHIP_ERROR_FORMAT, err.Format());
            if (node) matter_ota::on_bdx_error(node, "Blad przygotowania bloku BDX");
            LogErrorOnFailure(mTransfer.AbortTransfer(StatusCode::kUnknown));
        }
        break;
    }
    case TransferSession::OutputEventType::kAckReceived:
        break;
    case TransferSession::OutputEventType::kAckEOFReceived: {
        ESP_LOGI(TAG, "Transfer completed, got AckEOF");
        if (node) matter_ota::on_bdx_complete(node);
        Reset();
        break;
    }
    case TransferSession::OutputEventType::kStatusReceived: {
        const unsigned sc = static_cast<unsigned>(event.statusData.statusCode);
        ESP_LOGE(TAG, "Got StatusReport 0x%04x", sc);
        char msg[80];
        snprintf(msg, sizeof(msg), "Urzadzenie przerwalo transfer BDX (0x%04x)", sc);
        if (node) matter_ota::on_bdx_error(node, msg);
        Reset();
        break;
    }
    case TransferSession::OutputEventType::kInternalError: {
        const unsigned sc = static_cast<unsigned>(event.statusData.statusCode);
        ESP_LOGE(TAG, "InternalError (status=0x%04x)", sc);
        char msg[80];
        snprintf(msg, sizeof(msg), "Blad wewnetrzny sesji BDX (0x%04x)", sc);
        if (node) matter_ota::on_bdx_error(node, msg);
        Reset();
        break;
    }
    case TransferSession::OutputEventType::kTransferTimeout: {
        ESP_LOGE(TAG, "TransferTimeout");
        if (node) matter_ota::on_bdx_error(node, "Przekroczony czas transferu BDX");
        Reset();
        break;
    }
    case TransferSession::OutputEventType::kAcceptReceived:
    case TransferSession::OutputEventType::kBlockReceived:
    default:
        ESP_LOGE(TAG, "unsupported event type");
        break;
    }
    return;
}

void OtaBdxSender::Reset()
{
    mFabricIndex.ClearValue();
    mNodeId.ClearValue();
    ResetTransfer();
    if (mExchangeCtx != nullptr) {
        mExchangeCtx->Close();
        mExchangeCtx = nullptr;
    }

    mInitialized = false;
    mNumBytesSent = 0;
    mOtaImageSize = 0;
    if (mHttpDownloader) {
        http_downloader_abort(mHttpDownloader);
    }
    mHttpDownloader = nullptr;
    memset(mOtaImageUrl, 0, sizeof(mOtaImageUrl));
}

uint16_t OtaBdxSender::GetTransferBlockSize(void)
{
    return mTransfer.GetTransferBlockSize();
}

uint64_t OtaBdxSender::GetTransferLength()
{
    return mTransfer.GetTransferLength();
}

} // namespace ota_provider
} // namespace esp_matter
