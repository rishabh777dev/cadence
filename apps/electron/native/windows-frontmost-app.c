/**
 * Native Windows Frontmost App Inspector
 *
 * Reads the active foreground window's executable basename and window title
 * using Win32 APIs and prints a single compressed JSON object to stdout:
 *   {"app":"Code","windowTitle":"index.ts - Visual Studio Code"}
 *
 * Replaces spawning powershell.exe + Add-Type C# compiler on every dictation.
 *
 * Compile:
 *   MSVC:  cl /O2 windows-frontmost-app.c user32.lib kernel32.lib
 *   MinGW: gcc -O2 -static-libgcc windows-frontmost-app.c -o windows-frontmost-app.exe -luser32 -lkernel32
 */

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <tlhelp32.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#ifndef PROCESS_QUERY_LIMITED_INFORMATION
#define PROCESS_QUERY_LIMITED_INFORMATION 0x1000
#endif

typedef BOOL(WINAPI *PFN_QueryFullProcessImageNameW)(
    HANDLE hProcess,
    DWORD dwFlags,
    LPWSTR lpExeName,
    PDWORD lpdwSize
);

static void print_json_escaped_utf8(const char *s) {
    putchar('"');
    for (const unsigned char *p = (const unsigned char *)s; *p; ++p) {
        unsigned char c = *p;
        switch (c) {
            case '"':  fputs("\\\"", stdout); break;
            case '\\': fputs("\\\\", stdout); break;
            case '\b': fputs("\\b", stdout);  break;
            case '\f': fputs("\\f", stdout);  break;
            case '\n': fputs("\\n", stdout);  break;
            case '\r': fputs("\\r", stdout);  break;
            case '\t': fputs("\\t", stdout);  break;
            default:
                if (c < 0x20) {
                    printf("\\u%04x", (unsigned int)c);
                } else {
                    putchar(c);
                }
                break;
        }
    }
    putchar('"');
}

static char *wide_to_utf8(const WCHAR *wstr) {
    if (!wstr || wstr[0] == L'\0') {
        char *empty = (char *)malloc(1);
        if (empty) empty[0] = '\0';
        return empty;
    }
    int needed = WideCharToMultiByte(CP_UTF8, 0, wstr, -1, NULL, 0, NULL, NULL);
    if (needed <= 0) {
        char *empty = (char *)malloc(1);
        if (empty) empty[0] = '\0';
        return empty;
    }
    char *buf = (char *)malloc((size_t)needed);
    if (!buf) return NULL;
    WideCharToMultiByte(CP_UTF8, 0, wstr, -1, buf, needed, NULL, NULL);
    return buf;
}

static BOOL get_process_name_by_pid(DWORD pid, WCHAR *outName, size_t outCap) {
    HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProc) {
        hProc = OpenProcess(PROCESS_QUERY_INFORMATION, FALSE, pid);
    }

    if (hProc) {
        HMODULE hKernel32 = GetModuleHandleW(L"kernel32.dll");
        PFN_QueryFullProcessImageNameW pQueryFullProcessImageNameW =
            hKernel32 ? (PFN_QueryFullProcessImageNameW)GetProcAddress(
                            hKernel32, "QueryFullProcessImageNameW")
                      : NULL;
        if (pQueryFullProcessImageNameW) {
            WCHAR exePath[MAX_PATH * 2];
            DWORD pathLen = (DWORD)(sizeof(exePath) / sizeof(exePath[0]));
            if (pQueryFullProcessImageNameW(hProc, 0, exePath, &pathLen) && pathLen > 0) {
                CloseHandle(hProc);
                WCHAR *slash = wcsrchr(exePath, L'\\');
                WCHAR *base = slash ? (slash + 1) : exePath;
                wcsncpy(outName, base, outCap - 1);
                outName[outCap - 1] = L'\0';
                return TRUE;
            }
        }
        CloseHandle(hProc);
    }

    // Fallback for elevated/protected processes where OpenProcess fails
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return FALSE;

    PROCESSENTRY32W entry;
    entry.dwSize = sizeof(entry);
    BOOL found = FALSE;
    if (Process32FirstW(snap, &entry)) {
        do {
            if (entry.th32ProcessID == pid) {
                wcsncpy(outName, entry.szExeFile, outCap - 1);
                outName[outCap - 1] = L'\0';
                found = TRUE;
                break;
            }
        } while (Process32NextW(snap, &entry));
    }
    CloseHandle(snap);
    return found;
}

int main(int argc, char **argv) {
    int debug = (argc > 1 && strcmp(argv[1], "--debug") == 0);
    HWND hwnd = GetForegroundWindow();
    if (!hwnd) {
        if (debug) fprintf(stderr, "GetForegroundWindow() returned NULL\n");
        return 1;
    }

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (!pid) {
        if (debug) fprintf(stderr, "GetWindowThreadProcessId() returned 0\n");
        return 1;
    }

    WCHAR base[MAX_PATH];
    base[0] = L'\0';
    if (!get_process_name_by_pid(pid, base, sizeof(base) / sizeof(base[0]))) {
        if (debug) fprintf(stderr, "get_process_name_by_pid(%lu) failed\n", (unsigned long)pid);
        return 1;
    }

    // Strip .exe extension to match PowerShell's ProcessName
    size_t baseLen = wcslen(base);
    if (baseLen > 4 && _wcsicmp(base + baseLen - 4, L".exe") == 0) {
        base[baseLen - 4] = L'\0';
    }

    WCHAR title[512];
    title[0] = L'\0';
    GetWindowTextW(hwnd, title, (int)(sizeof(title) / sizeof(title[0])));

    char *appUtf8 = wide_to_utf8(base);
    char *titleUtf8 = wide_to_utf8(title);
    if (!appUtf8 || !titleUtf8) {
        free(appUtf8);
        free(titleUtf8);
        return 1;
    }

    fputs("{\"app\":", stdout);
    print_json_escaped_utf8(appUtf8);
    fputs(",\"windowTitle\":", stdout);
    print_json_escaped_utf8(titleUtf8);
    fputs("}\n", stdout);

    free(appUtf8);
    free(titleUtf8);
    return 0;
}
