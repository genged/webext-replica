/** The subset of manifest.json the fake reads. */
export interface Manifest {
  manifest_version: number;
  name: string;
  version: string;
  description?: string;
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  background?: { service_worker?: string; type?: string };
  [key: string]: unknown;
}
