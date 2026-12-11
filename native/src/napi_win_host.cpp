// Host-agnostic N-API symbol resolver for MinGW builds on Windows.
// Allows a single .node binary to load in node.exe, electron.exe, and packaged VizionDeck.exe
// without hardcoding a PE import dependency on node.exe.
#ifdef __MINGW32__
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <node_api.h>

static HMODULE GetHostModule() {
    static HMODULE hMod = GetModuleHandleW(nullptr);
    return hMod;
}

template <typename Fn>
static Fn ResolveNapi(const char* name) {
    return reinterpret_cast<Fn>(GetProcAddress(GetHostModule(), name));
}

#define NAPI_FWD(ret, name, params, args) \
    extern "C" ret NAPI_CDECL name params { \
        using fn_t = ret (NAPI_CDECL *) params; \
        static fn_t fn = nullptr; \
        if (!fn) fn = ResolveNapi<fn_t>(#name); \
        return fn args; \
    }

#define NAPI_FWD_VOID(name, params, args) \
    extern "C" void NAPI_CDECL name params { \
        using fn_t = void (NAPI_CDECL *) params; \
        static fn_t fn = nullptr; \
        if (!fn) fn = ResolveNapi<fn_t>(#name); \
        if (fn) fn args; \
    }

NAPI_FWD_VOID(napi_module_register, (napi_module* mod), (mod))
NAPI_FWD(napi_status, napi_get_last_error_info, (napi_env env, const napi_extended_error_info** result), (env, result))
NAPI_FWD(napi_status, napi_throw, (napi_env env, napi_value error), (env, error))
NAPI_FWD(napi_status, napi_throw_error, (napi_env env, const char* code, const char* msg), (env, code, msg))
NAPI_FWD(napi_status, napi_throw_type_error, (napi_env env, const char* code, const char* msg), (env, code, msg))
NAPI_FWD(napi_status, napi_throw_range_error, (napi_env env, const char* code, const char* msg), (env, code, msg))
NAPI_FWD(napi_status, napi_define_properties, (napi_env env, napi_value object, size_t property_count, const napi_property_descriptor* properties), (env, object, property_count, properties))
NAPI_FWD(napi_status, napi_open_callback_scope, (napi_env env, napi_value resource_object, napi_async_context context, napi_callback_scope* result), (env, resource_object, context, result))
NAPI_FWD(napi_status, napi_close_callback_scope, (napi_env env, napi_callback_scope scope), (env, scope))
NAPI_FWD(napi_status, napi_async_init, (napi_env env, napi_value async_resource, napi_value async_resource_name, napi_async_context* result), (env, async_resource, async_resource_name, result))
NAPI_FWD(napi_status, napi_async_destroy, (napi_env env, napi_async_context async_context), (env, async_context))
NAPI_FWD(napi_status, napi_is_exception_pending, (napi_env env, bool* result), (env, result))
NAPI_FWD(napi_status, napi_get_and_clear_last_exception, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_fatal_exception, (napi_env env, napi_value err), (env, err))
NAPI_FWD_VOID(napi_fatal_error, (const char* location, size_t location_len, const char* message, size_t message_len), (location, location_len, message, message_len))

NAPI_FWD(napi_status, napi_get_undefined, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_get_null, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_get_global, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_get_boolean, (napi_env env, bool value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_create_object, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_create_array, (napi_env env, napi_value* result), (env, result))
NAPI_FWD(napi_status, napi_create_array_with_length, (napi_env env, size_t length, napi_value* result), (env, length, result))
NAPI_FWD(napi_status, napi_create_double, (napi_env env, double value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_create_int32, (napi_env env, int32_t value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_create_uint32, (napi_env env, uint32_t value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_create_int64, (napi_env env, int64_t value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_create_string_utf8, (napi_env env, const char* str, size_t length, napi_value* result), (env, str, length, result))
NAPI_FWD(napi_status, napi_create_string_utf16, (napi_env env, const char16_t* str, size_t length, napi_value* result), (env, str, length, result))
NAPI_FWD(napi_status, napi_create_function, (napi_env env, const char* utf8name, size_t length, napi_callback cb, void* data, napi_value* result), (env, utf8name, length, cb, data, result))
NAPI_FWD(napi_status, napi_create_error, (napi_env env, napi_value code, napi_value msg, napi_value* result), (env, code, msg, result))
NAPI_FWD(napi_status, napi_create_type_error, (napi_env env, napi_value code, napi_value msg, napi_value* result), (env, code, msg, result))
NAPI_FWD(napi_status, napi_create_range_error, (napi_env env, napi_value code, napi_value msg, napi_value* result), (env, code, msg, result))
NAPI_FWD(napi_status, napi_create_external, (napi_env env, void* data, napi_finalize finalize_cb, void* finalize_hint, napi_value* result), (env, data, finalize_cb, finalize_hint, result))

NAPI_FWD(napi_status, napi_typeof, (napi_env env, napi_value value, napi_valuetype* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_double, (napi_env env, napi_value value, double* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_int32, (napi_env env, napi_value value, int32_t* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_uint32, (napi_env env, napi_value value, uint32_t* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_int64, (napi_env env, napi_value value, int64_t* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_bool, (napi_env env, napi_value value, bool* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_value_string_utf8, (napi_env env, napi_value value, char* buf, size_t bufsize, size_t* result), (env, value, buf, bufsize, result))
NAPI_FWD(napi_status, napi_get_value_string_utf16, (napi_env env, napi_value value, char16_t* buf, size_t bufsize, size_t* result), (env, value, buf, bufsize, result))
NAPI_FWD(napi_status, napi_get_value_external, (napi_env env, napi_value value, void** result), (env, value, result))

NAPI_FWD(napi_status, napi_is_array, (napi_env env, napi_value value, bool* result), (env, value, result))
NAPI_FWD(napi_status, napi_get_array_length, (napi_env env, napi_value value, uint32_t* result), (env, value, result))
NAPI_FWD(napi_status, napi_set_element, (napi_env env, napi_value object, uint32_t index, napi_value value), (env, object, index, value))
NAPI_FWD(napi_status, napi_get_element, (napi_env env, napi_value object, uint32_t index, napi_value* result), (env, object, index, result))
NAPI_FWD(napi_status, napi_set_named_property, (napi_env env, napi_value object, const char* utf8name, napi_value value), (env, object, utf8name, value))
NAPI_FWD(napi_status, napi_get_named_property, (napi_env env, napi_value object, const char* utf8name, napi_value* result), (env, object, utf8name, result))
NAPI_FWD(napi_status, napi_has_named_property, (napi_env env, napi_value object, const char* utf8name, bool* result), (env, object, utf8name, result))
NAPI_FWD(napi_status, napi_set_property, (napi_env env, napi_value object, napi_value key, napi_value value), (env, object, key, value))
NAPI_FWD(napi_status, napi_get_property, (napi_env env, napi_value object, napi_value key, napi_value* result), (env, object, key, result))
NAPI_FWD(napi_status, napi_has_property, (napi_env env, napi_value object, napi_value key, bool* result), (env, object, key, result))

NAPI_FWD(napi_status, napi_get_cb_info, (napi_env env, napi_callback_info cbinfo, size_t* argc, napi_value* argv, napi_value* this_arg, void** data), (env, cbinfo, argc, argv, this_arg, data))
NAPI_FWD(napi_status, napi_call_function, (napi_env env, napi_value recv, napi_value func, size_t argc, const napi_value* argv, napi_value* result), (env, recv, func, argc, argv, result))
NAPI_FWD(napi_status, napi_open_handle_scope, (napi_env env, napi_handle_scope* result), (env, result))
NAPI_FWD(napi_status, napi_close_handle_scope, (napi_env env, napi_handle_scope scope), (env, scope))
NAPI_FWD(napi_status, napi_open_escapable_handle_scope, (napi_env env, napi_escapable_handle_scope* result), (env, result))
NAPI_FWD(napi_status, napi_close_escapable_handle_scope, (napi_env env, napi_escapable_handle_scope scope), (env, scope))
NAPI_FWD(napi_status, napi_escape_handle, (napi_env env, napi_escapable_handle_scope scope, napi_value escapee, napi_value* result), (env, scope, escapee, result))

NAPI_FWD(napi_status, napi_create_reference, (napi_env env, napi_value value, uint32_t initial_refcount, napi_ref* result), (env, value, initial_refcount, result))
NAPI_FWD(napi_status, napi_delete_reference, (napi_env env, napi_ref ref), (env, ref))
NAPI_FWD(napi_status, napi_reference_ref, (napi_env env, napi_ref ref, uint32_t* result), (env, ref, result))
NAPI_FWD(napi_status, napi_reference_unref, (napi_env env, napi_ref ref, uint32_t* result), (env, ref, result))
NAPI_FWD(napi_status, napi_get_reference_value, (napi_env env, napi_ref ref, napi_value* result), (env, ref, result))

NAPI_FWD(napi_status, napi_create_threadsafe_function, (napi_env env, napi_value func, napi_value async_resource, napi_value async_resource_name, size_t max_queue_size, size_t initial_thread_count, void* thread_finalize_data, napi_finalize thread_finalize_cb, void* context, napi_threadsafe_function_call_js call_js_cb, napi_threadsafe_function* result), (env, func, async_resource, async_resource_name, max_queue_size, initial_thread_count, thread_finalize_data, thread_finalize_cb, context, call_js_cb, result))
NAPI_FWD(napi_status, napi_get_threadsafe_function_context, (napi_threadsafe_function func, void** result), (func, result))
NAPI_FWD(napi_status, napi_call_threadsafe_function, (napi_threadsafe_function func, void* data, napi_threadsafe_function_call_mode is_blocking), (func, data, is_blocking))
NAPI_FWD(napi_status, napi_acquire_threadsafe_function, (napi_threadsafe_function func), (func))
NAPI_FWD(napi_status, napi_release_threadsafe_function, (napi_threadsafe_function func, napi_threadsafe_function_release_mode mode), (func, mode))
NAPI_FWD(napi_status, napi_unref_threadsafe_function, (napi_env env, napi_threadsafe_function func), (env, func))
NAPI_FWD(napi_status, napi_ref_threadsafe_function, (napi_env env, napi_threadsafe_function func), (env, func))

NAPI_FWD(napi_status, napi_create_promise, (napi_env env, napi_deferred* deferred, napi_value* promise), (env, deferred, promise))
NAPI_FWD(napi_status, napi_resolve_deferred, (napi_env env, napi_deferred deferred, napi_value resolution), (env, deferred, resolution))
NAPI_FWD(napi_status, napi_reject_deferred, (napi_env env, napi_deferred deferred, napi_value rejection), (env, deferred, rejection))
NAPI_FWD(napi_status, napi_create_async_work, (napi_env env, napi_value async_resource, napi_value async_resource_name, napi_async_execute_callback execute, napi_async_complete_callback complete, void* data, napi_async_work* result), (env, async_resource, async_resource_name, execute, complete, data, result))
NAPI_FWD(napi_status, napi_delete_async_work, (napi_env env, napi_async_work work), (env, work))
NAPI_FWD(napi_status, napi_queue_async_work, (napi_env env, napi_async_work work), (env, work))
NAPI_FWD(napi_status, napi_cancel_async_work, (napi_env env, napi_async_work work), (env, work))
NAPI_FWD(napi_status, napi_add_env_cleanup_hook, (napi_env env, void (*fun)(void* arg), void* arg), (env, fun, arg))
NAPI_FWD(napi_status, napi_remove_env_cleanup_hook, (napi_env env, void (*fun)(void* arg), void* arg), (env, fun, arg))
NAPI_FWD(napi_status, napi_add_finalizer, (napi_env env, napi_value js_object, void* native_object, napi_finalize finalize_cb, void* finalize_hint, napi_ref* result), (env, js_object, native_object, finalize_cb, finalize_hint, result))
NAPI_FWD(napi_status, napi_set_instance_data, (napi_env env, void* data, napi_finalize finalize_cb, void* finalize_hint), (env, data, finalize_cb, finalize_hint))
NAPI_FWD(napi_status, napi_get_instance_data, (napi_env env, void** data), (env, data))
NAPI_FWD(napi_status, napi_create_buffer_copy, (napi_env env, size_t length, const void* data, void** result_data, napi_value* result), (env, length, data, result_data, result))
NAPI_FWD(napi_status, napi_coerce_to_string, (napi_env env, napi_value value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_coerce_to_bool, (napi_env env, napi_value value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_coerce_to_number, (napi_env env, napi_value value, napi_value* result), (env, value, result))
NAPI_FWD(napi_status, napi_coerce_to_object, (napi_env env, napi_value value, napi_value* result), (env, value, result))
#endif
