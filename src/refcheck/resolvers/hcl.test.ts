import { collectHclDeclarations } from './hcl';
import { resolveHclSymbol } from './index';

const MAIN_TF = `
# A comment with a fake block: resource "x" "y" {
terraform {
  required_version = ">= 1.6"
}

variable "allowed_hosts" {
  type    = list(string)
  default = []
}

locals {
  service_env = {
    worker = {
      DATABASE_URL = "db"
    }
    "web-app" = { PORT = "8080" }
  }
  name_prefix = "\${var.project}-\${local.region}"
  policy      = <<-EOT
    resource "fake" "inside_heredoc" {}
  EOT
  computed    = { for k, v in var.map : k => v }
}

resource "google_cloud_run_v2_service" "worker" {
  name = "\${local.name_prefix}-worker"
  template {
    volumes {
      name = "tmp"
      empty_dir { size_limit = "1Gi" }
    }
  }
}

data "google_project" "current" {}

module "network" {
  source = "./modules/network"
}

output "worker_url" {
  value = google_cloud_run_v2_service.worker.uri
}
/* block comment
resource "fake" "in_comment" {}
*/
`;

const lookup = (symbol: string) => resolveHclSymbol(MAIN_TF, 'main.tf', symbol);

describe('HCL resolver', () => {
  it.each([
    ['resource by type and name', 'google_cloud_run_v2_service.worker'],
    ['variable', 'var.allowed_hosts'],
    ['local', 'local.service_env'],
    ['nested key of a local', 'local.service_env.worker'],
    ['deeper nested key', 'local.service_env.worker.DATABASE_URL'],
    ['quoted key', 'local.service_env.web-app'],
    ['data source', 'data.google_project.current'],
    ['module', 'module.network'],
    ['output', 'output.worker_url'],
    ['bare variable name', 'allowed_hosts'],
    ['bare local name', 'name_prefix'],
    ['attribute in a nested block', 'size_limit'],
    ['resource type alone', 'google_cloud_run_v2_service'],
    ['data source type alone', 'data.google_project'],
    ['attribute repeated across blocks', 'name'],
  ])('finds a %s', (_label, symbol) => {
    expect(lookup(symbol).status).toBe('found');
  });

  it('positive control: a removed nested key is missing', () => {
    const without = MAIN_TF.replace('    worker = {\n      DATABASE_URL = "db"\n    }\n', '');
    expect(resolveHclSymbol(without, 'main.tf', 'local.service_env.worker').status).toBe('missing');
  });

  it('does not read blocks inside comments or heredocs', () => {
    expect(lookup('fake.in_comment').status).toBe('missing');
    expect(lookup('fake.inside_heredoc').status).toBe('missing');
    expect(lookup('x.y').status).toBe('missing');
  });

  it('does not read keys of a for expression', () => {
    expect(lookup('local.computed.k').status).toBe('missing');
    expect(lookup('local.computed').status).toBe('found');
  });

  it('prefers a declaration over a key with the same name', () => {
    // `worker` is a resource name (declaration) and a key inside a local (weak)
    expect(lookup('worker').status).toBe('found');
  });

  it('reports a bare name declared twice as ambiguous', () => {
    const text = `${MAIN_TF}\nvariable "worker" {}\n`;
    expect(resolveHclSymbol(text, 'main.tf', 'worker').status).toBe('ambiguous');
    expect(resolveHclSymbol(text, 'main.tf', 'var.worker').status).toBe('found');
  });

  it('keeps line numbers across comments, strings and heredocs', () => {
    const entries = collectHclDeclarations(MAIN_TF);
    const resource = entries.find((e) => e.path.join('.') === 'google_cloud_run_v2_service.worker');
    const output = entries.find((e) => e.path.join('.') === 'output.worker_url');
    const lines = MAIN_TF.split('\n');
    expect(lines[(resource?.line ?? 0) - 1]).toContain('resource "google_cloud_run_v2_service"');
    expect(lines[(output?.line ?? 0) - 1]).toContain('output "worker_url"');
  });

  it('reads single-line blocks and unterminated input without hanging', () => {
    expect(resolveHclSymbol('a "b" { c = 1 }\n', 'x.tf', 'a.b.c').status).toBe('found');
    expect(resolveHclSymbol('locals {\n  x = {\n', 'x.tf', 'local.x').status).toBe('found');
    expect(resolveHclSymbol('"unterminated\n', 'x.tf', 'x').status).toBe('missing');
  });
});
