#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/// Start host-core in-process. `token` (at least 16 bytes) must be the first
/// line every client sends. Returns the loopback TCP port, 0 on failure.
uint16_t pi_host_core_start(const char *data_dir, const char *token);

/// Diagnostics: send NDJSON requests to the host on `port` (authenticating
/// with `token`) and return all output lines. Free the result with
/// pi_host_core_free_string.
char *pi_host_core_roundtrip(uint16_t port, const char *token, const char *requests_ndjson);

void pi_host_core_free_string(char *value);

#ifdef __cplusplus
}
#endif
