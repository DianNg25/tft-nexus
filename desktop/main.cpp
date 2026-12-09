#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <WebView2.h>
#include <wrl.h>

#include <algorithm>
#include <filesystem>
#include <iterator>
#include <string>
#include <string_view>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {
constexpr wchar_t origin[] = L"https://tft-nexus.invalid/";
constexpr wchar_t appUrl[] = L"https://tft-nexus.invalid/index.html";
constexpr wchar_t dataSource[] = L"https://github.com/clutch-ai1/claudeTFTmeloo";
constexpr wchar_t runtimeUrl[] = L"https://developer.microsoft.com/microsoft-edge/webview2/";
constexpr UINT_PTR smokeTimer = 1;
constexpr COLORREF background = RGB(13, 25, 29);

struct Resource {
    std::wstring_view path;
    int id;
    const wchar_t* type;
};
#include "resources.h"

struct App {
    HINSTANCE module = nullptr;
    HWND window = nullptr;
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> webView;
    bool smoke = false;
    int exitCode = 0;
} app;

void finish(int code) {
    app.exitCode = code;
    if (app.window) DestroyWindow(app.window);
}

void resizeWebView() {
    if (!app.controller) return;
    RECT bounds{};
    GetClientRect(app.window, &bounds);
    app.controller->put_Bounds(bounds);
}

void startupError(const wchar_t* message, int code) {
    if (!app.smoke) MessageBoxW(app.window, message, L"TFT Nexus", MB_OK | MB_ICONERROR);
    finish(code);
}

std::wstring profileDirectory() {
    PWSTR path = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &path))) return {};
    std::filesystem::path directory = std::filesystem::path(path) / L"TFT Nexus";
    CoTaskMemFree(path);
    std::error_code error;
    std::filesystem::create_directories(directory, error);
    return error ? L"" : (directory / L"WebView2").wstring();
}

HRESULT serveResource(ICoreWebView2WebResourceRequestedEventArgs* args) {
    ComPtr<ICoreWebView2WebResourceRequest> request;
    if (FAILED(args->get_Request(&request))) return E_FAIL;
    LPWSTR address = nullptr;
    if (FAILED(request->get_Uri(&address))) return E_FAIL;
    const std::wstring_view url(address);
    const auto path = url.starts_with(origin) ? url.substr(std::size(origin) - 2) : std::wstring_view();
    const auto resource = std::find_if(std::begin(appResources), std::end(appResources),
        [path](const Resource& entry) { return entry.path == path; });
    CoTaskMemFree(address);
    if (resource == std::end(appResources)) {
        ComPtr<ICoreWebView2WebResourceResponse> missing;
        const auto result = app.environment->CreateWebResourceResponse(nullptr, 404, L"Not Found", L"", &missing);
        return SUCCEEDED(result) ? args->put_Response(missing.Get()) : result;
    }

    const HRSRC record = FindResourceW(app.module, MAKEINTRESOURCEW(resource->id), RT_RCDATA);
    const HGLOBAL handle = record ? LoadResource(app.module, record) : nullptr;
    const auto bytes = handle ? static_cast<const BYTE*>(LockResource(handle)) : nullptr;
    if (!bytes) return E_FAIL;

    ComPtr<IStream> stream;
    stream.Attach(SHCreateMemStream(bytes, SizeofResource(app.module, record)));
    if (!stream) return E_OUTOFMEMORY;

    std::wstring headers = L"Content-Type: ";
    headers += resource->type;
    headers += L"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff";
    ComPtr<ICoreWebView2WebResourceResponse> response;
    const auto result = app.environment->CreateWebResourceResponse(stream.Get(), 200, L"OK", headers.c_str(), &response);
    return SUCCEEDED(result) ? args->put_Response(response.Get()) : result;
}

HRESULT configureBrowser() {
    EventRegistrationToken token{};
    auto result = app.webView->AddWebResourceRequestedFilter(
        L"https://tft-nexus.invalid/*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
    if (FAILED(result)) return result;
    result = app.webView->add_WebResourceRequested(
        Callback<ICoreWebView2WebResourceRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
                return serveResource(args);
            }).Get(), &token);
    if (FAILED(result)) return result;

    app.webView->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
            LPWSTR url = nullptr;
            if (SUCCEEDED(args->get_Uri(&url))) {
                args->put_Cancel(!std::wstring_view(url).starts_with(origin));
                CoTaskMemFree(url);
            }
            return S_OK;
        }).Get(), &token);
    app.webView->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) -> HRESULT {
            LPWSTR url = nullptr;
            if (SUCCEEDED(args->get_Uri(&url))) {
                if (std::wstring_view(url) == dataSource) ShellExecuteW(nullptr, L"open", url, nullptr, nullptr, SW_SHOWNORMAL);
                CoTaskMemFree(url);
            }
            return args->put_Handled(TRUE);
        }).Get(), &token);
    app.webView->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) {
            return args->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
        }).Get(), &token);

    if (app.smoke) {
        app.webView->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
                LPWSTR message = nullptr;
                if (SUCCEEDED(args->TryGetWebMessageAsString(&message))) {
                    const std::wstring_view status(message);
                    if (status == L"assets-loaded" || status == L"assets-missing") {
                        PostMessageW(app.window, WM_APP, status == L"assets-loaded" ? 0 : 5, 0);
                    }
                    CoTaskMemFree(message);
                }
                return S_OK;
            }).Get(), &token);
        app.webView->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [](ICoreWebView2* sender, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
                BOOL success = FALSE;
                args->get_IsSuccess(&success);
                if (!success) {
                    PostMessageW(app.window, WM_APP, 4, 0);
                    return S_OK;
                }
                return sender->ExecuteScript(
                    LR"JS((async () => {
                        try {
                            const augment = document.querySelector('.stock-augment-icon');
                            const logo = document.querySelector('.brand-mark');
                            augment.loading = 'eager';
                            await Promise.all([augment.decode(), logo.decode()]);
                            document.querySelector('#workflows input[value="collad"]').click();
                            const trait = document.querySelector('#roster .trait-icon img');
                            const champion = document.querySelector('#roster .champion-mark img');
                            champion.loading = 'eager';
                            await Promise.all([trait.decode(), champion.decode()]);
                            document.querySelector('#workflows input[value="opening"]').click();
                            for (let attempt = 0; attempt < 40 && !document.querySelector('#opening-add-sword'); attempt++) {
                                await new Promise((resolve) => setTimeout(resolve, 100));
                            }
                            document.querySelector('#opening-add-sword').click();
                            if (document.querySelector('#opening-drop-count').textContent !== '1 mảnh') {
                                throw new Error('Opening planner did not add an item component');
                            }
                            chrome.webview.postMessage('assets-loaded');
                        } catch {
                            chrome.webview.postMessage('assets-missing');
                        }
                    })())JS",
                    nullptr);
            }).Get(), &token);
    }
    return app.webView->Navigate(appUrl);
}

