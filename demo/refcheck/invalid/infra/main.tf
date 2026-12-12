locals {
  service_env = {
    worker = { QUEUE = "jobs" }
  }
}

resource "google_cloud_run_v2_service" "worker" {
  name = "worker"
}
