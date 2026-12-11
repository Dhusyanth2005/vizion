#include <windows.h>
#include <objidl.h>
#include <propidl.h>
#include <gdiplus.h>
#include <shlwapi.h>
#include <string>
#include <vector>
#include <mutex>
#include <memory>
#include "utils.h"

static const std::string BASE64_CHARS =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string Base64Encode(const std::vector<BYTE>& data) {
    std::string ret;
    ret.reserve(((data.size() + 2) / 3) * 4);
    int i = 0, j = 0;
    unsigned char char_array_3[3], char_array_4[4];
    size_t len = data.size();
    size_t idx = 0;

    while (len--) {
        char_array_3[i++] = data[idx++];
        if (i == 3) {
            char_array_4[0] = (char_array_3[0] & 0xfc) >> 2;
            char_array_4[1] = ((char_array_3[0] & 0x03) << 4) + ((char_array_3[1] & 0xf0) >> 4);
            char_array_4[2] = ((char_array_3[1] & 0x0f) << 2) + ((char_array_3[2] & 0xc0) >> 6);
            char_array_4[3] = char_array_3[2] & 0x3f;
            for (i = 0; i < 4; i++) ret += BASE64_CHARS[char_array_4[i]];
            i = 0;
        }
    }
    if (i) {
        for (j = i; j < 3; j++) char_array_3[j] = '\0';
        char_array_4[0] = (char_array_3[0] & 0xfc) >> 2;
        char_array_4[1] = ((char_array_3[0] & 0x03) << 4) + ((char_array_3[1] & 0xf0) >> 4);
        char_array_4[2] = ((char_array_3[1] & 0x0f) << 2) + ((char_array_3[2] & 0xc0) >> 6);
        for (j = 0; j < i + 1; j++) ret += BASE64_CHARS[char_array_4[j]];
        while (i++ < 3) ret += '=';
    }
    return ret;
}

std::string WStringToUtf8(const std::wstring& wstr) {
    if (wstr.empty()) return {};
    int size = WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.size(), nullptr, 0, nullptr, nullptr);
    if (size <= 0) return {};
    std::string result(size, 0);
    WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.size(), &result[0], size, nullptr, nullptr);
    return result;
}

std::wstring Utf8ToWString(const std::string& str) {
    if (str.empty()) return {};
    int size = MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), nullptr, 0);
    if (size <= 0) return {};
    std::wstring result(size, 0);
    MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), &result[0], size);
    return result;
}

static CLSID g_pngClsid = {};
static std::once_flag g_gdiOnce;

static void EnsureGdiPlus() {
    std::call_once(g_gdiOnce, []() {
        Gdiplus::GdiplusStartupInput input;
        ULONG_PTR token = 0;
        Gdiplus::GdiplusStartup(&token, &input, nullptr);

        UINT num = 0, size = 0;
        Gdiplus::GetImageEncodersSize(&num, &size);
        if (size > 0) {
            std::vector<BYTE> buf(size);
            auto* encoders = reinterpret_cast<Gdiplus::ImageCodecInfo*>(buf.data());
            if (Gdiplus::GetImageEncoders(num, size, encoders) == Gdiplus::Ok) {
                for (UINT i = 0; i < num; i++) {
                    if (wcscmp(encoders[i].MimeType, L"image/png") == 0) {
                        g_pngClsid = encoders[i].Clsid;
                        break;
                    }
                }
            }
        }
    });
}

std::string HIconToBase64Png(HICON hIcon) {
    if (!hIcon) return {};
    EnsureGdiPlus();

    std::unique_ptr<Gdiplus::Bitmap> bmp(Gdiplus::Bitmap::FromHICON(hIcon));
    if (!bmp || bmp->GetLastStatus() != Gdiplus::Ok || bmp->GetWidth() == 0) {
        return {};
    }

    IStream* pStream = nullptr;
    if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &pStream)) || !pStream) {
        return {};
    }

    std::string b64;
    if (bmp->Save(pStream, &g_pngClsid, nullptr) == Gdiplus::Ok) {
        HGLOBAL hGlobal = nullptr;
        if (SUCCEEDED(GetHGlobalFromStream(pStream, &hGlobal)) && hGlobal) {
            SIZE_T dataSize = GlobalSize(hGlobal);
            BYTE* pData = static_cast<BYTE*>(GlobalLock(hGlobal));
            if (pData && dataSize > 0) {
                std::vector<BYTE> pngData(pData, pData + dataSize);
                b64 = Base64Encode(pngData);
            }
            if (pData) GlobalUnlock(hGlobal);
        }
    }
    pStream->Release();
    return b64;
}