void startBrowser() {
    LPWSTR runtime = nullptr;
    const HRESULT runtimeResult = GetAvailableCoreWebView2BrowserVersionString(nullptr, &runtime);
    CoTaskMemFree(runtime);
    if (FAILED(runtimeResult)) {
        if (!app.smoke && MessageBoxW(app.window,
            L"Windows cần Microsoft Edge WebView2 Runtime. Mở trang tải của Microsoft?",
            L"TFT Nexus", MB_YESNO | MB_ICONINFORMATION) == IDYES) {
            ShellExecuteW(nullptr, L"open", runtimeUrl, nullptr, nullptr, SW_SHOWNORMAL);
        }
        finish(2);
        return;
    }

    const auto profile = profileDirectory();
    if (profile.empty()) {
        startupError(L"Không thể mở thư mục lưu dữ liệu TFT Nexus.", 3);
        return;
    }

    const auto result = CreateCoreWebView2EnvironmentWithOptions(nullptr, profile.c_str(), nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [](HRESULT result, ICoreWebView2Environment* environment) -> HRESULT {
                if (FAILED(result) || !environment) {
                    startupError(L"Không thể khởi động WebView2.", 3);
                    return S_OK;
                }
                app.environment = environment;
                const auto created = environment->CreateCoreWebView2Controller(app.window,
                    Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                        [](HRESULT result, ICoreWebView2Controller* controller) -> HRESULT {
                            if (FAILED(result) || !controller) {
                                startupError(L"Không thể tạo cửa sổ TFT Nexus.", 3);
                                return S_OK;
                            }
                            app.controller = controller;
                            ComPtr<ICoreWebView2Controller2> controller2;
                            if (SUCCEEDED(app.controller.As(&controller2))) {
                                controller2->put_DefaultBackgroundColor({255, 12, 18, 28});
                            }
                            resizeWebView();
                            if (FAILED(controller->get_CoreWebView2(&app.webView)) || FAILED(configureBrowser())) {
                                startupError(L"Không thể tải giao diện TFT Nexus.", 4);
                            }
                            return S_OK;
                        }).Get());
                if (FAILED(created)) startupError(L"Không thể tạo cửa sổ TFT Nexus.", 3);
                return S_OK;
            }).Get());
    if (FAILED(result)) startupError(L"Không thể khởi động WebView2.", 3);
}

LRESULT CALLBACK windowProcedure(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
    switch (message) {
    case WM_SIZE:
        resizeWebView();
        return 0;
    case WM_GETMINMAXINFO: {
        auto* info = reinterpret_cast<MINMAXINFO*>(lParam);
        info->ptMinTrackSize = {380, 520};
        return 0;
    }
    case WM_TIMER:
        if (wParam == smokeTimer) finish(6);
        return 0;
    case WM_APP:
        finish(static_cast<int>(wParam));
        return 0;
    case WM_DESTROY:
        if (app.controller) app.controller->Close();
        app.webView.Reset();
        app.controller.Reset();
        app.environment.Reset();
        app.window = nullptr;
        PostQuitMessage(app.exitCode);
        return 0;
    default:
        return DefWindowProcW(window, message, wParam, lParam);
    }
}
} // namespace

int WINAPI wWinMain(HINSTANCE module, HINSTANCE, PWSTR arguments, int show) {
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 3;
    app.module = module;
    app.smoke = std::wstring_view(arguments) == L"--smoke-test";
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

    const HBRUSH brush = CreateSolidBrush(background);
    WNDCLASSW windowClass{};
    windowClass.lpfnWndProc = windowProcedure;
    windowClass.hInstance = module;
    windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    windowClass.hIcon = LoadIconW(module, MAKEINTRESOURCEW(1));
    if (app.smoke && !windowClass.hIcon) {
        DeleteObject(brush);
        CoUninitialize();
        return 7;
    }
    windowClass.hbrBackground = brush;
    windowClass.lpszClassName = L"TFTNexusDesktop";
    if (RegisterClassW(&windowClass)) {
        app.window = CreateWindowExW(0, windowClass.lpszClassName, L"TFT Nexus",
            WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 1230, 850,
            nullptr, nullptr, module, nullptr);
    }
    if (!app.window) {
        DeleteObject(brush);
        CoUninitialize();
        return 3;
    }

    ShowWindow(app.window, app.smoke ? SW_HIDE : show);
    if (app.smoke) SetTimer(app.window, smokeTimer, 25000, nullptr);
    startBrowser();

    MSG message{};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    DeleteObject(brush);
    CoUninitialize();
    return app.exitCode;
}
