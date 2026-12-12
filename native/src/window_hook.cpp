#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <napi.h>
#include "window_hook.h"

// Shell hook for tracking foreground window changes
// Extended implementation can register a WH_SHELL hook here
// to push foreground-window events into the Node.js thread via TSFN.
