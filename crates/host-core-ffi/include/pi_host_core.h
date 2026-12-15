#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/// Start host-core in-process. Returns the loopback TCP port, 0 on failure.
uint16_t pi_host_core_start(const char *data_dir);

/// P0 probe: send NDJSON requests to the host on `port`, return all output
/// lines. Free the result with pi_host_core_free_string.
char *pi_host_core_roundtrip(uint16_t port, const char *requests_ndjson);

void pi_host_core_free_string(char *value);

#ifdef __cplusplus
}
#endif
