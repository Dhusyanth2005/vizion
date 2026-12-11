{
  "targets": [
    {
      "target_name": "viziondeck_native",
      "cflags!": ["-fno-exceptions"],
      "cflags_cc!": ["-fno-exceptions"],
      "sources": [
        "src/addon.cpp",
        "src/taskbar_manager.cpp",
        "src/media_session.cpp",
        "src/system_controls.cpp",
        "src/window_hook.cpp",
        "src/utils.cpp"
      ],
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")"
      ],
      "defines": ["NAPI_DISABLE_CPP_EXCEPTIONS"],
      "msvs_settings": {
        "VCCLCompilerTool": {
          "ExceptionHandling": 1,
          "AdditionalOptions": ["/std:c++17"]
        }
      },
      "libraries": [
        "-lwinmm",
        "-lole32",
        "-loleaut32",
        "-lruntimeobject",
        "-lWlanapi",
        "-lBthprops",
        "-lDxva2",
        "-ldwmapi",
        "-liphlpapi",
        "-lpowrprof",
        "-lshlwapi",
        "-lgdiplus",
        "-lpsapi",
        "-lwbemuuid"
      ],
      "conditions": [
        ["OS=='win'", {
          "defines": ["WIN32_LEAN_AND_MEAN", "UNICODE", "_UNICODE"]
        }]
      ]
    }
  ]
}
